/**
 * River data management for Old World Atlas.
 *
 * Rivers are LineStrings from data/rivers.geojson. Their lines are drawn
 * invisibly (still clickable) and their names are labelled along their course
 * (see createRiverStyle in styling.js).
 */

// Map units * 83.5 = miles (same as the scale bar and measurement tool)
const RIVER_MILES_PER_MAP_UNIT = 83.5;

class RiverData {
    constructor() {
        this.olFeatures = [];
    }

    /**
     * Load rivers from a GeoJSON file. Each feature is assigned a length tier
     * (index into STYLES_CONFIG.rivers.tiers), which sets its label prominence.
     * @param {string} url - URL to rivers GeoJSON
     * @returns {Promise<Array<ol.Feature>>}
     */
    async loadRivers(url) {
        try {
            const response = await fetch(url);
            if (!response.ok) {
                throw new Error(`HTTP error! status: ${response.status}`);
            }
            const data = await response.json();

            this.olFeatures = data.features
                .filter(f => f.geometry && f.geometry.type === 'LineString' && f.properties && f.properties.name)
                .map(f => {
                    const coordinates = f.geometry.coordinates;
                    const feature = new ol.Feature({
                        geometry: new ol.geom.LineString(coordinates),
                        name: f.properties.name,
                        featureType: 'river'
                    });
                    feature.set('riverTier', this.getTierIndex(this.getLengthMiles(coordinates)), true);
                    feature.set('midpoint', this.getMidpoint(coordinates), true);  // where search opens its card
                    feature.set('labelPieces', new Map(), true);  // label pieces per zoom step (styling.js)
                    return feature;
                });

            return this.olFeatures;
        } catch (error) {
            console.error('Error loading rivers:', error);
            throw error;
        }
    }

    /**
     * Length of a line in miles
     * @param {number[][]} coordinates
     * @returns {number}
     */
    getLengthMiles(coordinates) {
        let length = 0;
        for (let i = 1; i < coordinates.length; i++) {
            length += Math.hypot(coordinates[i][0] - coordinates[i - 1][0], coordinates[i][1] - coordinates[i - 1][1]);
        }
        return length * RIVER_MILES_PER_MAP_UNIT;
    }

    /**
     * The point halfway along a line
     * @param {number[][]} coordinates
     * @returns {number[]}
     */
    getMidpoint(coordinates) {
        const half = this.getLengthMiles(coordinates) / RIVER_MILES_PER_MAP_UNIT / 2;
        let walked = 0;
        for (let i = 1; i < coordinates.length; i++) {
            const [x0, y0] = coordinates[i - 1];
            const [x1, y1] = coordinates[i];
            const segment = Math.hypot(x1 - x0, y1 - y0);
            if (walked + segment >= half && segment > 0) {
                const f = (half - walked) / segment;
                return [x0 + (x1 - x0) * f, y0 + (y1 - y0) * f];
            }
            walked += segment;
        }
        return coordinates[coordinates.length - 1];
    }

    /**
     * Index of the first (longest-first) tier this length qualifies for
     * @param {number} miles
     * @returns {number}
     */
    getTierIndex(miles) {
        const tiers = STYLES_CONFIG.rivers.tiers;
        const index = tiers.findIndex(tier => miles >= tier.minMiles);
        return index === -1 ? tiers.length - 1 : index;
    }

    /**
     * Get OpenLayers features
     * @returns {Array<ol.Feature>}
     */
    getOLFeatures() {
        return this.olFeatures;
    }
}

// Create global instance
const riverData = new RiverData();
