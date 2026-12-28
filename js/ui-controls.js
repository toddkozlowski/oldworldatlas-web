/**
 * UI controls management for Old World Atlas
 */

class UIControls {
    constructor() {
        this.popupElement = null;
        this.popupOverlay = null;
        this.settlementCheckbox = null;
        this.poiCheckbox = null;
        this.settlementSubCheckboxes = [];
        this.poiSubCheckboxes = [];
        this.regionCheckbox = null;
        this.waterCheckbox = null;
        this.publishedCanonOnlyCheckbox = null;
        this.selectedFeature = null;  // Track currently selected/highlighted feature

        this.settlementSizeConfig = [
            { id: 'settlement-size-villages', value: 1, label: 'Villages' },
            { id: 'settlement-size-small-towns', value: 2, label: 'Small Towns' },
            { id: 'settlement-size-towns', value: 3, label: 'Towns' },
            { id: 'settlement-size-large-towns', value: 4, label: 'Large Towns' },
            { id: 'settlement-size-cities', value: 5, label: 'Cities' },
            { id: 'settlement-size-metropolises', value: 6, label: 'Metropolises' }
        ];

        this.settlementRegionConfig = [
            { id: 'settlement-region-empire', value: 'empire', label: 'The Empire', kind: 'human' },
            { id: 'settlement-region-bretonnia', value: 'bretonnia', label: 'Bretonnia', kind: 'human' },
            { id: 'settlement-region-kislev', value: 'kislev', label: 'Kislev', kind: 'human' },
            { id: 'settlement-region-norsca', value: 'norsca', label: 'Norsca', kind: 'human' },
            { id: 'settlement-region-tilea', value: 'tilea', label: 'Tilea', kind: 'human' },
            { id: 'settlement-region-estalia', value: 'estalia', label: 'Estalia', kind: 'human' },
            { id: 'settlement-region-border-princes', value: 'border-princes', label: 'Border Princes', kind: 'human' },
            { id: 'settlement-region-albion', value: 'albion', label: 'Albion', kind: 'human' },
            { id: 'settlement-region-araby', value: 'araby', label: 'Araby', kind: 'human' },
            { id: 'settlement-region-dawi-zharr', value: 'dawi-zharr', label: 'Dawi-Zharr', kind: 'human' },
            { id: 'settlement-region-karaz-ankor', value: 'karaz-ankor', label: 'The Karaz-Ankor', kind: 'dwarf' },
            { id: 'settlement-region-wood-elf-realms', value: 'wood-elf-realms', label: 'Wood Elf Realms', kind: 'woodelf' },
            { id: 'settlement-region-nehekhara', value: 'nehekhara', label: 'Nehekhara', kind: 'nehekhara' }
        ];
    }

    /**
     * Initialize UI controls
     * @param {ol.Map} map - OpenLayers map instance
     */
    initialize(map) {
        this.initializeExpandableFilters();
        this.initializeSettlementSubFilters();
        this.initializePOISubFilters();
        this.initializeSettlementToggle();
        this.initializePOIToggle();
        this.initializeRegionToggle();
        this.initializeGreenskinTribeToggle();
        this.initializeNorthmenTribeToggle();
        this.initializeArabyTribeToggle();
        this.initializeWaterToggle();
        this.initializeRiverToggle();
        this.initializeLocationFilterToggle('published-canon-only-checkbox', 'mobile-published-canon-only-checkbox', 'canonOnly');
        this.initializeLocationFilterToggle('wiki-links-only-checkbox', 'mobile-wiki-links-only-checkbox', 'wikiLinksOnly');
        this.updateFilterCounts();
        this.initializeGridControls();
        this.initializePopup(map);
        this.initializeMeasurementButton();
    }

    /**
     * Initialize settlement toggle checkbox
     * @private
     */
    initializeSettlementToggle() {
        this.settlementCheckbox = document.getElementById('settlement-checkbox');
        if (this.settlementCheckbox) {
            this.settlementCheckbox.addEventListener('change', () => {
                const parentEnabled = this.settlementCheckbox.checked;
                this.settlementSubCheckboxes.forEach(checkbox => {
                    checkbox.checked = parentEnabled;
                });
                this.applySettlementFilters();
            });
            this.applySettlementFilters();
        }
    }

    /**
     * Initialize POI toggle checkbox
     * @private
     */
    initializePOIToggle() {
        this.poiCheckbox = document.getElementById('poi-checkbox');
        if (this.poiCheckbox) {
            this.poiCheckbox.addEventListener('change', () => {
                const parentEnabled = this.poiCheckbox.checked;
                this.poiSubCheckboxes.forEach(checkbox => {
                    checkbox.checked = parentEnabled;
                });
                this.applyPOIFilters();
            });
            this.applyPOIFilters();
        }
    }

    /**
     * Initialize expandable filter sections.
     * @private
     */
    initializeExpandableFilters() {
        const toggles = [
            { buttonId: 'settlement-expand-toggle', panelId: 'settlement-subfilters-panel' },
            { buttonId: 'poi-expand-toggle', panelId: 'poi-subfilters-panel' }
        ];

        toggles.forEach(({ buttonId, panelId }) => {
            const button = document.getElementById(buttonId);
            const panel = document.getElementById(panelId);

            if (!button || !panel) {
                return;
            }

            button.addEventListener('click', () => {
                const expanded = button.getAttribute('aria-expanded') === 'true';
                button.setAttribute('aria-expanded', String(!expanded));
                panel.classList.toggle('expanded', !expanded);
            });
        });
    }

    /**
     * Initialize settlement sub-filter checkboxes.
     * @private
     */
    initializeSettlementSubFilters() {
        const allIds = [
            ...this.settlementSizeConfig.map(item => item.id),
            ...this.settlementRegionConfig.map(item => item.id)
        ];

        this.settlementSubCheckboxes = allIds
            .map(id => document.getElementById(id))
            .filter(Boolean);

        this.settlementSubCheckboxes.forEach(checkbox => {
            checkbox.addEventListener('change', () => this.applySettlementFilters());
        });
    }

    /**
     * Initialize POI sub-filters from loaded POI type categories.
     * @private
     */
    initializePOISubFilters() {
        const container = document.getElementById('poi-subfilters-container');
        if (!container || typeof poiData === 'undefined') {
            return;
        }

        const types = poiData.getAvailableTypes();
        container.innerHTML = '';
        this.poiSubCheckboxes = [];

        types.forEach(type => {
            const slug = type.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '');
            const inputId = `poi-type-${slug}`;

            const row = document.createElement('div');
            row.className = 'toggle-item sub-toggle-item';

            const input = document.createElement('input');
            input.type = 'checkbox';
            input.id = inputId;
            input.checked = true;
            input.dataset.poiType = type;

            const label = document.createElement('label');
            label.htmlFor = inputId;
            label.textContent = type;

            row.appendChild(input);
            row.appendChild(label);
            container.appendChild(row);

            input.addEventListener('change', () => this.applyPOIFilters());
            this.poiSubCheckboxes.push(input);
        });
    }

    /**
     * Apply settlement filters with AND logic across selected size and region categories.
     * @private
     */
    applySettlementFilters() {
        if (!this.settlementCheckbox) {
            return;
        }

        const parentEnabled = this.settlementCheckbox.checked;
        this.setSettlementSubfilterEnabled(parentEnabled);

        const selectedSizes = this.settlementSizeConfig
            .map(item => ({ ...item, checkbox: document.getElementById(item.id) }))
            .filter(item => item.checkbox && item.checkbox.checked)
            .map(item => item.value);

        const selectedHumanRegions = this.settlementRegionConfig
            .map(item => ({ ...item, checkbox: document.getElementById(item.id) }))
            .filter(item => item.kind === 'human' && item.checkbox && item.checkbox.checked)
            .map(item => item.value);

        const karazEnabled = !!document.getElementById('settlement-region-karaz-ankor')?.checked;
        const woodElfEnabled = !!document.getElementById('settlement-region-wood-elf-realms')?.checked;
        const nehekharaEnabled = !!document.getElementById('settlement-region-nehekhara')?.checked;

        settlementData.setEnabledSizeCategories(parentEnabled ? selectedSizes : []);
        settlementData.setEnabledRegions(parentEnabled ? selectedHumanRegions : []);

        const humanFeatures = parentEnabled ? settlementData.getOLFeatures() : [];
        const humanSource = mapManager.getSettlementSource();
        const humanMarkerLayer = mapManager.getSettlementMarkersOnlyLayer();

        if (humanSource) {
            humanSource.clear();
            humanSource.addFeatures(humanFeatures);
        }
        if (humanMarkerLayer) {
            const source = humanMarkerLayer.getSource();
            source.clear();
            source.addFeatures(humanFeatures);
        }

        const dwarfFeatures = parentEnabled && karazEnabled ? dwarfSettlementData.getOLFeatures() : [];
        const dwarfSource = mapManager.getDwarfSettlementSource();
        const dwarfMarkerLayer = mapManager.getDwarfSettlementMarkersOnlyLayer();
        if (dwarfSource) {
            dwarfSource.clear();
            dwarfSource.addFeatures(dwarfFeatures);
        }
        if (dwarfMarkerLayer) {
            const source = dwarfMarkerLayer.getSource();
            source.clear();
            source.addFeatures(dwarfFeatures);
        }

        const woodElfFeatures = parentEnabled && woodElfEnabled ? woodElfSettlementData.getOLFeatures() : [];
        const woodElfSource = mapManager.getWoodElfSettlementSource();
        const woodElfMarkerLayer = mapManager.getWoodElfSettlementMarkersOnlyLayer();
        if (woodElfSource) {
            woodElfSource.clear();
            woodElfSource.addFeatures(woodElfFeatures);
        }
        if (woodElfMarkerLayer) {
            const source = woodElfMarkerLayer.getSource();
            source.clear();
            source.addFeatures(woodElfFeatures);
        }

        // Nehekhara has no size categories, so (like dwarf holds) only its region toggle applies
        const nehekharaFeatures = parentEnabled && nehekharaEnabled ? nehekharaSettlementData.getOLFeatures() : [];
        const nehekharaSource = mapManager.getNehekharaSettlementSource();
        const nehekharaMarkerLayer = mapManager.getNehekharaSettlementMarkersOnlyLayer();
        if (nehekharaSource) {
            nehekharaSource.clear();
            nehekharaSource.addFeatures(nehekharaFeatures);
        }
        if (nehekharaMarkerLayer) {
            const source = nehekharaMarkerLayer.getSource();
            source.clear();
            source.addFeatures(nehekharaFeatures);
            nehekharaMarkerLayer.setVisible(parentEnabled);
        }

        const humanLayer = mapManager.getSettlementLayer();
        const dwarfLayer = mapManager.getDwarfSettlementLayer();
        const woodElfLayer = mapManager.getWoodElfSettlementLayer();
        if (humanLayer) humanLayer.setVisible(true);
        if (humanMarkerLayer) humanMarkerLayer.setVisible(parentEnabled);
        if (dwarfLayer) dwarfLayer.setVisible(false);
        if (dwarfMarkerLayer) dwarfMarkerLayer.setVisible(parentEnabled);
        if (woodElfLayer) woodElfLayer.setVisible(false);
        if (woodElfMarkerLayer) woodElfMarkerLayer.setVisible(parentEnabled);

        mapManager.refreshCombinedSettlementLabels();
        if (window.searchManager && typeof window.searchManager.buildFeatureIndex === 'function') {
            window.searchManager.buildFeatureIndex();
        }
    }

    /**
     * Apply POI type filters.
     * @private
     */
    applyPOIFilters() {
        if (!this.poiCheckbox) {
            return;
        }

        const parentEnabled = this.poiCheckbox.checked;
        this.setPOISubfilterEnabled(parentEnabled);

        const selectedTypes = parentEnabled
            ? this.poiSubCheckboxes.filter(input => input.checked).map(input => input.dataset.poiType)
            : [];

        poiData.setEnabledTypes(selectedTypes);

        const poiFeatures = parentEnabled ? poiData.getOLFeatures() : [];
        const poiSource = mapManager.getPOISource();
        if (poiSource) {
            poiSource.clear();
            poiSource.addFeatures(poiFeatures);
        }

        const poiMarkersLayer = mapManager.getPOIMarkersOnlyLayer();
        if (poiMarkersLayer) {
            const markersSource = poiMarkersLayer.getSource();
            markersSource.clear();
            markersSource.addFeatures(poiFeatures);
            poiMarkersLayer.setVisible(parentEnabled);
        }

        const poiLayer = mapManager.getPOILayer();
        if (poiLayer) {
            poiLayer.setVisible(parentEnabled);
        }

        const combinedLabelLayer = mapManager.getSettlementLayer();
        if (combinedLabelLayer) {
            combinedLabelLayer.setVisible(true);
        }

        mapManager.refreshCombinedSettlementLabels();
        if (window.searchManager && typeof window.searchManager.buildFeatureIndex === 'function') {
            window.searchManager.buildFeatureIndex();
        }
    }

    /**
     * Enable/disable settlement subfilters based on parent toggle.
     * @private
     * @param {boolean} enabled
     */
    setSettlementSubfilterEnabled(enabled) {
        this.settlementSubCheckboxes.forEach(checkbox => {
            checkbox.disabled = !enabled;
        });
    }

    /**
     * Enable/disable POI subfilters based on parent toggle.
     * @private
     * @param {boolean} enabled
     */
    setPOISubfilterEnabled(enabled) {
        this.poiSubCheckboxes.forEach(checkbox => {
            checkbox.disabled = !enabled;
        });
    }

    /**
     * Initialize region toggle checkbox
     * @private
     */
    initializeRegionToggle() {
        this.regionCheckbox = document.getElementById('region-checkbox');
        if (this.regionCheckbox) {
            this.regionCheckbox.addEventListener('change', (e) => {
                const layer = mapManager.getProvinceLayer();
                if (layer) {
                    layer.setVisible(e.target.checked);
                }
            });
        }
    }

    initializeGreenskinTribeToggle() {
        const cb = document.getElementById('greenskin-tribes-checkbox');
        if (cb) {
            cb.addEventListener('change', (e) => {
                const layer = mapManager.getGreenskinTribeLayer();
                if (layer) layer.setVisible(e.target.checked);
            });
        }
    }

    initializeNorthmenTribeToggle() {
        const cb = document.getElementById('northmen-tribes-checkbox');
        if (cb) {
            cb.addEventListener('change', (e) => {
                const layer = mapManager.getNorthmenTribeLayer();
                if (layer) layer.setVisible(e.target.checked);
            });
        }
    }

    initializeArabyTribeToggle() {
        const cb = document.getElementById('araby-tribes-checkbox');
        if (cb) {
            cb.addEventListener('change', (e) => {
                const layer = mapManager.getArabyTribeLayer();
                if (layer) layer.setVisible(e.target.checked);
            });
        }
    }

    /**
     * Initialize rivers toggle checkbox
     * @private
     */
    initializeRiverToggle() {
        const cb = document.getElementById('rivers-checkbox');
        if (cb) {
            cb.addEventListener('change', (e) => {
                const layer = mapManager.getRiverLayer();
                if (layer) layer.setVisible(e.target.checked);
            });
        }
    }

    /**
     * Initialize water toggle checkbox
     * @private
     */
    initializeWaterToggle() {
        this.waterCheckbox = document.getElementById('water-checkbox');
        if (this.waterCheckbox) {
            this.waterCheckbox.addEventListener('change', (e) => {
                const layer = mapManager.getWaterLayer();
                if (layer) {
                    layer.setVisible(e.target.checked);
                }
            });
        }
    }

    /**
     * Initialize measurement button
     * @private
     */
    initializeMeasurementButton() {
        const button = document.getElementById('measure-button');
        const mobileButton = document.getElementById('mobile-measure-button');
        const clearButton = document.getElementById('clear-measure-button');
        const mobileClearButton = document.getElementById('mobile-clear-measure-button');
        
        if (button) {
            button.addEventListener('click', () => {
                if (typeof measurementTool !== 'undefined') {
                    measurementTool.toggle();
                }
            });
        }
        
        if (mobileButton) {
            mobileButton.addEventListener('click', () => {
                if (typeof measurementTool !== 'undefined') {
                    measurementTool.toggle();
                }
            });
        }
        
        if (clearButton) {
            clearButton.addEventListener('click', () => {
                if (typeof measurementTool !== 'undefined') {
                    measurementTool.clearMeasurements();
                }
            });
        }
        
        if (mobileClearButton) {
            mobileClearButton.addEventListener('click', () => {
                if (typeof measurementTool !== 'undefined') {
                    measurementTool.clearMeasurements();
                }
            });
        }
    }

    /**
     * Initialize a desktop/mobile checkbox pair for one of the shared LOCATION_FILTERS
     * (Published Canon Only, Wiki Links Only), which narrow settlements, POIs and tribes
     * @private
     * @param {string} desktopId - Side panel checkbox id
     * @param {string} mobileId - Mobile menu checkbox id
     * @param {string} filterKey - LOCATION_FILTERS key
     */
    initializeLocationFilterToggle(desktopId, mobileId, filterKey) {
        const desktopCheckbox = document.getElementById(desktopId);
        const mobileCheckbox = document.getElementById(mobileId);

        const handleToggle = (e) => {
            const enabled = e.target.checked;
            LOCATION_FILTERS[filterKey] = enabled;
            [settlementData, dwarfSettlementData, woodElfSettlementData, nehekharaSettlementData, poiData, tribeData]
                .forEach(manager => manager.applyLocationFilters());

            // Keep both checkboxes in sync
            if (desktopCheckbox) desktopCheckbox.checked = enabled;
            if (mobileCheckbox) mobileCheckbox.checked = enabled;

            mapManager.setTribeFeatures(tribeData);
            this.applyPOIFilters();
            this.applySettlementFilters();  // Also rebuilds the search index
            this.updateFilterCounts();
        };

        if (desktopCheckbox) {
            desktopCheckbox.addEventListener('change', handleToggle);
        }
        if (mobileCheckbox) {
            mobileCheckbox.addEventListener('change', handleToggle);
        }
    }

    /**
     * Show beside each filter how many locations it covers: those on the map that pass
     * the Published Canon Only / Wiki Links Only toggles. Independent of which category
     * boxes are ticked, so an unticked category still shows its size.
     */
    updateFilterCounts() {
        const passing = (features) => features.filter(f => isFeatureOnMap(f) && passesLocationFilters(f.properties));
        const countBy = (features, keyFn) => {
            const counts = new Map();
            features.forEach(f => {
                const key = keyFn(f);
                counts.set(key, (counts.get(key) || 0) + 1);
            });
            return counts;
        };

        const human = passing(settlementData.rawFeatures).filter(f => f.properties.region_group);
        const dwarf = passing(dwarfSettlementData.rawFeatures).length;
        const woodElf = passing(woodElfSettlementData.rawFeatures).length;
        const nehekhara = passing(nehekharaSettlementData.rawFeatures).length;
        const pois = passing(poiData.rawFeatures);
        const bySize = countBy(human, f => Number(f.properties.size_category));
        const byRegion = countBy(human, f => f.properties.region_group);
        const byPoiType = countBy(pois, f => f.properties.type || 'Unknown');
        const tribesByGroup = countBy(passing(tribeData.rawFeatures), f => f.properties.group);
        const regionLabels = provinceData.getProvinces().length;
        // Large geographic features are labelled more than once; count each name/type once
        const geoLabels = new Set(waterData.getWaterLabels().map(w => `${w.name}|${w.waterbodyType}`)).size;
        const settlementTotal = human.length + dwarf + woodElf + nehekhara;
        const rivers = riverData.getOLFeatures().length;

        const counts = {
            'settlement-checkbox': settlementTotal,
            'mobile-settlement-checkbox': settlementTotal,
            'settlement-region-karaz-ankor': dwarf,
            'settlement-region-wood-elf-realms': woodElf,
            'settlement-region-nehekhara': nehekhara,
            'poi-checkbox': pois.length,
            'mobile-poi-checkbox': pois.length,
            'region-checkbox': regionLabels,
            'mobile-region-checkbox': regionLabels,
            'greenskin-tribes-checkbox': tribesByGroup.get('Greenskins') || 0,
            'northmen-tribes-checkbox': tribesByGroup.get('Northmen') || 0,
            'araby-tribes-checkbox': tribesByGroup.get('Araby') || 0,
            'water-checkbox': geoLabels,
            'mobile-water-checkbox': geoLabels,
            'rivers-checkbox': rivers,
            'mobile-rivers-checkbox': rivers
        };
        this.settlementSizeConfig.forEach(item => {
            counts[item.id] = bySize.get(item.value) || 0;
        });
        this.settlementRegionConfig.filter(item => item.kind === 'human').forEach(item => {
            counts[item.id] = byRegion.get(item.value) || 0;
        });
        this.poiSubCheckboxes.forEach(input => {
            counts[input.id] = byPoiType.get(input.dataset.poiType) || 0;
        });

        Object.entries(counts).forEach(([checkboxId, count]) => this.setFilterCount(checkboxId, count));
    }

    /**
     * Set (creating if needed) the faded, right-aligned count in a filter checkbox's row
     * @private
     * @param {string} checkboxId
     * @param {number} count
     */
    setFilterCount(checkboxId, count) {
        const row = document.getElementById(checkboxId)?.closest('.toggle-item');
        if (!row) {
            return;
        }
        let countEl = row.querySelector('.filter-count');
        if (!countEl) {
            countEl = document.createElement('span');
            countEl.className = 'filter-count';
            row.appendChild(countEl);
        }
        countEl.textContent = count.toLocaleString();
    }

    /**
     * Initialize grid overlay controls
     * @private
     */
    initializeGridControls() {
        // Get all grid control elements
        const gridOffBtn = document.getElementById('grid-off');
        const gridSquareBtn = document.getElementById('grid-square');
        const gridHexBtn = document.getElementById('grid-hex');
        const gridSizeInput = document.getElementById('grid-size');
        const gridUnitLabel = document.getElementById('grid-unit-label');
        const gridLineWidthInput = document.getElementById('grid-line-width');
        const gridStyleDashedBtn = document.getElementById('grid-style-dashed');
        const gridStyleSolidBtn = document.getElementById('grid-style-solid');
        const gridPerfWarning = document.getElementById('grid-perf-warning');

        const mobileGridOffBtn = document.getElementById('mobile-grid-off');
        const mobileGridSquareBtn = document.getElementById('mobile-grid-square');
        const mobileGridHexBtn = document.getElementById('mobile-grid-hex');
        const mobileGridSizeInput = document.getElementById('mobile-grid-size');
        const mobileGridUnitLabel = document.getElementById('mobile-grid-unit-label');
        const mobileGridLineWidthInput = document.getElementById('mobile-grid-line-width');
        const mobileGridStyleDashedBtn = document.getElementById('mobile-grid-style-dashed');
        const mobileGridStyleSolidBtn = document.getElementById('mobile-grid-style-solid');
        const mobileGridPerfWarning = document.getElementById('mobile-grid-perf-warning');

        // Load saved preferences
        let currentGridType = localStorage.getItem('grid_type') || 'off';
        let currentGridSize = parseInt(localStorage.getItem('grid_size')) || 100;
        let currentLineWidth = parseFloat(localStorage.getItem('grid_line_width')) || 1;
        let currentLineStyle = localStorage.getItem('grid_line_style') || 'dashed';

        currentGridSize = GridOverlay.clampGridSize(currentGridSize);
        if (currentLineWidth < 0.5) currentLineWidth = 0.5;
        if (currentLineWidth > 5) currentLineWidth = 5;

        const getCurrentUnit = () => {
            return window.getCurrentUnits ? window.getCurrentUnits() : 'miles';
        };

        const updateUnitLabels = () => {
            const units = getCurrentUnit();
            const label = units === 'kilometers' ? 'km' : 'mi';
            if (gridUnitLabel) gridUnitLabel.textContent = label;
            if (mobileGridUnitLabel) mobileGridUnitLabel.textContent = label;
        };

        const updateGridUI = () => {
            // Type buttons
            if (gridOffBtn) gridOffBtn.classList.toggle('active', currentGridType === 'off');
            if (gridSquareBtn) gridSquareBtn.classList.toggle('active', currentGridType === 'square');
            if (gridHexBtn) gridHexBtn.classList.toggle('active', currentGridType === 'hex');
            if (gridSizeInput) gridSizeInput.value = currentGridSize;

            if (mobileGridOffBtn) mobileGridOffBtn.classList.toggle('active', currentGridType === 'off');
            if (mobileGridSquareBtn) mobileGridSquareBtn.classList.toggle('active', currentGridType === 'square');
            if (mobileGridHexBtn) mobileGridHexBtn.classList.toggle('active', currentGridType === 'hex');
            if (mobileGridSizeInput) mobileGridSizeInput.value = currentGridSize;

            // Line width
            if (gridLineWidthInput) gridLineWidthInput.value = currentLineWidth;
            if (mobileGridLineWidthInput) mobileGridLineWidthInput.value = currentLineWidth;

            // Line style buttons
            if (gridStyleDashedBtn) gridStyleDashedBtn.classList.toggle('active', currentLineStyle === 'dashed');
            if (gridStyleSolidBtn) gridStyleSolidBtn.classList.toggle('active', currentLineStyle === 'solid');
            if (mobileGridStyleDashedBtn) mobileGridStyleDashedBtn.classList.toggle('active', currentLineStyle === 'dashed');
            if (mobileGridStyleSolidBtn) mobileGridStyleSolidBtn.classList.toggle('active', currentLineStyle === 'solid');

            // Hint shown while the grid is hidden for being too dense at this zoom
            const showWarning = currentGridType !== 'off' && gridOverlay.tooDense;
            if (gridPerfWarning) gridPerfWarning.style.display = showWarning ? 'block' : 'none';
            if (mobileGridPerfWarning) mobileGridPerfWarning.style.display = showWarning ? 'block' : 'none';

            updateUnitLabels();
        };

        const updateGrid = () => {
            localStorage.setItem('grid_type', currentGridType);
            localStorage.setItem('grid_size', currentGridSize.toString());
            localStorage.setItem('grid_line_width', currentLineWidth.toString());
            localStorage.setItem('grid_line_style', currentLineStyle);
            updateGridUI();

            if (typeof gridOverlay !== 'undefined') {
                const units = getCurrentUnit();
                gridOverlay.updateGrid(currentGridType, currentGridSize, units);
                gridOverlay.updateLineStyle(currentLineWidth, currentLineStyle);
            }
        };

        const setGridType = (type) => {
            currentGridType = type;
            updateGrid();
        };

        const setGridSize = (size) => {
            currentGridSize = GridOverlay.clampGridSize(size);
            updateGrid();
        };

        const setLineWidth = (width) => {
            if (width < 0.5) width = 0.5;
            if (width > 5) width = 5;
            currentLineWidth = width;
            updateGrid();
        };

        const setLineStyle = (style) => {
            currentLineStyle = style;
            updateGrid();
        };

        // Desktop event listeners
        if (gridOffBtn) gridOffBtn.addEventListener('click', () => setGridType('off'));
        if (gridSquareBtn) gridSquareBtn.addEventListener('click', () => setGridType('square'));
        if (gridHexBtn) gridHexBtn.addEventListener('click', () => setGridType('hex'));

        const bindSizeInput = (input) => {
            if (!input) return;
            input.addEventListener('change', (e) => {
                const value = parseInt(e.target.value);
                if (!isNaN(value)) setGridSize(value);
            });
            input.addEventListener('input', (e) => {
                const value = parseInt(e.target.value);
                if (!isNaN(value) && value >= GridOverlay.MIN_GRID_SIZE && value <= GridOverlay.MAX_GRID_SIZE) setGridSize(value);
            });
        };
        bindSizeInput(gridSizeInput);
        bindSizeInput(mobileGridSizeInput);

        const bindWidthInput = (input) => {
            if (!input) return;
            input.addEventListener('change', (e) => {
                const value = parseFloat(e.target.value);
                if (!isNaN(value)) setLineWidth(value);
            });
            input.addEventListener('input', (e) => {
                const value = parseFloat(e.target.value);
                if (!isNaN(value) && value >= 0.5 && value <= 5) setLineWidth(value);
            });
        };
        bindWidthInput(gridLineWidthInput);
        bindWidthInput(mobileGridLineWidthInput);

        if (gridStyleDashedBtn) gridStyleDashedBtn.addEventListener('click', () => setLineStyle('dashed'));
        if (gridStyleSolidBtn) gridStyleSolidBtn.addEventListener('click', () => setLineStyle('solid'));

        // Mobile event listeners
        if (mobileGridOffBtn) mobileGridOffBtn.addEventListener('click', () => setGridType('off'));
        if (mobileGridSquareBtn) mobileGridSquareBtn.addEventListener('click', () => setGridType('square'));
        if (mobileGridHexBtn) mobileGridHexBtn.addEventListener('click', () => setGridType('hex'));
        if (mobileGridStyleDashedBtn) mobileGridStyleDashedBtn.addEventListener('click', () => setLineStyle('dashed'));
        if (mobileGridStyleSolidBtn) mobileGridStyleSolidBtn.addEventListener('click', () => setLineStyle('solid'));

        // Listen for unit changes and update grid
        window.addEventListener('unitsChanged', () => {
            updateUnitLabels();
            updateGrid();
        });

        // The grid hides itself when zoomed out too far for its size
        window.addEventListener('gridDensityChanged', updateGridUI);

        // Initialize UI
        updateGridUI();

        window.getCurrentGridType = () => currentGridType;
        window.getCurrentGridSize = () => currentGridSize;
    }

    /**
     * Initialize popup overlay
     * @private
     * @param {ol.Map} map - OpenLayers map instance
     */
    initializePopup(map) {
        this.popupElement = document.createElement('div');
        this.popupElement.id = 'popup';
        this.popupElement.className = 'ol-popup';
        this.popupElement.style.cssText = 'position: absolute; background-color: white; border: 1px solid #ccc; border-radius: 4px; box-shadow: 0 0 10px rgba(0,0,0,0.2); display: none; z-index: 100;';
        document.body.appendChild(this.popupElement);

        this.popupOverlay = new ol.Overlay({
            element: this.popupElement,
            autoPan: true,
            autoPanAnimation: {
                duration: 250
            }
        });
        map.addOverlay(this.popupOverlay);

        // Handle clicks on features
        map.on('click', (evt) => this.handleMapClick(evt));
    }

    /**
     * Handle map click events
     * @private
     * @param {ol.MapBrowserEvent} evt
     */
    handleMapClick(evt) {
        // Don't show popups if measurement tool is active
        if (typeof measurementTool !== 'undefined' && measurementTool.isToolActive()) {
            return;
        }
        
        let feature = null;
        mapManager.getMap().forEachFeatureAtPixel(evt.pixel, (f) => {
            feature = f;
            return true; // Stop iteration
        });

        if (feature && feature.get('name')) {
            // Clear any previous selection when clicking a feature
            if (window.searchManager) {
                window.searchManager.clearSelection();
            }
            this.showSettlementPopup(feature, evt.coordinate);
        } else {
            this.hidePopup();
        }
    }

    /**
     * Show feature from search (zoom, center, popup, and highlight)
     * @param {ol.Feature} feature - Feature to show
     * @param {array} coordinate - Map coordinate [lon, lat]
     */
    showFeatureFromSearch(feature, coordinate) {
        // Debug logging
        console.log('showFeatureFromSearch called', { feature, coordinate });
        console.log('mapManager exists:', typeof mapManager !== 'undefined');
        
        // Zoom and center to feature using mapManager
        if (typeof mapManager !== 'undefined' && mapManager.zoomToFeature) {
            console.log('Calling mapManager.zoomToFeature');
            mapManager.zoomToFeature(feature, 0.0015);
        } else {
            console.error('mapManager or zoomToFeature not available');
        }
        
        // Show popup
        this.showSettlementPopup(feature, coordinate);
    }
    
    /**
     * Show settlement information popup
     * @param {ol.Feature} feature - Settlement feature
     * @param {array} coordinate - Map coordinate [lon, lat]
     */
    showSettlementPopup(feature, coordinate) {
        const name = feature.get('name');
        const featureType = feature.get('featureType');

        // A river stays highlighted while its card is open
        mapManager.setHighlightedRiver(featureType === 'river' ? feature : null);
        
        // Handle skavendom features
        if (featureType === 'skavendom') {
            const settlementType = feature.get('settlementType') || 'Skaven Settlement';

            let html = `<div class="settlement-popup skaven-popup">
                <div class="settlement-popup-header">
                    <h2 class="settlement-popup-title">${this.escapeHtml(name)}</h2>
                    <p class="settlement-popup-subtitle">${this.escapeHtml(settlementType)} — Under-Empire</p>
                </div>`;

            html += this.buildPopulationHtml(feature);
            html += this.buildWikiHtml(feature);
            html += this.buildSourceHtml(feature.get('source'));
            html += '</div>';
            this.popupElement.innerHTML = html;
            this.popupOverlay.setPosition(coordinate);
            this.popupElement.style.display = 'block';
            return;
        }

        // Handle dwarf settlement features
        if (featureType === 'dwarf') {
            const isFallenKarak = feature.get('dwarfType') === 'Karak' && feature.get('isFallen') === true;
            const dwarfHoldType = isFallenKarak ? `Fallen ${feature.get('dwarfHoldType')}` : feature.get('dwarfHoldType');

            // Build header with title and subtitle
            let html = `<div class="settlement-popup">
                <div class="settlement-popup-header">
                    <h2 class="settlement-popup-title">${this.escapeHtml(name)}</h2>
                    <p class="settlement-popup-subtitle">${this.escapeHtml(dwarfHoldType)}</p>
                </div>`;
            
            // Add wiki section if available
            html += this.buildWikiHtml(feature);
            
            // Add source field at bottom as footnote if present
            html += this.buildSourceHtml(feature.get('source'));

            html += '</div>';
            
            this.popupElement.innerHTML = html;
            this.popupOverlay.setPosition(coordinate);
            this.popupElement.style.display = 'block';
            return;
        }

        // Handle Nehekhara settlement features: type instead of size, and no population
        if (featureType === 'nehekhara') {
            const nehekharaType = feature.get('nehekharaType');
            const subtitle = nehekharaType ? `${nehekharaType} — Nehekhara` : 'Nehekhara';
            let html = `<div class="settlement-popup">
                <div class="settlement-popup-header">
                    <h2 class="settlement-popup-title">${this.escapeHtml(name)}</h2>
                    <p class="settlement-popup-subtitle">${this.escapeHtml(subtitle)}</p>
                </div>`;
            html += this.buildWikiHtml(feature);
            html += this.buildSourceHtml(feature.get('source'));
            html += '</div>';

            this.popupElement.innerHTML = html;
            this.popupOverlay.setPosition(coordinate);
            this.popupElement.style.display = 'block';
            return;
        }

        // Handle wood elf settlement features
        if (featureType === 'woodelf') {
            const settlementType = feature.get('settlementType');
            let html = `<div class="settlement-popup">
                <div class="settlement-popup-header">
                    <h2 class="settlement-popup-title">${this.escapeHtml(name)}</h2>
                    <p class="settlement-popup-subtitle">${this.escapeHtml(settlementType || 'Wood Elf Settlement')}</p>
                </div>`;

            html += this.buildWikiHtml(feature);

            html += this.buildSourceHtml(feature.get('source'));

            html += '</div>';

            this.popupElement.innerHTML = html;
            this.popupOverlay.setPosition(coordinate);
            this.popupElement.style.display = 'block';
            return;
        }

        // Handle city-scale location markers (from a city overlay's own geojson)
        if (featureType === 'city-location') {
            const cityName = feature.get('cityName');
            const cityPageUrl = feature.get('cityPageUrl');
            let html = `<div class="settlement-popup">
                <div class="settlement-popup-header">
                    <h2 class="settlement-popup-title">${this.escapeHtml(name)}</h2>
                    <p class="settlement-popup-subtitle">${this.escapeHtml(cityName)}</p>
                </div>`;
            if (cityPageUrl) {
                html += `<a href="${this.escapeHtml(cityPageUrl)}" target="_blank" class="settlement-popup-wiki-link">View city map</a>`;
            }
            html += '</div>';

            this.popupElement.innerHTML = html;
            this.popupOverlay.setPosition(coordinate);
            this.popupElement.style.display = 'block';
            return;
        }

        // Handle POI features
        if (featureType === 'poi') {
            const poiType = feature.get('type');
            const place = feature.get('province') || feature.get('region');
            const subtitle = place ? `${poiType} in ${place}` : poiType;
            let html = `<div class="settlement-popup">
                <div class="settlement-popup-header">
                    <h2 class="settlement-popup-title">${this.escapeHtml(name)}</h2>
                    <p class="settlement-popup-subtitle">${this.escapeHtml(subtitle)}</p>
                </div>`;
            html += this.buildWikiHtml(feature);
            html += this.buildSourceHtml(feature.get('source'));
            html += '</div>';

            this.popupElement.innerHTML = html;
            this.popupOverlay.setPosition(coordinate);
            this.popupElement.style.display = 'block';
            return;
        }
        
        // Handle water / geographic feature labels
        if (featureType === 'water') {
            const displayType = feature.get('waterbodyType') || '';
            let html = `<div class="settlement-popup">
                <div class="settlement-popup-header">
                    <h2 class="settlement-popup-title">${this.escapeHtml(name)}</h2>
                    <p class="settlement-popup-subtitle">${this.escapeHtml(displayType)}</p>
                </div>`;
            html += this.buildWikiHtml(feature);
            html += '</div>';
            this.popupElement.innerHTML = html;
            this.popupOverlay.setPosition(coordinate);
            this.popupElement.style.display = 'block';
            return;
        }

        // Handle rivers
        if (featureType === 'river') {
            let html = `<div class="settlement-popup">
                <div class="settlement-popup-header">
                    <h2 class="settlement-popup-title">${this.escapeHtml(name)}</h2>
                    <p class="settlement-popup-subtitle">${this.escapeHtml(feature.get('riverType') || 'River')}</p>
                </div>`;
            html += this.buildWikiHtml(feature);
            html += this.buildSourceHtml(feature.get('source'));
            html += '</div>';
            this.popupElement.innerHTML = html;
            this.popupOverlay.setPosition(coordinate);
            this.popupElement.style.display = 'block';
            return;
        }

        // Handle tribe features
        if (featureType === 'greenskin-tribe' || featureType === 'northmen-tribe' || featureType === 'araby-tribe') {
            const tribeType = feature.get('tribeType');
            const subtitle = tribeType ? `${getTribeLabel(feature)} — ${tribeType}` : getTribeLabel(feature);
            let html = `<div class="settlement-popup">
                <div class="settlement-popup-header">
                    <h2 class="settlement-popup-title">${this.escapeHtml(name)}</h2>
                    <p class="settlement-popup-subtitle">${this.escapeHtml(subtitle)}</p>
                </div>`;
            html += this.buildWikiHtml(feature);
            html += this.buildSourceHtml(feature.get('source'));
            html += '</div>';
            this.popupElement.innerHTML = html;
            this.popupOverlay.setPosition(coordinate);
            this.popupElement.style.display = 'block';
            return;
        }

        // Handle province features
        if (featureType === 'province') {
            const localCategory = feature.get('localCategory');
            const formalTitle = feature.get('formalTitle');
            const population = feature.get('population');
            
            // Use formal title as the main title, fall back to name if formal title is empty
            const displayTitle = (formalTitle && formalTitle !== null && formalTitle.trim() !== '') 
                ? formalTitle 
                : name;
            
            // Build header with title and subtitle
            const subtitle = localCategory || 'Region';
            let html = `<div class="settlement-popup">
                <div class="settlement-popup-header">
                    <h2 class="settlement-popup-title">${this.escapeHtml(displayTitle)}</h2>
                    <p class="settlement-popup-subtitle">${this.escapeHtml(subtitle)}</p>
                </div>`;
            
            // Add population if present
            if (population && population > 0) {
                html += `<div class="settlement-popup-field">
                    <span class="settlement-popup-label">Population:</span>
                    <span class="settlement-popup-value">${population.toLocaleString()}</span>
                </div>`;
            }
            
            // Add wiki section if available
            html += this.buildWikiHtml(feature);
            
            html += '</div>';
            
            this.popupElement.innerHTML = html;
            this.popupOverlay.setPosition(coordinate);
            this.popupElement.style.display = 'block';
            return;
        }
        
        // Handle settlement features
        const sizeCategory = feature.get('sizeCategory');
        const place = feature.get('province') || feature.get('region');
        const sizeLabel = getSizeCategoryLabel(sizeCategory);

        // Build header with title and subtitle
        const typeLabel = feature.get('settlementType') || sizeLabel;
        const subtitle = place ? `${typeLabel} in ${place}` : typeLabel;
        let html = `<div class="settlement-popup">
            <div class="settlement-popup-header">
                <h2 class="settlement-popup-title">${this.escapeHtml(name)}</h2>
                <p class="settlement-popup-subtitle">${this.escapeHtml(subtitle)}</p>
            </div>`;

        // Add population field if present
        html += this.buildPopulationHtml(feature);

        // Add wiki section if available
        html += this.buildWikiHtml(feature);

        // Add source field at bottom as footnote if present
        html += this.buildSourceHtml(feature.get('source'));

        html += '</div>';

        this.popupElement.innerHTML = html;
        this.popupOverlay.setPosition(coordinate);
        this.popupElement.style.display = 'block';
    }

    /**
     * Build the population field; generated populations are shown as approximate
     * @private
     * @param {ol.Feature} feature
     * @returns {string}
     */
    buildPopulationHtml(feature) {
        const population = feature.get('population');
        if (!population || population <= 0) {
            return '';
        }
        const value = feature.get('populationEstimated')
            ? `~${population.toLocaleString()} (estimated)`
            : population.toLocaleString();
        return `<div class="settlement-popup-field">
            <span class="settlement-popup-label">Population:</span>
            <span class="settlement-popup-value">${value}</span>
        </div>`;
    }

    /**
     * Build the wiki section (title, description, link) if the feature has wiki data
     * @private
     * @param {ol.Feature} feature
     * @returns {string}
     */
    buildWikiHtml(feature) {
        const wikiTitle = feature.get('wikiTitle');
        const wikiUrl = feature.get('wikiUrl');
        const wikiDescription = feature.get('wikiDescription');
        const parts = [];
        if (wikiTitle && wikiTitle.trim() !== '') {
            parts.push(`<div class="settlement-popup-wiki-title">${this.escapeHtml(wikiTitle)}</div>`);
        }
        if (wikiDescription && wikiDescription.trim() !== '') {
            parts.push(`<div class="settlement-popup-wiki-description">${this.escapeHtml(wikiDescription)}</div>`);
        }
        if (wikiUrl && wikiUrl.trim() !== '') {
            // Name the source: Lexicanum links say so, everything else is the Warhammer Fantasy wiki
            const source = /(^|\.)lexicanum\.com$/i.test(this.getUrlHost(wikiUrl)) ? 'Lexicanum' : 'Wiki';
            parts.push(`<a href="${this.escapeHtml(wikiUrl)}" target="_blank" class="settlement-popup-wiki-link">Read on ${source}</a>`);
        }
        return parts.length > 0 ? `<div class="settlement-popup-wiki">${parts.join('')}</div>` : '';
    }

    /**
     * Host name of a URL, or '' if it can't be parsed
     * @private
     */
    getUrlHost(url) {
        try {
            return new URL(url).hostname;
        } catch (e) {
            return '';
        }
    }

    /**
     * Build the source footnote
     * @private
     * @param {string|null} source - Source title
     * @returns {string}
     */
    buildSourceHtml(source) {
        if (!source || source.trim() === '') {
            return '';
        }
        return `<div class="settlement-popup-source">Source: ${this.escapeHtml(source)}</div>`;
    }

    /**
     * Hide popup
     */
    hidePopup() {
        this.popupElement.style.display = 'none';
        mapManager.setHighlightedRiver(null);
    }

    /**
     * Escape HTML to prevent XSS
     * @private
     * @param {string} text
     * @returns {string}
     */
    escapeHtml(text) {
        const div = document.createElement('div');
        div.textContent = text;
        return div.innerHTML;
    }

    /**
     * Toggle settlement layer visibility
     * @param {boolean} visible
     */
    setSettlementVisibility(visible) {
        const layer = mapManager.getSettlementLayer();
        if (layer) {
            layer.setVisible(visible);
        }
        if (this.settlementCheckbox) {
            this.settlementCheckbox.checked = visible;
        }
    }

    /**
     * Get settlement visibility state
     * @returns {boolean}
     */
    isSettlementVisible() {
        const layer = mapManager.getSettlementLayer();
        return layer ? layer.getVisible() : true;
    }
}

// Create global instance
const uiControls = new UIControls();
window.uiControls = uiControls;
