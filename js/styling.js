/**
 * Settlement styling definitions for Old World Atlas
 * 
 * Configuration is loaded from styles-config.json
 * This provides granular control over all visual aspects at different zoom levels.
 */

// Global variable to store loaded styles configuration
let STYLES_CONFIG = null;

// Style cache for performance optimization
// Caching styles significantly reduces rendering overhead with thousands of features
const STYLE_CACHE = {
    settlements: new Map(),
    poi: new Map(),
    provinces: new Map(),
    water: new Map(),
    rivers: new Map()
};

// Cache size limits to prevent memory issues
const MAX_CACHE_SIZE = 1000;

/**
 * Clear style caches (useful when configuration changes)
 */
function clearStyleCaches() {
    STYLE_CACHE.settlements.clear();
    STYLE_CACHE.poi.clear();
    STYLE_CACHE.provinces.clear();
    STYLE_CACHE.water.clear();
    STYLE_CACHE.rivers.clear();
}

/**
 * Get or create cached style
 * @param {Map} cache - Cache map
 * @param {string} key - Cache key
 * @param {Function} createFn - Function to create style if not cached
 * @returns {ol.style.Style|null}
 */
function getCachedStyle(cache, key, createFn) {
    if (cache.has(key)) {
        return cache.get(key);
    }
    
    // Limit cache size to prevent memory issues
    if (cache.size >= MAX_CACHE_SIZE) {
        // Remove oldest entries (simple FIFO)
        const firstKey = cache.keys().next().value;
        cache.delete(firstKey);
    }
    
    const style = createFn();
    cache.set(key, style);
    return style;
}

/**
 * Load styles configuration from JSON file
 * @returns {Promise<Object>} Loaded configuration
 */
async function loadStylesConfig() {
    if (STYLES_CONFIG) {
        return STYLES_CONFIG;
    }
    
    try {
        const response = await fetch('styles-config.json');
        STYLES_CONFIG = await response.json();
        return STYLES_CONFIG;
    } catch (error) {
        console.error('Error loading styles configuration:', error);
        // Return empty config as fallback
        return { settlements: {}, poi: {}, provinces: {}, water: {} };
    }
}

/**
 * Format a label name for map display.
 * If the name contains a parenthetical (e.g. "LABEL NAME (\"Other Name\")"),
 * the parenthetical is moved to a new line.
 * @param {string} name - Raw feature name
 * @returns {string} Display-ready label text
 */
function formatLabelText(name) {
    if (!name) return name;
    return name.replace(/\s*(\([^)]+\))/, '\n$1');
}

/**
 * Format a POI label name for map display.
 * If the name contains a parenthetical, handles it like formatLabelText.
 * If the name has 5 or more words, inserts a line break after the middle word
 * (rounded up), so a 5-word label would have 3 words on top and 2 on bottom.
 * @param {string} name - Raw feature name
 * @returns {string} Display-ready label text
 */
function formatPOILabelText(name) {
    if (!name) return name;
    
    // First, handle parentheticals
    if (/\(/.test(name)) {
        return formatLabelText(name);
    }
    
    // Split by spaces to count words
    const words = name.split(/\s+/);
    
    // If 5 or more words, break after the middle word (rounded up)
    if (words.length >= 5) {
        const breakPoint = Math.ceil(words.length / 2);
        const firstLine = words.slice(0, breakPoint).join(' ');
        const secondLine = words.slice(breakPoint).join(' ');
        return firstLine + '\n' + secondLine;
    }
    
    // For fewer than 5 words, return as-is
    return name;
}

/**
 * Format a water label name for map display.
 * If the name contains a parenthetical, delegates to formatLabelText.
 * Otherwise, if the name has 11+ non-space characters, inserts a line break
 * at the space closest to the string's midpoint to best balance the two lines.
 * @param {string} name - Raw feature name
 * @returns {string} Display-ready label text
 */
function formatWaterLabelText(name) {
    if (!name) return name;
    // If it has a parenthetical, use the standard handler (no further splitting)
    if (/\(/.test(name)) {
        return formatLabelText(name);
    }
    // Count non-space characters
    const nonSpaceCount = name.replace(/ /g, '').length;
    if (nonSpaceCount >= 11) {
        // Collect indices of all spaces
        const spaces = [];
        for (let i = 0; i < name.length; i++) {
            if (name[i] === ' ') spaces.push(i);
        }
        if (spaces.length > 0) {
            const mid = name.length / 2;
            // Pick the space whose index is closest to the midpoint
            let bestSpace = spaces[0];
            let bestDist = Math.abs(spaces[0] - mid);
            for (let i = 1; i < spaces.length; i++) {
                const dist = Math.abs(spaces[i] - mid);
                if (dist < bestDist) {
                    bestDist = dist;
                    bestSpace = spaces[i];
                }
            }
            return name.slice(0, bestSpace) + '\n' + name.slice(bestSpace + 1);
        }
    }
    return name;
}

/**
 * Linear interpolation helper
 * @param {number} value - Current value
 * @param {number} minIn - Minimum input value
 * @param {number} maxIn - Maximum input value
 * @param {number} minOut - Minimum output value
 * @param {number} maxOut - Maximum output value
 * @returns {number} Interpolated value
 */
function lerp(value, minIn, maxIn, minOut, maxOut) {
    // Handle reversed ranges (e.g., resolution where higher value = zoomed out)
    // Ensure minIn is actually less than maxIn for calculation
    if (minIn > maxIn) {
        // Swap the ranges
        [minIn, maxIn] = [maxIn, minIn];
        [minOut, maxOut] = [maxOut, minOut];
    }
    
    // Clamp value between min and max
    value = Math.max(minIn, Math.min(maxIn, value));
    
    // Linear interpolation
    const t = (value - minIn) / (maxIn - minIn);
    return minOut + t * (maxOut - minOut);
}

/**
 * Parse font configuration and construct proper CSS font string
 * OpenLayers requires: [font-style] [font-variant] [font-weight] [font-size] [font-family]
 * @param {string} fontConfig - Font configuration string (e.g., "bold Arial, sans-serif" or "italic Arial")
 * @param {number} fontSize - Font size in pixels
 * @returns {string} Properly formatted CSS font string
 */
function constructFontString(fontConfig, fontSize) {
    // Parse the font config to extract style, weight, and family
    const parts = fontConfig.trim().split(/\s+/);
    let fontStyle = 'normal';
    let fontWeight = 'normal';
    let fontFamily = fontConfig;
    
    // Leading font-style / font-weight keywords, in either order (highlighted labels
    // prefix 'bold ' to configs that may start with 'italic')
    while (parts.length > 0) {
        if (parts[0] === 'italic' || parts[0] === 'oblique') {
            fontStyle = parts.shift();
        } else if (parts[0] === 'bold' || parts[0] === 'bolder' || parts[0] === 'lighter' || /^[1-9]00$/.test(parts[0])) {
            fontWeight = parts.shift();
        } else {
            break;
        }
    }
    
    // Remaining parts are the font family
    fontFamily = parts.join(' ');

    // Visual Options: "Label Font" override replaces the configured family
    // with a generic serif stack, applied everywhere since every label
    // style funnels through this function.
    if (typeof getLabelFontMode === 'function' && getLabelFontMode() === 'serif') {
        fontFamily = "'Times New Roman', Georgia, serif";
    }

    // Construct proper CSS font string
    let result = '';
    if (fontStyle !== 'normal') result += fontStyle + ' ';
    if (fontWeight !== 'normal') result += fontWeight + ' ';
    result += fontSize + 'px ';
    result += fontFamily;
    
    return result;
}

/**
 * Get interpolated font size based on zoom level.
 *
 * Normally a single (minFontZoom, maxFontZoom) -> (minFontSize, maxFontSize)
 * interpolation. Configs may optionally add deepMaxFontZoom/deepMaxFontSize
 * for a second segment that only kicks in beyond maxFontZoom (i.e. only at
 * extreme close zoom) - letting labels keep growing past their normal cap
 * without changing sizes at any resolution the normal range already covers.
 * @param {Object} config - Style configuration with min/max font settings
 * @param {number} currentResolution - Current map resolution
 * @returns {number} Interpolated font size
 */
function getInterpolatedFontSize(config, currentResolution) {
    if (config.deepMaxFontZoom !== undefined && currentResolution <= config.maxFontZoom) {
        return Math.round(lerp(
            currentResolution,
            config.maxFontZoom,
            config.deepMaxFontZoom,
            config.maxFontSize,
            config.deepMaxFontSize
        ));
    }
    return Math.round(lerp(
        currentResolution,
        config.minFontZoom,
        config.maxFontZoom,
        config.minFontSize,
        config.maxFontSize
    ));
}

/**
 * Get interpolated dot radius based on zoom level. See getInterpolatedFontSize
 * for the optional deep-zoom second segment (marker.deepMaxRadiusZoom/deepMaxRadius).
 * @param {Object} config - Style configuration with min/max radius settings
 * @param {number} currentResolution - Current map resolution
 * @returns {number} Interpolated radius
 */
function getInterpolatedRadius(config, currentResolution) {
    const marker = config.marker || {};
    if (marker.deepMaxRadiusZoom !== undefined && currentResolution <= marker.maxRadiusZoom) {
        return lerp(
            currentResolution,
            marker.maxRadiusZoom,
            marker.deepMaxRadiusZoom,
            marker.maxRadius || 0,
            marker.deepMaxRadius
        );
    }
    return lerp(
        currentResolution,
        marker.minRadiusZoom || 0,
        marker.maxRadiusZoom || 0,
        marker.minRadius || 0,
        marker.maxRadius || 0
    );
}

/**
 * Get interpolated icon display height (px), for POI types with a
 * config.icon image marker instead of a plain dot. Interpolates
 * config.iconMinSize -> config.iconMaxSize (pixel heights) over
 * config.iconMinZoom -> config.iconMaxZoom - its own zoom breakpoints,
 * independent of the dot marker's marker.minRadiusZoom/maxRadiusZoom (falls
 * back to those if icon-specific ones aren't given). Divide the result by
 * config.iconHeight (the source image's natural pixel height) to get an
 * ol.style.Icon scale factor.
 *
 * Interpolates over log(resolution) rather than raw resolution: resolution
 * shrinks by a constant factor per zoom step (each zoom-in step roughly
 * halves it), so a plain linear lerp over resolution front-loads almost all
 * the growth into the first couple of zoom-in steps and then barely changes
 * for the rest. Log-space makes each zoom step contribute a roughly equal
 * share of growth instead.
 * @param {Object} config - Style configuration with iconMinSize/iconMaxSize
 * @param {number} currentResolution - Current map resolution
 * @returns {number} Interpolated icon height in pixels
 */
function getInterpolatedIconSize(config, currentResolution) {
    const marker = config.marker || {};
    const minZoom = config.iconMinZoom !== undefined ? config.iconMinZoom : (marker.minRadiusZoom || 0);
    const maxZoom = config.iconMaxZoom !== undefined ? config.iconMaxZoom : (marker.maxRadiusZoom || 0);
    const size = lerp(
        Math.log(currentResolution),
        Math.log(minZoom),
        Math.log(maxZoom),
        config.iconMinSize || 0,
        config.iconMaxSize || 0
    );
    // Visual Options: "Large Icons" doubles icon size at every zoom level.
    const isLarge = typeof isLargeIconsEnabled === 'function' && isLargeIconsEnabled();
    return isLarge ? size * 2 : size;
}

/**
 * Half-height (px) of a feature's current marker - the distance from the
 * feature point up to the marker's top edge - for an icon (default OL
 * center anchor, so half its rendered height) or a dot/triangle (its
 * radius; a RegularShape triangle's top vertex is also exactly `radius`
 * above center). Used to keep label text clear of the marker regardless of
 * how big it's currently rendered.
 * @param {Object} config - Style configuration
 * @param {number} currentResolution - Current map resolution
 * @returns {number}
 */
function getMarkerHalfHeight(config, currentResolution) {
    if (configUsesIcon(config)) {
        return getInterpolatedIconSize(config, currentResolution) / 2;
    }
    return getInterpolatedRadius(config, currentResolution);
}

/**
 * Whether a config with an `icon` should actually render it, honoring the
 * Visual Options "Simple Icons" toggle (falls back to the plain dot/shape
 * when enabled).
 * @param {Object} config
 * @returns {boolean}
 */
function configUsesIcon(config) {
    return !!config.icon && !(typeof isSimpleIconsEnabled === 'function' && isSimpleIconsEnabled());
}

/**
 * Cache-key suffix covering the Visual Options that affect a marker's
 * cached image (Simple Icons, Large Icons) - without this, switching
 * either toggle would keep reusing a stale cached Circle/Icon style.
 * @returns {string}
 */
function getVisualOptionsCacheSuffix() {
    const simple = typeof isSimpleIconsEnabled === 'function' && isSimpleIconsEnabled();
    const large = typeof isLargeIconsEnabled === 'function' && isLargeIconsEnabled();
    return `${simple}_${large}`;
}

/**
 * Compute the vertical text offset (px, negative = above the feature point)
 * for a label, so it clears the marker below it - regardless of the
 * marker's current rendered size, and regardless of whether the label
 * itself wraps to two lines.
 *
 * config.textOffsetY is treated as the desired gap beyond the marker's top
 * edge (rather than a fixed offset from the feature's center point, so a
 * large icon gets proportionally more clearance than a small dot; at a
 * small marker size this is close to the original fixed-offset behavior).
 *
 * config.textOffsetY itself is also scaled by how large the current font
 * is relative to the tier's maxFontSize - it was tuned by eye against
 * roughly-max-size text, so using it unscaled at low zoom (where fontSize
 * can be a fraction of that, e.g. 3px vs a 10px max) leaves a gap that
 * reads as oversized relative to the tiny label sitting in it.
 *
 * Text keeps the default 'middle' baseline (small/single-line labels
 * already looked right with it), so a two-line label needs extra clearance
 * added on top - otherwise the second line would hang down past the
 * (vertically centered) anchor point and back into the marker. Since the
 * two-line block is centered on the anchor, only about half a line-height
 * (~0.6 * fontSize) is needed for its lower line to sit where a single
 * line would; a full line-height left a visibly doubled gap.
 * @param {Object} config - Style configuration with textOffsetY
 * @param {Object} markerConfig - Style configuration for the marker (icon/dot) sizing - usually the same object as config, but separate for POI where the marker can belong to a type override
 * @param {number} currentResolution - Current map resolution
 * @param {number} fontSize - current interpolated font size (px), for sizing the multiline compensation
 * @param {boolean} isMultiline - whether the label text wraps to two (or more) lines
 * @returns {number}
 */
function getLabelOffsetY(config, markerConfig, currentResolution, fontSize, isMultiline) {
    const referenceFontSize = config.maxFontSize || fontSize || 1;
    const scaledBaseOffset = config.textOffsetY * (fontSize / referenceFontSize);
    let offset = scaledBaseOffset - getMarkerHalfHeight(markerConfig, currentResolution);
    if (isMultiline) {
        offset -= Math.round(fontSize * 0.6);
    }
    return offset;
}

/**
 * Apply the Visual Options "Text Outline" setting to a configured text
 * stroke width: 'thick' leaves it as configured (the default look),
 * 'thin' scales it down, and 'off' removes it entirely.
 * @param {number} baseWidth - config.textStrokeWidth (or a highlighted variant of it)
 * @returns {number}
 */
function getEffectiveTextStrokeWidth(baseWidth) {
    const mode = typeof getTextOutlineMode === 'function' ? getTextOutlineMode() : 'thick';
    if (mode === 'off') {
        return 0;
    }
    if (mode === 'thin') {
        return baseWidth * 0.4;
    }
    return baseWidth;
}

/**
 * Build the ol.style.Stroke for a label's text outline, honoring the Visual
 * Options "Text Outline" setting - returns undefined (no stroke at all)
 * when it computes to 0, rather than a zero-width ol.style.Stroke. Canvas
 * can still render a hairline for a 0-width stroke (some browsers clamp a
 * requested 0 up to a 1px minimum), so actually omitting the stroke is the
 * only way "Off" reliably means no outline.
 * @param {string} color - config.textStrokeColor
 * @param {number} baseWidth - config.textStrokeWidth (or a highlighted variant of it)
 * @returns {ol.style.Stroke|undefined}
 */
function buildTextStroke(color, baseWidth) {
    const width = getEffectiveTextStrokeWidth(baseWidth);
    if (width <= 0) {
        return undefined;
    }
    return new ol.style.Stroke({ color: color, width: width });
}

/**
 * Whether a config's label uses the atlas' plain default black text
 * (#000) - as opposed to a type's own deliberate color (dwarf holds'
 * brown, wood elf's green, water's blue, provinces'/tribes' faded or red
 * text). The Visual Options "Text Color" toggle only swaps labels in this
 * first group, so intentionally-colored labels aren't touched.
 * @param {Object} config
 * @returns {boolean}
 */
function usesDefaultBlackText(config) {
    return config.textFillColor === '#000';
}

/**
 * Apply the Visual Options "Text Color" setting to a label's fill color:
 * default-black labels become white when the mode is 'light', otherwise
 * unchanged.
 * @param {Object} config
 * @returns {string}
 */
function getEffectiveTextFillColor(config) {
    const mode = typeof getTextColorMode === 'function' ? getTextColorMode() : 'dark';
    if (mode === 'light' && usesDefaultBlackText(config)) {
        return '#fff';
    }
    return config.textFillColor;
}

/**
 * Apply the Visual Options "Text Color" setting to a label's outline
 * color: default-black labels get a black outline (instead of their usual
 * white one) when switched to white fill, so the outline stays visible
 * against the now-white text. Width still separately follows "Text
 * Outline" thick/thin/off via buildTextStroke - only the color changes here.
 * @param {Object} config
 * @returns {string}
 */
function getEffectiveTextStrokeColor(config) {
    const mode = typeof getTextColorMode === 'function' ? getTextColorMode() : 'dark';
    if (mode === 'light' && usesDefaultBlackText(config)) {
        return '#000';
    }
    return config.textStrokeColor;
}

/**
 * Check if label should be visible at current zoom level
 * @param {Object} config - Style configuration
 * @param {number} currentResolution - Current map resolution
 * @returns {boolean}
 */
function shouldShowLabel(config, currentResolution, minZoomLevel = config.minZoomLevel) {
    return currentResolution <= minZoomLevel &&
           currentResolution >= config.maxZoomLevel;
}

/**
 * Check if dot should be visible at current zoom level
 * @param {Object} config - Style configuration
 * @param {number} currentResolution - Current map resolution
 * @param {number} [minZoomLevel] - Largest resolution it shows at, if not config.minZoomLevel
 *     (e.g. relaxed for a sparse location by getRelaxedMinZoomLevel)
 * @returns {boolean}
 */
function shouldShowDot(config, currentResolution, minZoomLevel = config.minZoomLevel) {
    return currentResolution <= minZoomLevel &&
           currentResolution >= config.maxZoomLevel;
}

/**
 * Sparse locations appear earlier. A settlement or POI whose nearest neighbour is
 * far away can't clutter the map, so it may show from further out than its type's
 * normal threshold: from the zoom at which that neighbour is still minNeighbourPx
 * away on screen. Two limits keep it modest: at most maxFactor times its normal
 * threshold, and never further out than maxResolution (Z = maxResolution x 100).
 * Dense areas are unaffected, since their neighbours are close.
 */
const SPARSE_LOCATION_RULES = {
    minNeighbourPx: 80,
    maxFactor: 4,
    maxResolution: 0.025
};

/**
 * Record on each feature the distance (map units) to its nearest neighbour of at
 * least its own importance (getFeatureImportance), capped at the largest distance
 * the sparse rule can use. Lesser neighbours don't count: they make way for it, while
 * it still counts for them, so neither of a pair shows early unless they are far
 * enough apart. Read back by getRelaxedMinZoomLevel. Stored silently, so call
 * refreshAllStyles after.
 * @param {OL.Feature[]} features - Every point location that can show (settlements, holds, POIs)
 */
function computeLocationSpacing(features) {
    const { minNeighbourPx, maxResolution } = SPARSE_LOCATION_RULES;
    const range = maxResolution * minNeighbourPx;   // spacing beyond this can't relax anything more
    const grid = new Map();
    const cellKey = (cx, cy) => cx * 100003 + cy;  // cell indices are small integers
    const points = [];
    for (const feature of features) {
        const geometry = feature.getGeometry();
        if (!geometry || geometry.getType() !== 'Point') continue;
        const [x, y] = geometry.getCoordinates();
        const point = { feature, x, y, cx: Math.floor(x / range), cy: Math.floor(y / range), importance: getFeatureImportance(feature) };
        points.push(point);
        const key = cellKey(point.cx, point.cy);
        let cell = grid.get(key);
        if (!cell) grid.set(key, cell = []);
        cell.push(point);
    }
    for (const point of points) {
        // Anything closer than `range` is in this cell or one of its eight neighbours
        let nearest = range * range;
        for (let dx = -1; dx <= 1; dx++) {
            for (let dy = -1; dy <= 1; dy++) {
                const cell = grid.get(cellKey(point.cx + dx, point.cy + dy));
                if (!cell) continue;
                for (const other of cell) {
                    if (other === point || other.importance < point.importance) continue;
                    const d2 = (other.x - point.x) ** 2 + (other.y - point.y) ** 2;
                    if (d2 < nearest) nearest = d2;
                }
            }
        }
        point.feature.set('locationSpacing', Math.sqrt(nearest), true);
    }
}

/**
 * A location's appearance threshold after the sparse rule (see SPARSE_LOCATION_RULES)
 * @param {OL.Feature} feature - Settlement, hold or POI feature
 * @param {number} minZoomLevel - Its normal threshold (largest resolution it shows at)
 * @returns {number} The relaxed threshold, never below the normal one
 */
function getRelaxedMinZoomLevel(feature, minZoomLevel) {
    const { minNeighbourPx, maxFactor, maxResolution } = SPARSE_LOCATION_RULES;
    const spacing = feature.get('locationSpacing');
    if (!spacing || !(minZoomLevel < maxResolution)) {
        return minZoomLevel;
    }
    const relaxed = Math.min(spacing / minNeighbourPx, minZoomLevel * maxFactor, maxResolution);
    return relaxed > minZoomLevel ? relaxed : minZoomLevel;
}

/**
 * Get settlement label declutter priority across human, dwarf, and wood elf layers.
 * Higher values are less likely to be hidden by decluttering.
 *
 * Priority mapping:
 * 6: Tier 6 settlements
 * 5: Tier 5 settlements
 * 4: Tier 4 settlements
 * 3: Tier 3 settlements, Karaks, Wood Elf settlements
 * 2: Tier 2 settlements, Kazads, Khazids (and other non-Karak dwarf holds)
 * 1: Tier 1 settlements
 *
 * @param {OL.Feature} feature - OpenLayers feature
 * @returns {number} Priority value for decluttering
 */
function getSettlementDeclutterPriority(feature) {
    const featureType = feature.get('featureType');

    if (featureType === 'dwarf') {
        const dwarfType = feature.get('dwarfType');
        if (dwarfType === 'Karak') {
            return 3;
        }
        if (dwarfType === 'Kazad' || dwarfType === 'Khazid') {
            return 2;
        }
        // Grung and any unknown dwarf types default to the Tier 2 grouping.
        return 2;
    }

    if (featureType === 'woodelf') {
        return 3;
    }

    if (featureType === 'nehekhara') {
        // Tomb Cities rank with Great Holds; other sites (monuments, idols) rank lowest
        return feature.get('nehekharaType') === 'Tomb City' ? 3 : 1;
    }

    const sizeCategory = parseInt(feature.get('sizeCategory'), 10);
    if (sizeCategory >= 6) return 6;
    if (sizeCategory === 5) return 5;
    if (sizeCategory === 4) return 4;
    if (sizeCategory === 3) return 3;
    if (sizeCategory === 2) return 2;
    return 1;
}

// Importance of names that have no label declutter priority, on the same scale
// as getSettlementDeclutterPriority (6 = metropolis ... 1 = village)
const FEATURE_IMPORTANCE = {
    province: { 'Nation-State': 6.5, 'Grand-Province': 5.5, 'Province': 4.5, 'Sub-Province': 3.5 },
    water: {
        'Ocean': 6.5, 'Major Sea': 6.5,
        'Large Sea': 5.5, 'Mountain Range': 5.5,
        'Medium Sea': 4.5, 'Large Marsh': 4.5, 'Major Hills': 4.5, 'Lowland': 4.5, 'Forest': 4.5,
        'Small Sea': 3.5, 'Mountain Pass': 3.5
    },
    riverTiers: [5.5, 4.5, 3.5],   // by riverTier (0 = longest)
    poi: 2.5,                      // POI labels' z-index: between tier 2 and tier 3 settlements
    other: 2
};

/**
 * How important a feature is, for ordering search suggestions (search bar and
 * route finder). Settlements, dwarf holds, wood elf and Nehekhara places use their
 * label declutter priority and POIs their label z-index, i.e. the map's own label
 * hierarchy; regions, geographic features, rivers and tribes slot into the same
 * scale by size (see FEATURE_IMPORTANCE).
 * @param {OL.Feature} feature - OpenLayers feature (or anything with get(key))
 * @returns {number} Higher is more important
 */
function getFeatureImportance(feature) {
    const featureType = feature.get('featureType');
    switch (featureType) {
        case 'poi':
            return FEATURE_IMPORTANCE.poi;
        case 'province':
            return FEATURE_IMPORTANCE.province[feature.get('provinceStyleKey')] ?? FEATURE_IMPORTANCE.other;
        case 'water':
            return FEATURE_IMPORTANCE.water[feature.get('waterbodyType')] ?? FEATURE_IMPORTANCE.other;
        case 'river':
            return FEATURE_IMPORTANCE.riverTiers[feature.get('riverTier')] ?? FEATURE_IMPORTANCE.other;
        case 'greenskin-tribe':
        case 'northmen-tribe':
        case 'araby-tribe':
            return /^Major/.test(getTribeLabel(feature)) ? 3.5 : FEATURE_IMPORTANCE.other;
        default:
            return getSettlementDeclutterPriority(feature);
    }
}

/**
 * Whether a POI is a generic object (e.g. 'Waystone', 'Cairn') listed by exact name
 * under styles-config.json `genericPoi`. These are drawn as unlabelled icons only.
 * @param {OL.Feature} feature - OpenLayers feature
 * @returns {boolean}
 */
function isGenericPOI(feature) {
    const generic = STYLES_CONFIG && STYLES_CONFIG.genericPoi;
    return !!(generic && Object.prototype.hasOwnProperty.call(generic, feature.get('name')));
}

/**
 * Resolve a POI's style config: poi.default, then its type's overrides, then
 * its `genericPoi` entry if it is a generic object
 * @param {OL.Feature} feature - OpenLayers feature
 * @returns {{config: object, styleKey: string}} styleKey is unique per resolved config, for style caching
 */
function getPOIStyleConfig(feature) {
    const poiType = feature.get('type');
    const typeOverrides = STYLES_CONFIG.poi[poiType];
    const config = typeOverrides ? { ...STYLES_CONFIG.poi.default, ...typeOverrides } : STYLES_CONFIG.poi.default;
    if (isGenericPOI(feature)) {
        const name = feature.get('name');
        return { config: { ...config, ...STYLES_CONFIG.genericPoi[name] }, styleKey: `generic_${name}` };
    }
    return { config, styleKey: poiType };
}

/**
 * Create an OpenLayers Style object for a POI
 * @param {OL.Feature} feature - OpenLayers feature
 * @param {number} currentResolution - Current map resolution
 * @returns {OL.style.Style}
 */
function createPOIStyle(feature, currentResolution) {
    if (!STYLES_CONFIG) {
        console.warn('Styles configuration not loaded yet');
        return null;
    }
    
    // Generic objects (waystones, cairns) get no label and no declutter slot; their
    // icons are drawn by the always-visible POI marker layer, which also handles clicks
    if (isGenericPOI(feature)) {
        return null;
    }

    const poiType = feature.get('type');
    const { config } = getPOIStyleConfig(feature);
    const isPeak = poiType === 'Mountain Peak';

    // Sparse locations may show from further out (see SPARSE_LOCATION_RULES)
    const minZoomLevel = getRelaxedMinZoomLevel(feature, config.minZoomLevel);

    // Early exit for performance - don't even check visibility if way out of range
    if (currentResolution > minZoomLevel * 2) {
        return null;
    }
    
    // Check visibility
    const showLabel = shouldShowLabel(config, currentResolution, minZoomLevel);
    const showDotVisible = shouldShowDot(config, currentResolution, minZoomLevel);
    
    if (!showLabel && !showDotVisible) {
        return null;
    }
    
    // Get interpolated values
    const fontSize = getInterpolatedFontSize(config, currentResolution);
    const radius = getInterpolatedRadius(config, currentResolution);
    
    // Check if this feature is highlighted (from search)
    const isHighlighted = feature.get('highlighted') === true;
    
    // Cache the circle image (non-feature-specific) - unless highlighted
    let imageStyle = null;
    if (showDotVisible) {
        if (isHighlighted) {
            // Don't cache highlighted styles - create fresh red circle
            imageStyle = new ol.style.Circle({
                radius: radius * 1.3,  // Slightly larger
                fill: new ol.style.Fill({ color: '#f44336' }),  // Red
                stroke: new ol.style.Stroke({ 
                    color: '#d32f2f',
                    width: config.strokeWidth * 1.5 
                })
            });
        } else {
            const imageCacheKey = `poi_img_${poiType}_${getVisualOptionsCacheSuffix()}_${currentResolution.toFixed(4)}`;
            imageStyle = getCachedStyle(STYLE_CACHE.poi, imageCacheKey, () => {
                if (isPeak) {
                    // Dark triangle, like a peak symbol on a topographic map
                    return new ol.style.RegularShape({
                        points: 3,
                        radius: radius,
                        angle: 0, // one point faces up
                        fill: new ol.style.Fill({ color: config.color }),
                        stroke: new ol.style.Stroke({
                            color: config.strokeColor,
                            width: config.strokeWidth
                        })
                    });
                }
                if (configUsesIcon(config)) {
                    const iconHeight = getInterpolatedIconSize(config, currentResolution);
                    return new ol.style.Icon({
                        src: config.icon,
                        scale: iconHeight / config.iconHeight,
                    });
                }
                return new ol.style.Circle({
                    radius: radius,
                    fill: new ol.style.Fill({ color: config.color }),
                    stroke: new ol.style.Stroke({
                        color: config.strokeColor,
                        width: config.strokeWidth
                    })
                });
            });
        }
    }
    
    // Create style with feature-specific text (not cached)
    // POI z-index set to 2.5 to render below Tier 3 settlements (priority 3)
    // but above Tier 2 settlements (priority 2) in the decluttering hierarchy
    // Highlighted POIs get z-index 9999 to appear above everything except measurements
    const style = new ol.style.Style({
        image: imageStyle,
        zIndex: isHighlighted ? 9999 : 2.5
    });
    
    // Add text if visible (feature-specific, so not cached)
    if (showLabel) {
        const fontConfig = isHighlighted ? 'bold ' + config.textFont : config.textFont;
        const poiLabelText = formatPOILabelText(feature.get('name'));

        style.setText(new ol.style.Text({
            text: poiLabelText,
            offsetY: getLabelOffsetY(config, config, currentResolution, fontSize, poiLabelText.includes('\n')),
            font: constructFontString(fontConfig, fontSize),
            fill: new ol.style.Fill({ color: isHighlighted ? '#d32f2f' : getEffectiveTextFillColor(config) }),
            stroke: buildTextStroke(getEffectiveTextStrokeColor(config), isHighlighted ? config.textStrokeWidth * 1.3 : config.textStrokeWidth)
        }));
    }
    
    return style;
}

/**
 * Create an OpenLayers Style object for a POI marker only (no label)
 * Used for the always-visible marker layer underneath the decluttered
 * combined settlement/POI label layer, so a POI's icon stays visible
 * even when its label gets decluttered away. Only POI types with a
 * dedicated icon get one; the rest (dots, peaks) declutter with their label.
 * @param {OL.Feature} feature - OpenLayers feature
 * @param {number} currentResolution - Current map resolution
 * @returns {OL.style.Style}
 */
function createPOIMarkerOnlyStyle(feature, currentResolution) {
    if (!STYLES_CONFIG) {
        return null;
    }

    const { config, styleKey } = getPOIStyleConfig(feature);

    // POIs without a dedicated icon are drawn (and decluttered) by the combined label layer only
    if (!config.icon) {
        return null;
    }

    // Sparse locations may show from further out (see SPARSE_LOCATION_RULES)
    const minZoomLevel = getRelaxedMinZoomLevel(feature, config.minZoomLevel);

    // Early exit for performance
    if (currentResolution > minZoomLevel * 2) {
        return null;
    }

    const showDotVisible = shouldShowDot(config, currentResolution, minZoomLevel);
    if (!showDotVisible) {
        return null;
    }

    const radius = getInterpolatedRadius(config, currentResolution);
    const isHighlighted = feature.get('highlighted') === true;

    let imageStyle = null;
    if (isHighlighted) {
        // Don't cache highlighted styles - create fresh red circle
        imageStyle = new ol.style.Circle({
            radius: radius * 1.3,  // Slightly larger
            fill: new ol.style.Fill({ color: '#f44336' }),  // Red
            stroke: new ol.style.Stroke({
                color: '#d32f2f',
                width: config.strokeWidth * 1.5
            })
        });
    } else {
        const imageCacheKey = `poi_marker_${styleKey}_${getVisualOptionsCacheSuffix()}_${currentResolution.toFixed(4)}`;
        imageStyle = getCachedStyle(STYLE_CACHE.poi, imageCacheKey, () => {
            if (configUsesIcon(config)) {
                const iconHeight = getInterpolatedIconSize(config, currentResolution);
                return new ol.style.Icon({
                    src: config.icon,
                    scale: iconHeight / config.iconHeight,
                });
            }
            return new ol.style.Circle({
                radius: radius,
                fill: new ol.style.Fill({ color: config.color }),
                stroke: new ol.style.Stroke({
                    color: config.strokeColor,
                    width: config.strokeWidth
                })
            });
        });
    }

    // Return style with only the marker (no text)
    return new ol.style.Style({
        image: imageStyle,
        zIndex: isHighlighted ? 9999 : 0
    });
}

/**
 * Create an OpenLayers Style object for a settlement
 * @param {OL.Feature} feature - OpenLayers feature
 * @param {number} currentResolution - Current map resolution
 * @returns {OL.style.Style}
 */
function createSettlementStyle(feature, currentResolution) {
    if (!STYLES_CONFIG) {
        console.warn('Styles configuration not loaded yet');
        return null;
    }
    
    const sizeCategory = feature.get('sizeCategory');
    const config = STYLES_CONFIG.settlements.sizeCategories[sizeCategory];
    
    if (!config) {
        return null;
    }
    
    // Sparse locations may show from further out (see SPARSE_LOCATION_RULES)
    const minZoomLevel = getRelaxedMinZoomLevel(feature, config.minZoomLevel);

    // Early exit for performance - don't even check if way out of range
    if (currentResolution > minZoomLevel * 2) {
        return null;
    }
    
    // Check visibility
    const showLabel = shouldShowLabel(config, currentResolution, minZoomLevel);
    const showDotVisible = shouldShowDot(config, currentResolution, minZoomLevel);
    
    if (!showLabel && !showDotVisible) {
        return null;
    }
    
    // Get interpolated values
    const fontSize = getInterpolatedFontSize(config, currentResolution);
    const radius = getInterpolatedRadius(config, currentResolution);
    
    // Check if this feature is highlighted (from search)
    const isHighlighted = feature.get('highlighted') === true;
    
    // Cache the circle image (non-feature-specific) - unless highlighted
    let imageStyle = null;
    if (showDotVisible) {
        if (isHighlighted) {
            // Don't cache highlighted styles - create fresh red circle
            imageStyle = new ol.style.Circle({
                radius: radius * 1.3,  // Slightly larger
                fill: new ol.style.Fill({ color: '#f44336' }),  // Red
                stroke: new ol.style.Stroke({ 
                    color: '#d32f2f',
                    width: config.strokeWidth * 1.5 
                })
            });
        } else {
            const imageCacheKey = `settle_img_${sizeCategory}_${currentResolution.toFixed(4)}`;
            imageStyle = getCachedStyle(STYLE_CACHE.settlements, imageCacheKey, () => {
                return new ol.style.Circle({
                    radius: radius,
                    fill: new ol.style.Fill({ color: config.color }),
                    stroke: new ol.style.Stroke({ 
                        color: config.strokeColor, 
                        width: config.strokeWidth 
                    })
                });
            });
        }
    }
    
    // Create style with feature-specific text (not cached)
    // Set zIndex based on settlement size for decluttering priority
    // Higher population settlements get higher zIndex and won't be hidden
    // Highlighted features get maximum zIndex
    const style = new ol.style.Style({
        image: imageStyle,
        zIndex: isHighlighted ? 9999 : getSettlementDeclutterPriority(feature)
    });

    // Add text if visible (feature-specific, so not cached)
    if (showLabel) {
        const fontConfig = isHighlighted ? 'bold ' + config.textFont : config.textFont;
        const labelText = formatLabelText(feature.get('name'));
        style.setText(new ol.style.Text({
            text: labelText,
            offsetY: getLabelOffsetY(config, config, currentResolution, fontSize, labelText.includes('\n')),
            font: constructFontString(fontConfig, fontSize),
            fill: new ol.style.Fill({ color: isHighlighted ? '#d32f2f' : getEffectiveTextFillColor(config) }),
            stroke: buildTextStroke(getEffectiveTextStrokeColor(config), isHighlighted ? config.textStrokeWidth * 1.3 : config.textStrokeWidth)
        }));
    }

    return style;
}

/**
 * Create an OpenLayers Style object for a settlement marker only (no label)
 * Used for the always-visible marker layer underneath the decluttered label layer
 * @param {OL.Feature} feature - OpenLayers feature
 * @param {number} currentResolution - Current map resolution
 * @returns {OL.style.Style}
 */
function createSettlementMarkerOnlyStyle(feature, currentResolution) {
    if (!STYLES_CONFIG) {
        return null;
    }
    
    const sizeCategory = feature.get('sizeCategory');
    const config = STYLES_CONFIG.settlements.sizeCategories[sizeCategory];
    
    if (!config) {
        return null;
    }
    
    // Sparse locations may show from further out (see SPARSE_LOCATION_RULES)
    const minZoomLevel = getRelaxedMinZoomLevel(feature, config.minZoomLevel);

    // Early exit for performance
    if (currentResolution > minZoomLevel * 2) {
        return null;
    }
    
    // Check if dot should be visible
    const showDotVisible = shouldShowDot(config, currentResolution, minZoomLevel);
    
    if (!showDotVisible) {
        return null;
    }
    
    // Get interpolated radius
    const radius = getInterpolatedRadius(config, currentResolution);
    
    // Check if this feature is highlighted (from search)
    const isHighlighted = feature.get('highlighted') === true;
    
    // Cache the circle image - unless highlighted
    let imageStyle = null;
    if (isHighlighted) {
        // Don't cache highlighted styles - create fresh red circle
        imageStyle = new ol.style.Circle({
            radius: radius * 1.3,  // Slightly larger
            fill: new ol.style.Fill({ color: '#f44336' }),  // Red
            stroke: new ol.style.Stroke({ 
                color: '#d32f2f',
                width: config.strokeWidth * 1.5 
            })
        });
    } else {
        const imageCacheKey = `settle_marker_${sizeCategory}_${currentResolution.toFixed(4)}`;
        imageStyle = getCachedStyle(STYLE_CACHE.settlements, imageCacheKey, () => {
            return new ol.style.Circle({
                radius: radius,
                fill: new ol.style.Fill({ color: config.color }),
                stroke: new ol.style.Stroke({ 
                    color: config.strokeColor, 
                    width: config.strokeWidth 
                })
            });
        });
    }
    
    // Return style with only the marker (no text)
    return new ol.style.Style({
        image: imageStyle,
        zIndex: isHighlighted ? 9999 : 0
    });
}

/**
 * Font size multipliers for individual region labels, by region name: these
 * regions use the Nation-State style, but its size overwhelms them at low zoom
 */
const REGION_LABEL_SCALE = {
    'Westerland': 0.6,
    'Athel Loren': 0.6,
    'Border Princes': 0.6,
    'The Badlands': 0.6
};

/**
 * Create an OpenLayers Style object for a province label
 * @param {OL.Feature} feature - OpenLayers feature
 * @param {number} currentResolution - Current map resolution
 * @returns {OL.style.Style}
 */
function createProvinceStyle(feature, currentResolution) {
    if (!STYLES_CONFIG) {
        console.warn('Styles configuration not loaded yet');
        return null;
    }
    
    // Keyed by svg_layer (Nation-State, Grand-Province, Province, Sub-Province)
    const config = STYLES_CONFIG.provinces[feature.get('provinceStyleKey')];
    
    if (!config) {
        return null;
    }
    
    // Check if should be visible (early exit)
    if (!shouldShowLabel(config, currentResolution)) {
        return null;
    }
    
    // Get interpolated font size, scaled down for the regions listed in REGION_LABEL_SCALE
    const fontSize = getInterpolatedFontSize(config, currentResolution)
        * (REGION_LABEL_SCALE[feature.get('name')] ?? 1);

    // Province labels are text-only and feature-specific, so less benefit from caching
    // The font size calculation is lightweight, so we create fresh styles
    return new ol.style.Style({
        text: new ol.style.Text({
            text: formatLabelText(feature.get('label') || feature.get('name')),
            font: constructFontString(config.textFont, fontSize),
            fill: new ol.style.Fill({ color: getEffectiveTextFillColor(config) }),
            stroke: buildTextStroke(getEffectiveTextStrokeColor(config), config.textStrokeWidth)
        })
    });
}

/**
 * Create an OpenLayers Style object for a tribe label (greenskin, northmen or araby)
 * @param {OL.Feature} feature - OpenLayers feature
 * @param {number} currentResolution - Current map resolution
 * @returns {OL.style.Style}
 */
function createTribeStyle(feature, currentResolution) {
    if (!STYLES_CONFIG) return null;

    const config = STYLES_CONFIG.tribes[getTribeLabel(feature)];

    if (!config) return null;
    if (!shouldShowLabel(config, currentResolution)) return null;

    const fontSize = getInterpolatedFontSize(config, currentResolution);
    const isGreenskin = feature.get('tribeGroup') === 'Greenskins';
    const rawName = feature.get('name') || '';
    const labelText = !isGreenskin
        ? formatLabelText(rawName.toUpperCase())
        : formatWaterLabelText(rawName);
    return new ol.style.Style({
        text: new ol.style.Text({
            text: labelText,
            font: constructFontString(config.textFont, fontSize),
            fill: new ol.style.Fill({ color: getEffectiveTextFillColor(config) }),
            stroke: buildTextStroke(getEffectiveTextStrokeColor(config), config.textStrokeWidth)
        })
    });
}

/**
 * Create an OpenLayers Style object for a water label
 * @param {OL.Feature} feature - OpenLayers feature
 * @param {number} currentResolution - Current map resolution
 * @returns {OL.style.Style}
 */
function createWaterStyle(feature, currentResolution) {
    if (!STYLES_CONFIG) {
        console.warn('Styles configuration not loaded yet');
        return null;
    }
    
    const waterbodyType = feature.get('waterbodyType');
    const config = STYLES_CONFIG.water[waterbodyType];
    
    if (!config) {
        return null;
    }
    
    // Check if should be visible (early exit)
    if (!shouldShowLabel(config, currentResolution)) {
        return null;
    }
    
    // Get interpolated font size
    const fontSize = getInterpolatedFontSize(config, currentResolution);
    
    // Water labels are text-only and feature-specific, so less benefit from caching
    // The font size calculation is lightweight, so we create fresh styles
    return new ol.style.Style({
        text: new ol.style.Text({
            text: formatWaterLabelText(feature.get('name')),
            font: constructFontString(config.textFont, fontSize),
            fill: new ol.style.Fill({ color: getEffectiveTextFillColor(config) }),
            stroke: buildTextStroke(getEffectiveTextStrokeColor(config), config.textStrokeWidth)
        })
    });
}

// Current view extent (set by MapManager before each frame) so off-screen river
// label pieces aren't drawn - zoomed in, a long river has hundreds of them.
let RIVER_VIEW_EXTENT = null;

/**
 * Record the view extent for the next frame's river labels
 * @param {number[]} extent
 */
function setRiverViewExtent(extent) {
    RIVER_VIEW_EXTENT = extent;
}

/**
 * Create the styles for a river: an invisible line (so the river can still be
 * clicked) plus labels running along its course.
 *
 * OpenLayers 7.0 has no Text `repeat` option, so to repeat labels along long
 * rivers each river is cut, per half zoom step, into pieces about
 * labelSpacingPx screen pixels long, and each piece is labelled at its middle
 * ('line' placement keeps text upright; maxAngle/overflow skip tight bends and
 * pieces too short for the name). The river layer is decluttered and sits below
 * the other label layers, so settlement, region and POI labels win collisions.
 * Prominence comes from the river's length tier (rivers.tiers in styles-config.json).
 * @param {OL.Feature} feature - River feature (see RiverData)
 * @param {number} currentResolution - Current map resolution
 * @returns {OL.style.Style[]}
 */
function createRiverStyle(feature, currentResolution) {
    if (!STYLES_CONFIG || !STYLES_CONFIG.rivers) {
        return null;
    }
    const config = STYLES_CONFIG.rivers;
    const tier = config.tiers[feature.get('riverTier')];
    const styles = [];

    // Invisible but hit-detectable line (a fully transparent stroke isn't clickable)
    const lineMax = tier.lineMaxResolution === null ? Infinity : tier.lineMaxResolution;
    if (currentResolution <= lineMax) {
        styles.push(getCachedStyle(STYLE_CACHE.rivers, 'river_hit_line', () => new ol.style.Style({
            stroke: new ol.style.Stroke({ color: config.hitStrokeColor, width: config.hitStrokeWidth })
        })));
    }

    if (currentResolution > tier.labelMaxResolution) {
        return styles;
    }

    const step = Math.round(Math.log2(currentResolution) * 2);
    const stepResolution = Math.pow(2, step / 2);
    // 0 where the tier's labels first appear, 1 at detailResolution (log scale)
    const t = Math.min(1, Math.max(0,
        Math.log(tier.labelMaxResolution / stepResolution) / Math.log(tier.labelMaxResolution / config.detailResolution)));
    const fontSize = Math.round(tier.fontSize[0] + (tier.fontSize[1] - tier.fontSize[0]) * t);
    const spacingPx = config.labelSpacingPx[0] + (config.labelSpacingPx[1] - config.labelSpacingPx[0]) * t;

    // The selected river's labels are bold and darker, and placed first among river labels
    const isHighlighted = feature.get('highlighted') === true;
    const text = new ol.style.Text({
        text: feature.get('name'),
        placement: 'line',
        maxAngle: (config.maxAngleDegrees * Math.PI) / 180,
        overflow: false,
        font: constructFontString(isHighlighted ? 'bold ' + config.textFont : config.textFont, fontSize),
        fill: new ol.style.Fill({ color: isHighlighted ? config.highlight.labelColor : getEffectiveTextFillColor(config) }),
        stroke: buildTextStroke(getEffectiveTextStrokeColor(config), config.textStrokeWidth)
    });

    for (const piece of getRiverLabelPieces(feature, step, spacingPx * stepResolution)) {
        if (RIVER_VIEW_EXTENT) {
            // Keep pieces within the view plus a margin of half its size (covers small
            // pans, and more than the layer's render buffer)
            const [minX, minY, maxX, maxY] = RIVER_VIEW_EXTENT;
            const marginX = (maxX - minX) / 2;
            const marginY = (maxY - minY) / 2;
            const e = piece.extent;
            if (e[2] < minX - marginX || e[0] > maxX + marginX || e[3] < minY - marginY || e[1] > maxY + marginY) {
                continue;
            }
        }
        styles.push(new ol.style.Style({ geometry: piece.geometry, text, zIndex: isHighlighted ? 9999 : 0 }));
    }
    return styles;
}

/**
 * Style for the selected river's visible line (MapManager's river highlight layer,
 * which adds a canvas drop shadow): a coloured line on a white casing.
 * @returns {OL.style.Style[]}
 */
function createRiverHighlightStyle() {
    if (!STYLES_CONFIG || !STYLES_CONFIG.rivers || !STYLES_CONFIG.rivers.highlight) {
        return null;
    }
    const highlight = STYLES_CONFIG.rivers.highlight;
    return getCachedStyle(STYLE_CACHE.rivers, 'river_highlight_line', () => [
        new ol.style.Style({
            stroke: new ol.style.Stroke({ color: highlight.casingColor, width: highlight.casingWidth, lineCap: 'round', lineJoin: 'round' })
        }),
        new ol.style.Style({
            stroke: new ol.style.Stroke({ color: highlight.color, width: highlight.width, lineCap: 'round', lineJoin: 'round' })
        })
    ]);
}

/**
 * A river's label pieces for a zoom step, cut once and cached on the feature
 * @param {OL.Feature} feature - River feature
 * @param {number} step - Half zoom step (round(log2(resolution) * 2))
 * @param {number} pieceLength - Piece length in map units
 * @returns {{geometry: ol.geom.LineString, extent: number[]}[]}
 */
function getRiverLabelPieces(feature, step, pieceLength) {
    const cache = feature.get('labelPieces');
    if (!cache.has(step)) {
        const geometry = feature.getGeometry();
        // A MultiLineString river is labelled along each of its parts
        const parts = geometry.getType() === 'MultiLineString' ? geometry.getCoordinates() : [geometry.getCoordinates()];
        const pieces = parts.flatMap(part => splitRiverLine(part, pieceLength)).map(coordinates => {
            const pieceGeometry = new ol.geom.LineString(coordinates);
            return { geometry: pieceGeometry, extent: pieceGeometry.getExtent() };
        });
        cache.set(step, pieces);
    }
    return cache.get(step);
}

/**
 * Cut a line into consecutive pieces of (at most) pieceLength map units
 * @param {number[][]} coordinates
 * @param {number} pieceLength
 * @returns {number[][][]}
 */
function splitRiverLine(coordinates, pieceLength) {
    const pieces = [];
    let current = [coordinates[0]];
    let remaining = pieceLength;
    for (let i = 1; i < coordinates.length; i++) {
        let [x0, y0] = coordinates[i - 1];
        const [x1, y1] = coordinates[i];
        let segment = Math.hypot(x1 - x0, y1 - y0);
        while (segment > remaining) {
            const f = remaining / segment;
            const cut = [x0 + (x1 - x0) * f, y0 + (y1 - y0) * f];
            current.push(cut);
            pieces.push(current);
            current = [cut];
            x0 = cut[0];
            y0 = cut[1];
            segment -= remaining;
            remaining = pieceLength;
        }
        current.push(coordinates[i]);
        remaining -= segment;
    }
    if (current.length > 1) {
        pieces.push(current);
    }
    return pieces;
}

/**
 * Create an OpenLayers Style object for a dwarf settlement
 * @param {OL.Feature} feature - OpenLayers feature
 * @param {number} currentResolution - Current map resolution
 * @returns {OL.style.Style}
 */
function createDwarfSettlementStyle(feature, currentResolution) {
    if (!STYLES_CONFIG) {
        console.warn('Styles configuration not loaded yet');
        return null;
    }
    
    const dwarfType = feature.get('dwarfType');
    const config = STYLES_CONFIG.dwarfSettlements[dwarfType];
    
    if (!config) {
        return null;
    }
    
    // Sparse locations may show from further out (see SPARSE_LOCATION_RULES)
    const minZoomLevel = getRelaxedMinZoomLevel(feature, config.minZoomLevel);

    // Early exit for performance - don't even check if way out of range
    if (currentResolution > minZoomLevel * 2) {
        return null;
    }
    
    // Check visibility
    const showLabel = shouldShowLabel(config, currentResolution, minZoomLevel);
    const showDotVisible = shouldShowDot(config, currentResolution, minZoomLevel);
    
    if (!showLabel && !showDotVisible) {
        return null;
    }
    
    // Get interpolated values
    const fontSize = getInterpolatedFontSize(config, currentResolution);
    const radius = getInterpolatedRadius(config, currentResolution);
    
    // Check if this feature is highlighted (from search)
    const isHighlighted = feature.get('highlighted') === true;
    
    // Cache the circle image (non-feature-specific) - unless highlighted
    let imageStyle = null;
    if (showDotVisible) {
        if (isHighlighted) {
            // Don't cache highlighted styles - create fresh red circle
            imageStyle = new ol.style.Circle({
                radius: radius * 1.3,  // Slightly larger
                fill: new ol.style.Fill({ color: '#f44336' }),  // Red
                stroke: new ol.style.Stroke({ 
                    color: '#d32f2f',
                    width: config.strokeWidth * 1.5 
                })
            });
        } else {
            const isFallen = feature.get('isFallen') === true && !!config.fallenIcon;
            const iconSrc = configUsesIcon(config) ? (isFallen ? config.fallenIcon : config.icon) : null;
            const imageCacheKey = `dwarf_img_${dwarfType}_${isFallen}_${getVisualOptionsCacheSuffix()}_${currentResolution.toFixed(4)}`;
            imageStyle = getCachedStyle(STYLE_CACHE.settlements, imageCacheKey, () => {
                if (iconSrc) {
                    const iconHeight = getInterpolatedIconSize(config, currentResolution);
                    return new ol.style.Icon({
                        src: iconSrc,
                        scale: iconHeight / config.iconHeight,
                    });
                }
                return new ol.style.Circle({
                    radius: radius,
                    fill: new ol.style.Fill({ color: config.color }),
                    stroke: new ol.style.Stroke({
                        color: config.strokeColor,
                        width: config.strokeWidth
                    })
                });
            });
        }
    }

    // Create style with feature-specific text (not cached)
    // Set zIndex based on settlement type for decluttering priority
    // Highlighted features get maximum zIndex
    const style = new ol.style.Style({
        image: imageStyle,
        zIndex: isHighlighted ? 9999 : getSettlementDeclutterPriority(feature)
    });
    
    // Add text if visible (feature-specific, so not cached)
    if (showLabel) {
        const fontConfig = isHighlighted ? 'bold ' + config.textFont : config.textFont;
        const labelText = formatLabelText(feature.get('name'));
        style.setText(new ol.style.Text({
            text: labelText,
            offsetY: getLabelOffsetY(config, config, currentResolution, fontSize, labelText.includes('\n')),
            font: constructFontString(fontConfig, fontSize),
            fill: new ol.style.Fill({ color: isHighlighted ? '#d32f2f' : getEffectiveTextFillColor(config) }),
            stroke: buildTextStroke(getEffectiveTextStrokeColor(config), isHighlighted ? config.textStrokeWidth * 1.3 : config.textStrokeWidth)
        }));
    }

    return style;
}

/**
 * Create an OpenLayers Style object (marker/icon + label) for a settlement drawn
 * from a single style config, as used by wood elf and Nehekhara settlements
 * @param {OL.Feature} feature - OpenLayers feature
 * @param {number} currentResolution - Current map resolution
 * @param {object} config - Style config entry
 * @param {string} cacheKeyPrefix - Style cache key prefix, unique per config
 * @returns {OL.style.Style}
 */
function createConfiguredSettlementStyle(feature, currentResolution, config, cacheKeyPrefix) {
    if (!config) {
        return null;
    }

    // Sparse locations may show from further out (see SPARSE_LOCATION_RULES)
    const minZoomLevel = getRelaxedMinZoomLevel(feature, config.minZoomLevel);

    // Early exit for performance
    if (currentResolution > minZoomLevel * 2) {
        return null;
    }

    // Check visibility
    const showLabel = shouldShowLabel(config, currentResolution, minZoomLevel);
    const showDotVisible = shouldShowDot(config, currentResolution, minZoomLevel);

    if (!showLabel && !showDotVisible) {
        return null;
    }

    // Get interpolated values
    const fontSize = getInterpolatedFontSize(config, currentResolution);
    const radius = getInterpolatedRadius(config, currentResolution);

    // Check if this feature is highlighted (from search)
    const isHighlighted = feature.get('highlighted') === true;

    let imageStyle = null;
    if (showDotVisible) {
        if (isHighlighted) {
            imageStyle = new ol.style.Circle({
                radius: radius * 1.3,
                fill: new ol.style.Fill({ color: '#f44336' }),
                stroke: new ol.style.Stroke({
                    color: '#d32f2f',
                    width: config.strokeWidth * 1.5
                })
            });
        } else {
            const imageCacheKey = `${cacheKeyPrefix}_img_${getVisualOptionsCacheSuffix()}_${currentResolution.toFixed(4)}`;
            imageStyle = getCachedStyle(STYLE_CACHE.settlements, imageCacheKey, () => {
                if (configUsesIcon(config)) {
                    const iconHeight = getInterpolatedIconSize(config, currentResolution);
                    return new ol.style.Icon({
                        src: config.icon,
                        scale: iconHeight / config.iconHeight,
                    });
                }
                return new ol.style.Circle({
                    radius: radius,
                    fill: new ol.style.Fill({ color: config.color }),
                    stroke: new ol.style.Stroke({
                        color: config.strokeColor,
                        width: config.strokeWidth
                    })
                });
            });
        }
    }

    const style = new ol.style.Style({
        image: imageStyle,
        zIndex: isHighlighted ? 9999 : getSettlementDeclutterPriority(feature)
    });

    if (showLabel) {
        const fontConfig = isHighlighted ? 'bold ' + config.textFont : config.textFont;
        const labelText = formatLabelText(feature.get('name'));
        style.setText(new ol.style.Text({
            text: labelText,
            offsetY: getLabelOffsetY(config, config, currentResolution, fontSize, labelText.includes('\n')),
            font: constructFontString(fontConfig, fontSize),
            fill: new ol.style.Fill({ color: isHighlighted ? '#d32f2f' : getEffectiveTextFillColor(config) }),
            stroke: buildTextStroke(getEffectiveTextStrokeColor(config), isHighlighted ? config.textStrokeWidth * 1.3 : config.textStrokeWidth)
        }));
    }

    return style;
}

/**
 * Create an OpenLayers Style object for a wood elf settlement
 * @param {OL.Feature} feature - OpenLayers feature
 * @param {number} currentResolution - Current map resolution
 * @returns {OL.style.Style}
 */
function createWoodElfSettlementStyle(feature, currentResolution) {
    if (!STYLES_CONFIG) {
        console.warn('Styles configuration not loaded yet');
        return null;
    }
    return createConfiguredSettlementStyle(feature, currentResolution, STYLES_CONFIG.woodElfSettlements['default'], 'woodelf');
}

/**
 * Get the style config for a Nehekhara settlement: its type's entry (e.g. 'Tomb City'), else 'default'
 * @param {OL.Feature} feature - OpenLayers feature
 * @returns {{config: object, cacheKeyPrefix: string}}
 */
function getNehekharaSettlementConfig(feature) {
    const configs = STYLES_CONFIG.nehekharaSettlements || {};
    const type = feature.get('nehekharaType');
    const key = type && configs[type] ? type : 'default';
    return { config: configs[key], cacheKeyPrefix: `nehekhara_${key}` };
}

/**
 * Create an OpenLayers Style object for a Nehekhara settlement
 * @param {OL.Feature} feature - OpenLayers feature
 * @param {number} currentResolution - Current map resolution
 * @returns {OL.style.Style}
 */
function createNehekharaSettlementStyle(feature, currentResolution) {
    if (!STYLES_CONFIG) {
        console.warn('Styles configuration not loaded yet');
        return null;
    }
    const { config, cacheKeyPrefix } = getNehekharaSettlementConfig(feature);
    return createConfiguredSettlementStyle(feature, currentResolution, config, cacheKeyPrefix);
}

/**
 * Create label style for any settlement feature in the combined settlement layer.
 * Routes to the appropriate settlement style function by feature type.
 * @param {OL.Feature} feature - OpenLayers feature
 * @param {number} currentResolution - Current map resolution
 * @returns {OL.style.Style}
 */
function createUnifiedSettlementStyle(feature, currentResolution) {
    const featureType = feature.get('featureType');

    if (featureType === 'poi') {
        const poiLayerVisible = typeof mapManager !== 'undefined'
            ? mapManager.getPOILayer()?.getVisible() !== false
            : true;

        return poiLayerVisible ? createPOIStyle(feature, currentResolution) : null;
    }

    if (featureType === 'dwarf') {
        return createDwarfSettlementStyle(feature, currentResolution);
    }

    if (featureType === 'woodelf') {
        return createWoodElfSettlementStyle(feature, currentResolution);
    }

    if (featureType === 'nehekhara') {
        return createNehekharaSettlementStyle(feature, currentResolution);
    }

    return createSettlementStyle(feature, currentResolution);
}

/**
 * Create an OpenLayers Style object for a settlement marker only (no label), drawn
 * from a single style config. Used for the always-visible marker layers underneath
 * the decluttered label layer (wood elf and Nehekhara settlements)
 * @param {OL.Feature} feature - OpenLayers feature
 * @param {number} currentResolution - Current map resolution
 * @param {object} config - Style config entry
 * @param {string} cacheKeyPrefix - Style cache key prefix, unique per config
 * @returns {OL.style.Style}
 */
function createConfiguredSettlementMarkerOnlyStyle(feature, currentResolution, config, cacheKeyPrefix) {
    if (!config) {
        return null;
    }

    // Sparse locations may show from further out (see SPARSE_LOCATION_RULES)
    const minZoomLevel = getRelaxedMinZoomLevel(feature, config.minZoomLevel);

    // Early exit for performance
    if (currentResolution > minZoomLevel * 2) {
        return null;
    }

    const showDotVisible = shouldShowDot(config, currentResolution, minZoomLevel);

    if (!showDotVisible) {
        return null;
    }

    const radius = getInterpolatedRadius(config, currentResolution);
    const isHighlighted = feature.get('highlighted') === true;

    let imageStyle = null;
    if (isHighlighted) {
        imageStyle = new ol.style.Circle({
            radius: radius * 1.3,
            fill: new ol.style.Fill({ color: '#f44336' }),
            stroke: new ol.style.Stroke({
                color: '#d32f2f',
                width: config.strokeWidth * 1.5
            })
        });
    } else {
        const imageCacheKey = `${cacheKeyPrefix}_marker_${getVisualOptionsCacheSuffix()}_${currentResolution.toFixed(4)}`;
        imageStyle = getCachedStyle(STYLE_CACHE.settlements, imageCacheKey, () => {
            if (configUsesIcon(config)) {
                const iconHeight = getInterpolatedIconSize(config, currentResolution);
                return new ol.style.Icon({
                    src: config.icon,
                    scale: iconHeight / config.iconHeight,
                });
            }
            return new ol.style.Circle({
                radius: radius,
                fill: new ol.style.Fill({ color: config.color }),
                stroke: new ol.style.Stroke({
                    color: config.strokeColor,
                    width: config.strokeWidth
                })
            });
        });
    }

    return new ol.style.Style({
        image: imageStyle,
        zIndex: isHighlighted ? 9999 : 0
    });
}

/**
 * Create an OpenLayers Style object for a wood elf settlement marker only (no label)
 * @param {OL.Feature} feature - OpenLayers feature
 * @param {number} currentResolution - Current map resolution
 * @returns {OL.style.Style}
 */
function createWoodElfSettlementMarkerOnlyStyle(feature, currentResolution) {
    if (!STYLES_CONFIG) {
        return null;
    }
    return createConfiguredSettlementMarkerOnlyStyle(feature, currentResolution, STYLES_CONFIG.woodElfSettlements['default'], 'woodelf');
}

/**
 * Create an OpenLayers Style object for a Nehekhara settlement marker only (no label)
 * @param {OL.Feature} feature - OpenLayers feature
 * @param {number} currentResolution - Current map resolution
 * @returns {OL.style.Style}
 */
function createNehekharaSettlementMarkerOnlyStyle(feature, currentResolution) {
    if (!STYLES_CONFIG) {
        return null;
    }
    const { config, cacheKeyPrefix } = getNehekharaSettlementConfig(feature);
    return createConfiguredSettlementMarkerOnlyStyle(feature, currentResolution, config, cacheKeyPrefix);
}

/**
 * Create an OpenLayers Style object for a dwarf settlement marker only (no label)
 * Used for the always-visible marker layer underneath the decluttered label layer
 * @param {OL.Feature} feature - OpenLayers feature
 * @param {number} currentResolution - Current map resolution
 * @returns {OL.style.Style}
 */
function createDwarfSettlementMarkerOnlyStyle(feature, currentResolution) {
    if (!STYLES_CONFIG) {
        return null;
    }
    
    const dwarfType = feature.get('dwarfType');
    const config = STYLES_CONFIG.dwarfSettlements[dwarfType];
    
    if (!config) {
        return null;
    }
    
    // Sparse locations may show from further out (see SPARSE_LOCATION_RULES)
    const minZoomLevel = getRelaxedMinZoomLevel(feature, config.minZoomLevel);

    // Early exit for performance
    if (currentResolution > minZoomLevel * 2) {
        return null;
    }
    
    // Check if dot should be visible
    const showDotVisible = shouldShowDot(config, currentResolution, minZoomLevel);
    
    if (!showDotVisible) {
        return null;
    }
    
    // Get interpolated radius
    const radius = getInterpolatedRadius(config, currentResolution);
    
    // Check if this feature is highlighted (from search)
    const isHighlighted = feature.get('highlighted') === true;
    
    // Cache the circle image - unless highlighted
    let imageStyle = null;
    if (isHighlighted) {
        // Don't cache highlighted styles - create fresh red circle
        imageStyle = new ol.style.Circle({
            radius: radius * 1.3,  // Slightly larger
            fill: new ol.style.Fill({ color: '#f44336' }),  // Red
            stroke: new ol.style.Stroke({ 
                color: '#d32f2f',
                width: config.strokeWidth * 1.5 
            })
        });
    } else {
        const isFallen = feature.get('isFallen') === true && !!config.fallenIcon;
        const iconSrc = configUsesIcon(config) ? (isFallen ? config.fallenIcon : config.icon) : null;
        const imageCacheKey = `dwarf_marker_${dwarfType}_${isFallen}_${getVisualOptionsCacheSuffix()}_${currentResolution.toFixed(4)}`;
        imageStyle = getCachedStyle(STYLE_CACHE.settlements, imageCacheKey, () => {
            if (iconSrc) {
                const iconHeight = getInterpolatedIconSize(config, currentResolution);
                return new ol.style.Icon({
                    src: iconSrc,
                    scale: iconHeight / config.iconHeight,
                });
            }
            return new ol.style.Circle({
                radius: radius,
                fill: new ol.style.Fill({ color: config.color }),
                stroke: new ol.style.Stroke({
                    color: config.strokeColor,
                    width: config.strokeWidth
                })
            });
        });
    }
    
    // Return style with only the marker (no text)
    return new ol.style.Style({
        image: imageStyle,
        zIndex: isHighlighted ? 9999 : 0
    });
}
