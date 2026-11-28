/**
 * Dynamic scale control for Old World Atlas
 * Shows both miles and kilometers with dynamic sizing based on zoom level
 */

// Map units * 83.5 = miles (same factor as measurement-tool.js)
const SCALE_MILES_PER_MAP_UNIT = 83.5;
const SCALE_KM_PER_MILE = 1.60934;
const SCALE_YARDS_PER_MILE = 1760;
// Bar lengths to choose from, in mi/km, and in yd/m once zoomed in too far for even
// 1 mi/km to fit (e.g. on a city map inset)
const SCALE_VALUES = [1, 2, 5, 10, 20, 50, 100, 200];
const SCALE_SMALL_VALUES = [1, 2, 5, 10, 20, 50, 100, 200, 500, 1000];

/**
 * Choose the scale bar for a resolution: the largest round length that fits in
 * testPixels, in mi/km, or in yd/m when less than 1 mi/km fits
 * @param {number} resolution - Map units per pixel
 * @param {string} units - 'miles' or 'kilometers'
 * @param {number} [testPixels=150] - Maximum bar width in pixels
 * @returns {{value: number, unit: string, widthFraction: number, segments: number}}
 *   widthFraction is the bar width as a fraction of testPixels
 */
function getScaleBarSpec(resolution, units, testPixels = 150) {
    const metric = units === 'kilometers';
    const milesForTestPx = resolution * testPixels * SCALE_MILES_PER_MAP_UNIT;

    let unitsPerMile = metric ? SCALE_KM_PER_MILE : 1;
    let unit = metric ? 'km' : 'mi';
    let values = SCALE_VALUES;
    if (milesForTestPx * unitsPerMile < SCALE_VALUES[0]) {
        unitsPerMile = metric ? SCALE_KM_PER_MILE * 1000 : SCALE_YARDS_PER_MILE;
        unit = metric ? 'm' : 'yd';
        values = SCALE_SMALL_VALUES;
    }

    const testDistance = milesForTestPx * unitsPerMile;
    let value = values[0];
    for (const candidate of values) {
        if (candidate <= testDistance) {
            value = candidate;
        } else {
            break;
        }
    }

    return {
        value,
        unit,
        widthFraction: value / testDistance,
        segments: getScaleSegmentCount(value)
    };
}

/**
 * Number of alternating segments for a scale bar value
 * @param {number} value - Bar length in its display unit
 * @returns {number}
 */
function getScaleSegmentCount(value) {
    if (value === 1) return 1;
    if (value === 2) return 2;
    return 5;  // 5, 10, 20, 50, 100, 200, 500, 1000 all divide into 5 whole segments
}

class ScaleControl {
    constructor() {
        this.map = null;
        this.scaleElement = null;
        this.milesBar = null;
        this.kmBar = null;
        this.milesLabel = null;
        this.kmLabel = null;
    }

    /**
     * Initialize the scale control
     * @param {ol.Map} map - OpenLayers map instance
     */
    initialize(map) {
        this.map = map;
        this.createScaleElement();
        
        // Update scale on view changes. Routed through mapManager (rather than
        // binding to this.map.getView() directly) so it keeps firing after a
        // city overlay swaps in a view with a relaxed minResolution.
        mapManager.onResolutionChange(() => {
            this.updateScale();
        });
        
        // Update scale when units change
        window.addEventListener('unitsChanged', () => {
            this.updateScale();
        });
        
        // Initial update
        this.updateScale();
    }

    /**
     * Create the scale DOM element
     * @private
     */
    createScaleElement() {
        // Create container
        this.scaleElement = document.createElement('div');
        this.scaleElement.id = 'scale-control';
        this.scaleElement.className = 'scale-control';
        
        // Single bar that will show either miles or km
        const barContainer = document.createElement('div');
        barContainer.className = 'scale-bar-container';
        
        this.milesBar = document.createElement('div');
        this.milesBar.className = 'scale-bar';
        
        this.milesLabel = document.createElement('div');
        this.milesLabel.className = 'scale-label';
        
        barContainer.appendChild(this.milesBar);
        barContainer.appendChild(this.milesLabel);
        
        // Add to main element
        this.scaleElement.appendChild(barContainer);
        
        // Add to page
        document.body.appendChild(this.scaleElement);
    }

    /**
     * Update the scale based on current zoom level
     * @private
     */
    updateScale() {
        const units = window.getCurrentUnits ? window.getCurrentUnits() : 'miles';
        const testPixels = 150;
        const spec = getScaleBarSpec(this.map.getView().getResolution(), units, testPixels);

        this.updateBar(this.milesBar, spec.value, spec.widthFraction * testPixels, spec.segments, spec.unit);
        this.milesLabel.textContent = this.formatLabel(spec.value, spec.unit);
    }

    /**
     * Update a scale bar with segments
     * @private
     */
    updateBar(barElement, value, width, segments, unit) {
        barElement.style.width = width + 'px';
        barElement.innerHTML = '';
        
        if (segments === 1) {
            // Single segment - simple line
            const segment = document.createElement('div');
            segment.className = 'scale-segment';
            segment.style.width = '100%';
            segment.style.background = '#000';
            barElement.appendChild(segment);
        } else {
            // Multiple segments - alternating colors
            const segmentWidth = 100 / segments;
            for (let i = 0; i < segments; i++) {
                const segment = document.createElement('div');
                segment.className = 'scale-segment';
                segment.style.width = segmentWidth + '%';
                segment.style.background = i % 2 === 0 ? '#000' : '#fff';
                segment.style.border = i % 2 === 0 ? '1px solid #000' : '1px solid #000';
                segment.style.boxSizing = 'border-box';
                barElement.appendChild(segment);
            }
        }
        
        // Add tick marks
        const tickContainer = document.createElement('div');
        tickContainer.className = 'scale-ticks';
        
        for (let i = 0; i <= segments; i++) {
            const tick = document.createElement('div');
            tick.className = 'scale-tick';
            tick.style.left = (i * 100 / segments) + '%';
            tickContainer.appendChild(tick);
        }
        
        barElement.appendChild(tickContainer);
    }

    /**
     * Format label text
     * @private
     */
    formatLabel(value, unit) {
        // Round to reasonable precision
        if (value < 1) {
            return value.toFixed(2) + ' ' + unit;
        } else if (value < 10) {
            return value.toFixed(1) + ' ' + unit;
        } else {
            return Math.round(value) + ' ' + unit;
        }
    }
}
