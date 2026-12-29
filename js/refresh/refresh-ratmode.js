/**
 * refresh-ratmode.js - the beta's Under-Empire view (Rat Mode), refresh_beta.html only.
 *
 * The standard map under a dark wash, with nothing on it but the places in
 * data/settlements_skavendom.geojson. The data supplies every coordinate,
 * including under-cities that share a site with a surface place (colocated_with),
 * so this file only draws what it is given.
 *
 * Each place gets one of the four Skaven icons by its type, most prominent first:
 *   City   - green with a white outline, largest (a little larger again by size_category)
 *   Warren - green with a black outline
 *   Nest   - white
 *   other  - black on a pale disc, smallest
 * Lesser places, and names, appear as you zoom in (TIERS).
 *
 * Also the major dwarf holds from data/settlements_karaz_ankor.geojson: type Karak
 * with a wiki page. Their icon follows their notes:
 *   active             - dh_white
 *   fallen, no Skaven  - dh_white_ruined
 *   Skaven among the occupants - the Skaven icon over dh_white_ruined_tilted
 * A hold that a Skaven place names as its colocated_with is drawn once, as that
 * Skaven place, with the Skaven-held icon.
 *
 * The rat-mode switch in refresh-shell.js calls AtlasRatMode.setActive(); the shell
 * turns the other layers off and back on. While active, the search bar finds only
 * Skaven places and the city sub-maps stay hidden.
 */
(function () {
    'use strict';

    const DATA_URL = 'data/settlements_skavendom.geojson';
    const HOLDS_URL = 'data/settlements_karaz_ankor.geojson';
    const WASH = 'rgba(10, 12, 8, 0.74)';
    /** Pale disc behind the black icons, which would vanish on the dark map otherwise */
    const BACKING = 'rgba(226, 220, 198, 0.55)';
    const HALO = 'rgba(8, 10, 6, 0.9)';
    const HIGHLIGHT = '#ff9a7a';

    /**
     * Per type: icon (and its image height in px), icon height on screen at overview
     * zoom, the largest resolution its icon and its name show at, label size and colour
     */
    const TIERS = {
        city: { rank: 5, icon: 'images/icons/skaven_green_whiteoutline.png', iconHeight: 225, height: 26, maxRes: Infinity, textMaxRes: Infinity, font: '700', fontSize: 15, color: '#dff5b0' },
        warren: { rank: 3, icon: 'images/icons/skaven_green_blackoutline.png', iconHeight: 225, height: 19, maxRes: Infinity, textMaxRes: 0.016, font: '600', fontSize: 13, color: '#ece6d2' },
        nest: { rank: 2, icon: 'images/icons/skaven_white.png', iconHeight: 222, height: 15, maxRes: 0.02, textMaxRes: 0.008, font: '600', fontSize: 12, color: '#ece6d2' },
        other: { rank: 1, icon: 'images/icons/skaven.png', iconHeight: 222, height: 12, backing: true, maxRes: 0.012, textMaxRes: 0.005, font: 'italic 600', fontSize: 11.5, color: '#d9d2bc' },
        // Major dwarf holds (the hold icons are taller than wide; height is the icon's height)
        holdActive: { rank: 4, icon: 'images/icons/dh_white.png', iconHeight: 874, height: 22, maxRes: Infinity, textMaxRes: 0.03, font: '600', fontSize: 12.5, color: '#e4e8ec' },
        holdFallen: { rank: 4, icon: 'images/icons/dh_white_ruined.png', iconHeight: 874, height: 22, maxRes: Infinity, textMaxRes: 0.03, font: 'italic 600', fontSize: 12, color: '#bdb6a6' },
        holdSkaven: {
            rank: 4, icon: 'images/icons/dh_white_ruined_tilted.png', iconHeight: 889, height: 26, maxRes: Infinity, textMaxRes: 0.03, font: '600', fontSize: 12.5, color: '#dff5b0',
            // The Skaven icon laid over the ruined hold: its size and offset as fractions of the hold icon's height
            overlay: { icon: 'images/icons/skaven_green_blackoutline.png', iconHeight: 225, size: 0.74, dx: -0.22, dy: -0.18 }
        }
    };
    const TIER_BY_TYPE = { City: 'city', Warren: 'warren', Nest: 'nest' };
    const TIER_LABEL = {
        city: 'Skaven City', warren: 'Skaven Warren', nest: 'Skaven Nest', other: 'Skaven Lair',
        holdActive: 'Dwarf Hold', holdFallen: 'Fallen Dwarf Hold', holdSkaven: 'Skaven-held Dwarf Hold'
    };

    /** Icons grow from 1x at this resolution and wider ... */
    const GROW_FROM_RES = 0.02;
    /** ... to this factor at this resolution and closer */
    const GROW_TO_RES = 0.0015;
    const GROW_FACTOR = 1.8;

    let active = false;
    let installed = false;
    let features = [];
    let washLayer = null;
    let markerLayer = null;
    let labelLayer = null;
    let dataPromise = null;

    // ---- data ---------------------------------------------------------------------

    function loadData() {
        if (!dataPromise) {
            const getJson = url => fetch(url).then(response => response.json());
            dataPromise = Promise.all([getJson(DATA_URL), getJson(HOLDS_URL)])
                .then(([skaven, dwarf]) => {
                    const isPoint = f => f.geometry && f.geometry.type === 'Point';
                    const holds = dwarf.features.filter(f => isPoint(f) && isMajorHold(f.properties || {}));
                    const holdIds = new Set(holds.map(f => f.properties.id));
                    // Holds a Skaven place shares its site with: drawn once, as the Skaven place
                    const takenIds = new Set();
                    const skavenPlaces = skaven.features.filter(isPoint).map((f) => {
                        const colocated = (f.properties || {}).colocated_with;
                        const holdId = colocated && holdIds.has(colocated.id) ? colocated.id : null;
                        if (holdId) takenIds.add(holdId);
                        return toFeature(f, !!holdId);
                    });
                    features = skavenPlaces.concat(holds
                        .filter(f => !takenIds.has(f.properties.id))
                        .map(toHoldFeature));
                    return features;
                })
                .catch((error) => {
                    console.error('Rat mode: could not load Skaven places', error);
                    dataPromise = null;
                    return [];
                });
        }
        return dataPromise;
    }

    /** A Karak (great hold) with a wiki page */
    function isMajorHold(p) {
        return typeof p.type === 'string' && p.type.startsWith('Karak') && !!(p.wiki && p.wiki.url);
    }

    function toFeature(f, atHold) {
        const p = f.properties || {};
        const wiki = p.wiki || {};
        const typeTier = TIER_BY_TYPE[p.type] || 'other';
        const tier = atHold ? 'holdSkaven' : typeTier;
        return new ol.Feature({
            geometry: new ol.geom.Point(f.geometry.coordinates),
            // The fields the shared place card reads for 'skavendom' features
            name: p.name,
            featureType: 'skavendom',
            settlementType: p.type || TIER_LABEL[typeTier],
            population: p.population,
            populationEstimated: p.population_estimated === true,
            source: p.source,
            wikiTitle: wiki.title,
            wikiUrl: wiki.url,
            wikiDescription: wiki.description,
            wikiImage: wiki.image,
            // Rat mode's own
            ratTier: tier,
            ratLabel: TIER_LABEL[typeTier],
            ratSize: Number(p.size_category) || 1,
            ratClans: (p.notes || []).filter(Boolean).join('; '),
            ratColocatedWith: p.colocated_with && p.colocated_with.name ? p.colocated_with.name : null
        });
    }

    /**
     * A major dwarf hold, with the fields the shared card reads for 'dwarf' features.
     * Its notes say whether it has fallen ('fallen') and who holds it now (the rest).
     */
    function toHoldFeature(f) {
        const p = f.properties || {};
        const wiki = p.wiki || {};
        const notes = (p.notes || []).filter(Boolean).map(String);
        const fallen = notes.some(n => n.trim().toLowerCase() === 'fallen');
        const occupants = notes.filter(n => n.trim().toLowerCase() !== 'fallen');
        const tier = occupants.some(n => /skaven/i.test(n)) ? 'holdSkaven' : fallen ? 'holdFallen' : 'holdActive';
        return new ol.Feature({
            geometry: new ol.geom.Point(f.geometry.coordinates),
            name: p.name,
            featureType: 'dwarf',
            dwarfType: 'Karak',
            dwarfHoldType: p.type,
            isFallen: fallen,
            source: p.source,
            wikiTitle: wiki.title,
            wikiUrl: wiki.url,
            wikiDescription: wiki.description,
            wikiImage: wiki.image,
            ratTier: tier,
            ratLabel: TIER_LABEL[tier],
            ratSize: Number(p.size_category) || 1,
            ratOccupants: occupants.join('; ')
        });
    }

    // ---- styles -------------------------------------------------------------------

    const iconCache = new Map();

    function iconHeight(feature, res) {
        const tier = TIERS[feature.get('ratTier')];
        let height = tier.height;
        if (feature.get('ratTier') === 'city') height += 2 * Math.max(0, Math.min(2, feature.get('ratSize') - 4));
        const t = Math.max(0, Math.min(1, (Math.log(GROW_FROM_RES) - Math.log(res)) / (Math.log(GROW_FROM_RES) - Math.log(GROW_TO_RES))));
        height *= 1 + t * (GROW_FACTOR - 1);
        if (typeof isLargeIconsEnabled === 'function' && isLargeIconsEnabled()) height *= 1.5;
        if (feature.get('highlighted') === true) height *= 1.35;
        return Math.round(height);
    }

    function markerStyle(feature, res) {
        const tierKey = feature.get('ratTier');
        const tier = TIERS[tierKey];
        const highlighted = feature.get('highlighted') === true;
        if (!highlighted && res > tier.maxRes) return null;
        const height = iconHeight(feature, res);
        const key = `${tierKey}|${height}`;
        let style = iconCache.get(key);
        if (!style) {
            const icon = new ol.style.Style({
                image: new ol.style.Icon({ src: tier.icon, scale: height / tier.iconHeight })
            });
            if (tier.backing) {
                style = [new ol.style.Style({ image: new ol.style.Circle({ radius: height * 0.62, fill: new ol.style.Fill({ color: BACKING }) }) }), icon];
            } else if (tier.overlay) {
                const o = tier.overlay;
                style = [icon, new ol.style.Style({
                    image: new ol.style.Icon({
                        src: o.icon,
                        scale: height * o.size / o.iconHeight,
                        displacement: [Math.round(height * o.dx), Math.round(height * o.dy)]
                    })
                })];
            } else {
                style = icon;
            }
            iconCache.set(key, style);
        }
        return style;
    }

    function labelStyle(feature, res) {
        const tier = TIERS[feature.get('ratTier')];
        const highlighted = feature.get('highlighted') === true;
        if (!highlighted && (res > tier.maxRes || res > tier.textMaxRes)) return null;
        const serif = (window.RefreshLabels && RefreshLabels.SERIF) || 'Georgia, serif';
        const t = Math.max(0, Math.min(1, (Math.log(GROW_FROM_RES) - Math.log(res)) / (Math.log(GROW_FROM_RES) - Math.log(GROW_TO_RES))));
        const fontSize = Math.round(tier.fontSize * (1 + t * 0.35));
        const height = iconHeight(feature, res);
        return new ol.style.Style({
            zIndex: highlighted ? 9999 : tier.rank,
            text: new ol.style.Text({
                text: feature.get('name'),
                font: `${highlighted ? '700' : tier.font} ${fontSize}px ${serif}`,
                offsetY: Math.round(height / 2 + fontSize * 0.75),
                fill: new ol.style.Fill({ color: highlighted ? HIGHLIGHT : tier.color }),
                stroke: new ol.style.Stroke({ color: HALO, width: 3 })
            })
        });
    }

    // ---- layers -------------------------------------------------------------------

    function install() {
        if (installed) return;
        installed = true;
        const map = mapManager.map;

        // The dark wash: one polygon over the whole world, drawn on the map canvas so
        // exports include it. Just above the basemap, below the grid and everything else.
        washLayer = new ol.layer.Vector({
            source: new ol.source.Vector({
                features: [new ol.Feature(ol.geom.Polygon.fromExtent([-1000, -1000, 1000, 1000]))]
            }),
            style: new ol.style.Style({ fill: new ol.style.Fill({ color: WASH }) }),
            visible: false,
            updateWhileAnimating: true,
            updateWhileInteracting: true
        });
        map.getLayers().insertAt(1, washLayer);

        const source = new ol.source.Vector();
        const rank = (f) => TIERS[f.get('ratTier')].rank + (f.get('highlighted') === true ? 10 : 0);
        // Icons are never decluttered; lesser places are drawn first, so cities sit on top
        markerLayer = new ol.layer.Vector({
            title: 'Skaven Places',
            source,
            visible: false,
            renderOrder: (a, b) => rank(a) - rank(b) || a.get('ratSize') - b.get('ratSize'),
            renderBuffer: 100,
            style: (feature, res) => markerStyle(feature, res)
        });
        // Names are decluttered, cities first
        labelLayer = new ol.layer.Vector({
            title: 'Skaven Names',
            source,
            visible: false,
            declutter: true,
            renderBuffer: 200,
            style: (feature, res) => labelStyle(feature, res)
        });
        map.addLayer(markerLayer);
        map.addLayer(labelLayer);

        loadData().then(list => source.addFeatures(list));

        installCardExtras();
        installSearch();
        installCityOverlayGuard();
    }

    /** Skaven place cards: what the place shares its site with, and its clans */
    function installCardExtras() {
        const ui = window.uiControls;
        const show = ui.showSettlementPopup.bind(ui);
        ui.showSettlementPopup = function (feature, coordinate) {
            show(feature, coordinate);
            if (!feature || !feature.get('ratTier')) return;
            const header = ui.popupElement.querySelector('.settlement-popup-header');
            if (!header) return;
            const field = (label, value) => `<div class="settlement-popup-field">
                <span class="settlement-popup-label">${label}:</span>
                <span class="settlement-popup-value">${ui.escapeHtml(value)}</span>
            </div>`;
            let html = '';
            const colocated = feature.get('ratColocatedWith');
            if (colocated && colocated !== feature.get('name')) html += field('Co-located with', colocated);
            if (feature.get('ratClans')) html += field('Clans', feature.get('ratClans'));
            if (feature.get('ratOccupants')) html += field('Held by', feature.get('ratOccupants'));
            if (html) header.insertAdjacentHTML('afterend', html);
        };
    }

    /** While active, the search bar finds only the places rat mode draws */
    function installSearch() {
        const search = window.searchManager;
        if (!search) return;
        const build = search.buildFeatureIndex.bind(search);
        let standardIndex = null;
        const skavenIndex = () => features.map(feature => ({
            feature,
            name: feature.get('name'),
            normalizedName: search.normalizeString(feature.get('name')),
            importance: TIERS[feature.get('ratTier')].rank + feature.get('ratSize') / 10,
            label: feature.get('ratLabel')
                + (feature.get('ratColocatedWith') && feature.get('ratColocatedWith') !== feature.get('name')
                    ? ` (${feature.get('ratColocatedWith')})` : ''),
            coordinate: feature.getGeometry().getCoordinates()
        }));
        search.buildFeatureIndex = function () {
            const result = build();
            if (active) {
                standardIndex = this.allFeatures;
                this.allFeatures = skavenIndex();
            }
            return result;
        };
        AtlasRatMode.applySearch = (on) => {
            if (on) {
                standardIndex = search.allFeatures;
                search.allFeatures = skavenIndex();
            } else if (standardIndex) {
                search.allFeatures = standardIndex;
                standardIndex = null;
                search.buildFeatureIndex();   // pick up anything the filters changed meanwhile
            }
        };
    }

    /** The city sub-maps (Altdorf etc.) stay hidden while active */
    function installCityOverlayGuard() {
        if (typeof cityOverlayManager === 'undefined') return;
        const update = cityOverlayManager.update.bind(cityOverlayManager);
        cityOverlayManager.update = function (map) {
            if (!active) return update(map);
            this.cities.forEach((city) => {
                city.rasterLayer.setVisible(false);
                city.markerLayer.setVisible(false);
            });
            this.anyVisible = false;
            mapManager.setMinResolutionOverride(null);
        };
    }

    // ---- switching ----------------------------------------------------------------

    function setActive(on) {
        on = !!on;
        if (on === active) return;
        install();
        active = on;
        washLayer.setVisible(on);
        markerLayer.setVisible(on);
        labelLayer.setVisible(on);
        if (typeof cityOverlayManager !== 'undefined') cityOverlayManager.update(mapManager.map);
        if (AtlasRatMode.applySearch) {
            if (on) loadData().then(() => { if (active) AtlasRatMode.applySearch(true); });
            else AtlasRatMode.applySearch(false);
        }
    }

    const AtlasRatMode = {
        setActive,
        isActive: () => active,
        loadData,
        applySearch: null,
        TIERS
    };
    window.AtlasRatMode = AtlasRatMode;
})();
