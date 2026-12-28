/**
 * Refresh beta: label engine (loaded only by refresh_beta.html).
 *
 * The live page draws region, geographic and tribe names on their own layers
 * with no decluttering, so they print over settlement and POI labels. Here
 * every label on the map goes through one declutter pass, ranked by zoom:
 *
 *  - Zoomed out, realm and sea names win, then the largest cities.
 *  - At moderate zoom (Reikland / Altdorf), towns win over region names, and
 *    region names win over villages, POIs and minor features.
 *  - POI labels appear later than town labels and use a quieter style, so
 *    they read as annotations rather than places.
 *  - Text too small to read (under MIN_TEXT_PX) is never drawn, so it doesn't
 *    take room from labels that are readable.
 *
 * Nothing in the shared js/ files changes: this script patches the style
 * config after it loads, wraps a few MapManager methods, and gives the
 * combined label layer a new style function. Load it after styling.js and
 * map-manager.js, and before app.js.
 */
(function () {
    'use strict';

    const SANS = "'Source Sans 3', 'Segoe UI', Arial, sans-serif";
    const SERIF = "'EB Garamond', Garamond, Georgia, serif";
    const MIN_TEXT_PX = 8.5;

    // Label colours (settlement and POI labels count as "default black" for the
    // Light text option, see usesDefaultBlackText below)
    const INK = '#1e1a15';
    const POI_INK = '#4f4132';
    const HALO = 'rgba(255, 252, 245, 0.92)';
    const HIGHLIGHT = '#b3261e';

    // ---- style config overrides --------------------------------------------------

    /** Largest resolution at which each kind of label shows its text (its marker keeps its own range) */
    const SETTLEMENT_TEXT_MAX_RES = { 1: 0.0034, 2: 0.0052, 3: 0.012, 4: 0.03, 5: Infinity, 6: Infinity };

    function patchSettlements(sizes) {
        const set = (size, values) => Object.assign(sizes[size], { textFillColor: INK, textStrokeColor: HALO }, values);
        set(1, { textFont: SANS, minFontSize: 10, maxFontSize: 12, minFontZoom: 0.0034, maxFontZoom: 0.0012, textStrokeWidth: 2.5 });
        set(2, { textFont: SANS, minFontSize: 10.5, maxFontSize: 13, minFontZoom: 0.0052, maxFontZoom: 0.0015, textStrokeWidth: 2.5 });
        set(3, { textFont: `600 ${SANS}`, minFontSize: 10.5, maxFontSize: 15, minFontZoom: 0.012, maxFontZoom: 0.0015, textStrokeWidth: 3 });
        set(4, { textFont: `600 ${SANS}`, minFontSize: 11.5, maxFontSize: 17, minFontZoom: 0.03, maxFontZoom: 0.0015, textStrokeWidth: 3 });
        set(5, { textFont: `700 ${SANS}`, minFontSize: 13, maxFontSize: 20, minFontZoom: 0.03, maxFontZoom: 0.0015, textStrokeWidth: 3.5 });
        set(6, { textFont: `700 ${SANS}`, minFontSize: 15, maxFontSize: 24, minFontZoom: 0.03, maxFontZoom: 0.0015, textStrokeWidth: 4 });
    }

    /** Swap the configured family (Arial) for the beta's own, keeping style/weight keywords */
    function withFamily(textFont, family) {
        if (!textFont) return family;
        const keywords = textFont.trim().split(/\s+/).filter(w => /^(italic|oblique|bold|bolder|lighter|[1-9]00)$/.test(w));
        return [...new Set(keywords)].concat(family).join(' ');
    }

    function patchConfig(config) {
        patchSettlements(config.settlements.sizeCategories);

        // Other peoples' settlements keep their colours; only the family and halo change
        for (const group of ['dwarfSettlements', 'woodElfSettlements', 'nehekharaSettlements']) {
            Object.values(config[group] || {}).forEach((c) => {
                if (c && c.textFont) {
                    c.textFont = withFamily(c.textFont, SANS);
                    c.textStrokeColor = HALO;
                    c.textStrokeWidth = Math.min(c.textStrokeWidth || 3, 3);
                    c.minFontSize = Math.max(c.minFontSize || 0, 10);
                }
            });
        }

        // POIs: quieter italic annotations, a little smaller than towns
        const poi = config.poi.default;
        Object.assign(poi, {
            textFont: `italic ${SANS}`, textFillColor: POI_INK, textStrokeColor: HALO, textStrokeWidth: 2.5,
            minFontSize: 10, maxFontSize: 13, minFontZoom: 0.006, maxFontZoom: 0.0008
        });
        Object.values(config.poi).forEach((c) => {
            if (c !== poi && c.textFont) c.textFont = withFamily(c.textFont, SANS);
        });
        // Markers only once they mean something: plain POI dots just before their labels,
        // icons (castles, shrines, monoliths) from moderate zoom, landmark icons earlier
        poi.minZoomLevel = 0.0045;
        const poiRange = (type, minZoomLevel) => {
            if (config.poi[type]) config.poi[type].minZoomLevel = minZoomLevel;
        };
        ['Fortification', 'Chaos Shrine', 'Ancient Monoliths', 'Obelisk'].forEach(t => poiRange(t, 0.008));
        ['Chaos Fortress', 'Pyramid'].forEach(t => poiRange(t, 0.02));
        poiRange('Mountain Peak', 0.006);

        // Regions: letter-spaced serif capitals in a warm translucent ink
        const region = (key, values) => Object.assign(config.provinces[key], {
            textFont: `600 ${SERIF}`, textStrokeColor: 'rgba(255, 250, 240, 0.45)', textStrokeWidth: 2
        }, values);
        region('Nation-State', { textFillColor: 'rgba(72, 48, 28, 0.58)', minFontSize: 22, maxFontSize: 34, minFontZoom: 0.035, maxFontZoom: 0.015 });
        region('Grand-Province', { textFillColor: 'rgba(76, 50, 28, 0.62)', minFontSize: 13, maxFontSize: 24, minFontZoom: 0.025, maxFontZoom: 0.005 });
        region('Province', { textFillColor: 'rgba(80, 54, 32, 0.6)', minFontSize: 11, maxFontSize: 19, minFontZoom: 0.015, maxFontZoom: 0.003, minZoomLevel: 0.015 });
        region('Sub-Province', { textFillColor: 'rgba(90, 64, 40, 0.55)', minFontSize: 10, maxFontSize: 16, minFontZoom: 0.007, maxFontZoom: 0.0012, minZoomLevel: 0.007 });

        // Seas, lakes, hills, forests: serif italics in their own colours
        Object.values(config.water).forEach((c) => {
            c.textFont = withFamily(c.textFont, SERIF).replace(/^(?!.*\b[1-9]00\b)/, '500 ');
            c.textStrokeColor = 'rgba(255, 252, 245, 0.75)';
            c.textStrokeWidth = Math.min(c.textStrokeWidth || 2, 2);
            c.minFontSize = Math.max(c.minFontSize || 0, 10);
        });
        // Mountain ranges are wide; cap them so they take less room from towns
        Object.assign(config.water['Mountain Range'], { maxFontSize: 22 });

        // Tribes: greenskins in italic red, northmen and araby like regions
        Object.entries(config.tribes).forEach(([key, c]) => {
            c.textFont = withFamily(c.textFont, SERIF).replace(/\bbold\b/, '600');
            if (/Greenskin/.test(key)) {
                c.textStrokeColor = 'rgba(255, 252, 245, 0.7)';
                c.minFontSize = Math.max(c.minFontSize, 10);
            } else {
                c.textStrokeColor = 'rgba(255, 250, 240, 0.4)';
                c.textStrokeWidth = 2;
                c.textFillColor = /Araby/.test(key) ? 'rgba(110, 62, 18, 0.5)' : 'rgba(60, 50, 44, 0.5)';
                c.minFontSize = Math.max(c.minFontSize, 10);
            }
        });

        if (config.rivers) {
            config.rivers.textFont = `italic 500 ${SERIF}`;
        }
    }

    const originalLoadStylesConfig = window.loadStylesConfig;
    window.loadStylesConfig = async function () {
        const result = await originalLoadStylesConfig.apply(this, arguments);
        try {
            patchConfig(STYLES_CONFIG);
            if (typeof clearStyleCaches === 'function') clearStyleCaches();
        } catch (error) {
            console.error('Refresh labels: could not patch the style config', error);
        }
        return result;
    };

    // Font families: the beta's own sans/serif instead of Arial / Times
    window.constructFontString = function (fontConfig, fontSize) {
        const parts = fontConfig.trim().split(/\s+/);
        let fontStyle = '';
        let fontWeight = '';
        while (parts.length) {
            if (/^(italic|oblique)$/.test(parts[0])) fontStyle = parts.shift();
            else if (/^(bold|bolder|lighter|[1-9]00)$/.test(parts[0])) fontWeight = parts.shift();
            else break;
        }
        let family = parts.join(' ') || SANS;
        if (typeof getLabelFontMode === 'function' && getLabelFontMode() === 'serif') {
            family = SERIF;
        }
        return [fontStyle, fontWeight, `${Math.round(fontSize * 2) / 2}px`, family].filter(Boolean).join(' ');
    };

    // The Light text option also turns the beta's near-black settlement and POI labels white
    window.usesDefaultBlackText = function (config) {
        return config.textFillColor === '#000' || config.textFillColor === INK || config.textFillColor === POI_INK;
    };

    // ---- ranking --------------------------------------------------------------------

    const SETTLEMENT_RANK = { 6: 60, 5: 56, 4: 50, 3: 42, 2: 30, 1: 20 };
    const POI_ICON_TYPES = new Set(['Fortification', 'Chaos Shrine', 'Chaos Fortress', 'Ancient Monoliths', 'Obelisk', 'Pyramid']);

    /**
     * Declutter rank (style zIndex) of a label: higher ranks are placed first
     * and push lower ones out. Small fixed set of values, so OpenLayers keeps
     * few z-index buckets.
     */
    function rankOf(feature, res) {
        switch (feature.get('featureType')) {
            case 'dwarf':
                if (feature.get('dwarfType') === 'Karak') return feature.get('isFallen') ? 40 : 46;
                return 28;
            case 'woodelf':
                return 40;
            case 'nehekhara':
                return feature.get('nehekharaType') === 'Tomb City' ? 50 : 22;
            case 'poi': {
                const type = feature.get('type');
                if (type === 'Mountain Peak') return 24;
                return POI_ICON_TYPES.has(type) ? 26 : 18;
            }
            case 'province':
                switch (feature.get('provinceStyleKey')) {
                    case 'Nation-State': return 72;
                    // Zoomed in, a region's name still beats the towns around it, but not cities
                    case 'Grand-Province': return res > 0.007 ? 66 : res > 0.0035 ? 55 : 45;
                    case 'Province': return res > 0.006 ? 52 : res > 0.003 ? 44 : 36;
                    default: return 32;
                }
            case 'water':
                switch (feature.get('waterbodyType')) {
                    case 'Ocean':
                    case 'Major Sea': return 70;
                    case 'Large Sea': return res > 0.008 ? 58 : 38;
                    case 'Mountain Range': return res > 0.008 ? 54 : 36;
                    case 'Medium Sea':
                    case 'Large Marsh':
                    case 'Major Hills':
                    case 'Lowland':
                    case 'Forest': return 35;
                    case 'Small Sea':
                    case 'Mountain Pass': return 33;
                    case 'Lake':
                    case 'Island': return 27;
                    default: return 25;
                }
            case 'greenskin-tribe':
                return /Major/.test(getTribeLabel(feature)) ? 31 : 23;
            case 'northmen-tribe':
            case 'araby-tribe':
                return /Major/.test(getTribeLabel(feature)) ? 45 : 35;
            default:
                return SETTLEMENT_RANK[parseInt(feature.get('sizeCategory'), 10)] || 20;
        }
    }

    /** Largest resolution at which a feature's label text is drawn */
    function textMaxResolution(feature) {
        switch (feature.get('featureType')) {
            case 'poi': {
                const type = feature.get('type');
                if (type === 'Mountain Peak') return 0.005;
                return POI_ICON_TYPES.has(type) ? 0.005 : 0.004;
            }
            case 'dwarf':
                return feature.get('dwarfType') === 'Karak' ? 0.02 : 0.005;
            case 'woodelf':
                return 0.008;
            case 'nehekhara':
                return feature.get('nehekharaType') === 'Tomb City' ? 0.03 : 0.005;
            case 'province':
            case 'water':
            case 'greenskin-tribe':
            case 'northmen-tribe':
            case 'araby-tribe':
                return Infinity;
            default:
                return SETTLEMENT_TEXT_MAX_RES[parseInt(feature.get('sizeCategory'), 10)] ?? Infinity;
        }
    }

    // ---- text shaping -------------------------------------------------------------

    const spacedCache = new Map();
    /** Letter-spaced capitals: thin spaces between letters, a wider gap between words */
    function spacedCaps(text, wide) {
        const key = (wide ? 'w|' : 'n|') + text;
        let out = spacedCache.get(key);
        if (out === undefined) {
            const letterGap = wide ? ' ' : ' ';
            const wordGap = wide ? '  ' : ' ';
            out = text.toUpperCase().split('\n').map(line => line.split(/\s+/)
                .map(word => Array.from(word).join(letterGap)).join(wordGap)).join('\n');
            spacedCache.set(key, out);
        }
        return out;
    }

    function fontPx(text) {
        const match = /(\d+(?:\.\d+)?)px/.exec(text.getFont() || '');
        return match ? parseFloat(match[1]) : 12;
    }

    // ---- install ------------------------------------------------------------------

    function install(mm) {
        const labels = mm.allSettlementLabelsSource;
        const textLayers = {
            province: mm.provinceVectorLayer,
            water: mm.waterVectorLayer,
            'greenskin-tribe': mm.greenskinTribeVectorLayer,
            'northmen-tribe': mm.northmenTribeVectorLayer,
            'araby-tribe': mm.arabyTribeVectorLayer
        };

        // The old layers keep their sources (search, counts) and their visibility
        // (the Layers toggles), but draw nothing: their labels move to the combined layer
        Object.values(textLayers).forEach((layer) => {
            layer.setStyle(null);
            layer.on('change:visible', () => labels.changed());
        });

        const originalRefresh = mm.refreshCombinedSettlementLabels.bind(mm);
        mm.refreshCombinedSettlementLabels = function () {
            originalRefresh();
            labels.addFeatures([
                ...this.provinceSource.getFeatures(),
                ...this.waterSource.getFeatures(),
                ...this.greenskinTribeSource.getFeatures(),
                ...this.northmenTribeSource.getFeatures(),
                ...this.arabyTribeSource.getFeatures()
            ]);
        };
        for (const name of ['addProvinceFeatures', 'addWaterFeatures', 'setTribeFeatures']) {
            const original = mm[name].bind(mm);
            mm[name] = function () {
                const result = original.apply(this, arguments);
                this.refreshCombinedSettlementLabels();
                return result;
            };
        }

        const styleFor = (feature, res) => {
            const type = feature.get('featureType');
            const layer = textLayers[type];
            if (layer) {
                if (!layer.getVisible()) return null;
                if (type === 'province') return createProvinceStyle(feature, res);
                if (type === 'water') return createWaterStyle(feature, res);
                return createTribeStyle(feature, res);
            }
            return createUnifiedSettlementStyle(feature, res);
        };

        mm.settlementVectorLayer.setStyle((feature, resolution) => {
            const res = resolution || mm.map.getView().getResolution();
            let style = styleFor(feature, res);
            if (Array.isArray(style)) style = style[0];
            if (!style) return null;

            const highlighted = feature.get('highlighted') === true;
            const text = style.getText();
            if (text) {
                const type = feature.get('featureType');
                // Sparse places get their names early too, like their markers (styling.js)
                const maxRes = typeof getRelaxedMinZoomLevel === 'function'
                    ? getRelaxedMinZoomLevel(feature, textMaxResolution(feature))
                    : textMaxResolution(feature);
                if (!highlighted && (res > maxRes || fontPx(text) < MIN_TEXT_PX)) {
                    style.setText(null);
                } else if (type === 'province' || type === 'northmen-tribe' || type === 'araby-tribe') {
                    const key = feature.get('provinceStyleKey');
                    text.setText(spacedCaps(text.getText(), key === 'Nation-State' || key === 'Grand-Province'));
                }
                if (highlighted && style.getText()) {
                    style.getText().setFill(new ol.style.Fill({ color: HIGHLIGHT }));
                }
            }
            if (!style.getText() && !style.getImage()) return null;
            style.setZIndex(highlighted ? 9999 : rankOf(feature, res));
            return style;
        });

        // Province, water and tribe features may already be loaded (they normally load later)
        mm.refreshCombinedSettlementLabels();
    }

    const originalInitialize = mapManager.initialize.bind(mapManager);
    mapManager.initialize = function () {
        const map = originalInitialize();
        try {
            install(this);
        } catch (error) {
            console.error('Refresh labels: could not install the label engine', error);
        }
        return map;
    };

    window.RefreshLabels = { rankOf, textMaxResolution, SANS, SERIF };
})();
