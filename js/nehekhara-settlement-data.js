/**
 * Nehekhara (Tomb Kings) settlement data management for Old World Atlas.
 * Shown like dwarf holds: an icon per settlement type, with the type rather
 * than the size or population in popups and search.
 */

class NehekharaSettlementDataManager {
    constructor() {
        this.rawFeatures = [];
        this.filteredFeatures = [];
        this.settlementMap = new Map(); // For quick lookup by name
        this.publishedCanonOnly = false;
    }

    /**
     * Load Nehekhara settlements from GeoJSON file
     * @param {string} dataPath - Path to GeoJSON file
     * @returns {Promise}
     */
    async loadNehekharaSettlements(dataPath) {
        try {
            const response = await fetch(dataPath);
            const data = await response.json();

            this.rawFeatures = data.features;
            this.filterAndIndexSettlements();
            return this.filteredFeatures;
        } catch (error) {
            console.error('Error loading Nehekhara settlements:', error);
            throw error;
        }
    }

    /**
     * Filter settlements based on criteria and build index
     * @private
     */
    filterAndIndexSettlements() {
        this.filteredFeatures = this.rawFeatures.filter(feature => {
            if (!isFeatureOnMap(feature)) {
                return false;
            }
            return !this.publishedCanonOnly || isCanonSource(feature.properties.source);
        });

        this.settlementMap.clear();
        this.filteredFeatures.forEach(feature => {
            const name = feature.properties.name;
            if (name) {
                this.settlementMap.set(name, feature);
            }
        });
    }

    /**
     * Set Published Canon Only filter state
     * @param {boolean} enabled
     */
    setPublishedCanonOnly(enabled) {
        if (this.publishedCanonOnly !== enabled) {
            this.publishedCanonOnly = enabled;
            this.filterAndIndexSettlements();
        }
    }

    /**
     * Get raw GeoJSON features for OpenLayers
     * @returns {array}
     */
    getOLFeatures() {
        return this.filteredFeatures.map(feature => {
            const wiki = feature.properties.wiki || {};
            return new ol.Feature({
                geometry: new ol.geom.Point(feature.geometry.coordinates),
                name: feature.properties.name,
                nehekharaType: feature.properties.type || null,  // e.g. 'Tomb City'; null for unnamed-type sites
                source: feature.properties.source,
                wikiTitle: wiki.title,
                wikiUrl: wiki.url,
                wikiDescription: wiki.description,
                wikiImage: wiki.image,
                featureType: 'nehekhara'
            });
        });
    }
}

// Create global instance
const nehekharaSettlementData = new NehekharaSettlementDataManager();
