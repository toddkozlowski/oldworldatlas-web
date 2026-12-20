/**
 * Main application initialization for Old World Atlas
 */

async function initializeApp() {
    try {
        // Load styles configuration first
        await loadStylesConfig();
        console.log('Styles configuration loaded');

        // Populate the topographic key panel's icon legend column
        buildMapKeyLegend();

        // Initialize map
        mapManager.initialize();
        mapManager.setupEventListeners();

        // Load settlements data from multiple sources
        const features = await settlementData.loadSettlements([
            'data/settlements_albion.geojson',
            'data/settlements_araby.geojson',
            'data/settlements_border_princes.geojson',
            'data/settlements_bretonnia.geojson',
            'data/settlements_dawi_zharr.geojson',
            'data/settlements_empire.geojson',
            'data/settlements_estalia.geojson',
            'data/settlements_kislev.geojson',
            'data/settlements_norsca.geojson',
            'data/settlements_tilea.geojson',
            'data/settlements_westerland.geojson',
        ]);
        console.log(`Loaded ${features.length} settlements`);

        // Add settlements to map
        const olFeatures = settlementData.getOLFeatures();
        mapManager.addSettlementFeatures(olFeatures);

        // Load dwarf settlements
        const dwarfFeatures = await dwarfSettlementData.loadDwarfSettlements('data/settlements_karaz_ankor.geojson');
        console.log(`Loaded ${dwarfFeatures.length} dwarf settlements`);

        // Add dwarf settlements to map
        const olDwarfFeatures = dwarfSettlementData.getOLFeatures();
        mapManager.addDwarfSettlementFeatures(olDwarfFeatures);

        // Load wood elf settlements
        const woodElfFeatures = await woodElfSettlementData.loadWoodElfSettlements('data/settlements_wood_elves.geojson');
        console.log(`Loaded ${woodElfFeatures.length} wood elf settlements`);

        // Add wood elf settlements to map
        const olWoodElfFeatures = woodElfSettlementData.getOLFeatures();
        mapManager.addWoodElfSettlementFeatures(olWoodElfFeatures);

        // Load Nehekhara settlements (shown by type with icons, like dwarf holds)
        const nehekharaFeatures = await nehekharaSettlementData.loadNehekharaSettlements('data/settlements_nehekhara.geojson');
        console.log(`Loaded ${nehekharaFeatures.length} Nehekhara settlements`);
        mapManager.addNehekharaSettlementFeatures(nehekharaSettlementData.getOLFeatures());

        // Load POI data
        const poiFeatures = await poiData.loadPOIs('data/points_of_interest.geojson');
        console.log(`Loaded ${poiFeatures.length} points of interest`);

        // Add POIs to map
        const olPOIFeatures = poiData.getOLFeatures();
        mapManager.addPOIFeatures(olPOIFeatures);

        // Load region labels
        const provinceFeatures = await provinceData.loadProvinces('data/region_labels.geojson');
        console.log(`Loaded ${provinceFeatures.length} region labels`);

        // Add region labels to map
        const olProvinceFeatures = provinceData.getOLFeatures();
        mapManager.addProvinceFeatures(olProvinceFeatures);

        // Load tribe labels into their own layers (greenskin, northmen, araby)
        const tribeFeatures = await tribeData.loadTribes('data/tribes.geojson');
        mapManager.setTribeFeatures(tribeData);
        console.log(`Loaded ${tribeFeatures.length} tribe labels`);

        // Load water labels
        const waterFeatures = await waterData.loadWaterLabels('data/geographic_features.geojson');
        console.log(`Loaded ${waterFeatures.length} water labels`);

        // Add water labels to map
        const olWaterFeatures = waterData.getOLFeatures();
        mapManager.addWaterFeatures(olWaterFeatures);

        // Load rivers (labels along their course; lines invisible but clickable)
        const riverFeatures = await riverData.loadRivers('data/rivers.geojson');
        mapManager.addRiverFeatures(riverFeatures);
        console.log(`Loaded ${riverFeatures.length} rivers`);

        // Load skavendom settlement data (layer stays invisible until rat mode enabled)
        const skavendomResponse = await fetch('data/settlements_skavendom.geojson');
        const skavendomGeoJSON = await skavendomResponse.json();
        const skavendomFeatures = skavendomGeoJSON.features.map(f => {
            const wiki = f.properties.wiki || {};
            return new ol.Feature({
                geometry: new ol.geom.Point(f.geometry.coordinates),
                name: f.properties.name,
                featureType: 'skavendom',
                settlementType: f.properties.type,
                population: f.properties.population,
                populationEstimated: f.properties.population_estimated === true,
                source: f.properties.source,
                wikiTitle: wiki.title,
                wikiUrl: wiki.url,
                wikiDescription: wiki.description,
                wikiImage: wiki.image
            });
        });
        mapManager.getSkavendomSource().addFeatures(skavendomFeatures);
        console.log(`Loaded ${skavendomFeatures.length} skavendom settlements`);

        // Load city-scale map overlays (basemap image + location markers),
        // shown once zoomed in close enough to a city that has one.
        await cityOverlayManager.load(mapManager.getMap());
        mapManager.getMap().on('moveend', () => cityOverlayManager.update(mapManager.getMap()));
        cityOverlayManager.update(mapManager.getMap());
        console.log(`Loaded ${CITY_OVERLAYS_CONFIG.length} city overlay(s)`);

        // Initialize UI controls
        uiControls.initialize(mapManager.getMap());

        // Initialize the Visual Options panel (simple/large icons, label font, text outline)
        initVisualOptions();

        // Initialize measurement tool
        measurementTool.initialize(mapManager.getMap());

        // Initialize scale control
        const scaleControl = new ScaleControl();
        scaleControl.initialize(mapManager.getMap());

        // Initialize grid overlay
        gridOverlay.initialize(
            mapManager.getMap(),
            mapManager.getGridLayer(),
            mapManager.getGridSource()
        );

        // Load saved grid settings
        const savedGridType = localStorage.getItem('grid_type') || 'off';
        const savedGridSize = parseInt(localStorage.getItem('grid_size')) || 100;
        const savedLineWidth = parseFloat(localStorage.getItem('grid_line_width')) || 1;
        const savedLineStyle = localStorage.getItem('grid_line_style') || 'dashed';
        const currentUnits = window.getCurrentUnits ? window.getCurrentUnits() : 'miles';
        gridOverlay.updateLineStyle(savedLineWidth, savedLineStyle);
        gridOverlay.updateGrid(savedGridType, savedGridSize, currentUnits);

        // Initialize search functionality
        searchManager.initialize();

        // Initialize changelog dropdown
        changelogDropdown.initialize();

        console.log('Old World Atlas initialized successfully');
    } catch (error) {
        console.error('Failed to initialize app:', error);
    }
}

// Initialize when DOM is ready
if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initializeApp);
} else {
    initializeApp();
}
