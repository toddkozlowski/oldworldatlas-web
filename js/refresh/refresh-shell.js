/**
 * Refresh beta: interface shell (loaded only by refresh_beta.html).
 *
 * Owns everything the live page does in inline scripts (units, export, rat
 * mode) plus the new layout:
 *
 *  - Panels grouped by task (Layers, Display, Tools, Info), opened from a rail
 *    on the right on desktop and from a bottom tab bar on phones.
 *  - A docked place card (left column on desktop, draggable bottom sheet on
 *    phones) that never runs off-screen; the selected place stays highlighted
 *    and is panned clear of the card.
 *  - The route finder docks on the left like a directions sidebar.
 *
 * The shared modules keep working because the page keeps their element ids.
 * To add a panel later (gazetteer, eras, ...): add a rail button with
 * data-panel="name" and a <section class="ar-panel" data-panel="name">.
 */
(function () {
    'use strict';

    const phoneQuery = window.matchMedia('(max-width: 768px)');
    const isPhone = () => phoneQuery.matches;
    const $ = (selector, root = document) => root.querySelector(selector);
    const $$ = (selector, root = document) => Array.from(root.querySelectorAll(selector));

    // ---- units (used by the scale bar, measuring, grid and route finder) -----------------

    let currentUnits = localStorage.getItem('map_units') || 'miles';
    window.getCurrentUnits = () => currentUnits;

    function setUnits(units) {
        currentUnits = units;
        localStorage.setItem('map_units', units);
        updateUnitsUI();
        window.dispatchEvent(new CustomEvent('unitsChanged', { detail: { units } }));
    }

    function updateUnitsUI() {
        const miles = document.getElementById('units-miles');
        const km = document.getElementById('units-kilometers');
        if (!miles || !km) return;
        miles.classList.toggle('active', currentUnits === 'miles');
        km.classList.toggle('active', currentUnits !== 'miles');
    }

    // ---- panels ----------------------------------------------------------------------

    const Panels = {
        current: null,

        initialize() {
            $$('.ar-rail-button').forEach((button) => {
                button.addEventListener('click', () => this.toggle(button.dataset.panel));
            });
            $$('.ar-panel-close').forEach((button) => {
                button.addEventListener('click', () => this.close());
            });
            // Switching between phone and desktop layouts closes any open panel
            phoneQuery.addEventListener('change', () => this.close());
        },

        toggle(name) {
            if (this.current === name) this.close();
            else this.open(name);
        },

        open(name) {
            const panel = $(`.ar-panel[data-panel="${name}"]`);
            if (!panel) return;
            this.close(true);
            panel.classList.add('open');
            $$(`.ar-rail-button[data-panel="${name}"]`).forEach((b) => {
                b.classList.add('active');
                b.setAttribute('aria-expanded', 'true');
            });
            this.current = name;
            document.body.dataset.panel = name;
            if (isPhone()) {
                Card.close();
                if (window.RouteFinder && RouteFinder.panel && RouteFinder.panel.classList.contains('open')) {
                    RouteFinder.panel.classList.add('collapsed');
                }
            }
            const body = $('.ar-panel-body', panel);
            if (body) body.scrollTop = 0;
        },

        close(quiet) {
            $$('.ar-panel.open').forEach((p) => p.classList.remove('open'));
            $$('.ar-rail-button.active').forEach((b) => {
                b.classList.remove('active');
                b.setAttribute('aria-expanded', 'false');
            });
            this.current = null;
            if (!quiet) delete document.body.dataset.panel;
        }
    };

    // ---- place card --------------------------------------------------------------------

    const Card = {
        el: null,
        scroll: null,
        content: null,
        feature: null,
        lastZoomRequest: null,

        initialize(ui, map) {
            this.map = map;
            this.el = $('#ar-card');
            this.scroll = $('.ar-card-scroll', this.el);

            // The card content element is the shared popup element, moved into the dock;
            // the map overlay it used to sit in is replaced by a no-op
            const popup = ui.popupElement;
            if (ui.popupOverlay && ui.popupOverlay.setMap) map.removeOverlay(ui.popupOverlay);
            popup.removeAttribute('style');
            popup.className = 'ar-card-content';
            this.scroll.appendChild(popup);
            this.content = popup;
            ui.popupOverlay = { setPosition() {}, getPosition() { return undefined; } };

            const show = ui.showSettlementPopup.bind(ui);
            const hide = ui.hidePopup.bind(ui);
            ui.showSettlementPopup = (feature, coordinate) => {
                show(feature, coordinate);
                this.open(feature, coordinate);
            };
            ui.hidePopup = () => {
                hide();
                this.close();
            };

            $('.ar-card-close', this.el).addEventListener('click', () => ui.hidePopup());
            this.installSheetGestures();

            // Search selections zoom to the place before its card opens; remember the
            // zoom so open() can redo it with the card taken into account
            const zoomToFeature = mapManager.zoomToFeature.bind(mapManager);
            mapManager.zoomToFeature = (feature, zoomLevel) => {
                zoomToFeature(feature, zoomLevel);
                this.lastZoomRequest = { resolution: zoomLevel ?? 0.005, time: Date.now() };
            };

            phoneQuery.addEventListener('change', () => this.setSheetState('peek'));
        },

        isOpen() {
            return this.el.classList.contains('open');
        },

        open(feature, coordinate) {
            this.feature = feature;
            this.content.style.display = '';
            this.scroll.scrollTop = 0;
            this.el.classList.toggle('ar-card-rich', !!$('.settlement-popup-wiki-description', this.content));
            this.el.classList.add('open');
            document.body.classList.add('card-open');
            if (isPhone()) {
                Panels.close();
                this.setSheetState('peek');
            }
            this.select(feature);
            // Wait a frame so the card's size is known before panning
            requestAnimationFrame(() => this.reveal(feature, coordinate));
        },

        close() {
            if (!this.isOpen()) return;
            this.el.classList.remove('open', 'full');
            document.body.classList.remove('card-open');
            this.content.innerHTML = '';
            this.feature = null;
            if (window.searchManager) window.searchManager.clearSelection();
        },

        /** Highlight the place; tracked by the search manager so clearSelection() removes it */
        select(feature) {
            const search = window.searchManager;
            if (!search || search.selectedFeature === feature) return;
            search.clearSelection();
            search.selectedFeature = feature;
            feature.set('highlighted', true);
        },

        /** The part of the map not covered by the card, panels or bars, in map pixels */
        visibleRect() {
            const mapRect = this.map.getTargetElement().getBoundingClientRect();
            const rect = { left: 0, top: 0, right: mapRect.width, bottom: mapRect.height };
            // (offsetParent is always null for fixed elements, so check visibility directly)
            const covered = (el) => el && el.getClientRects().length && getComputedStyle(el).visibility !== 'hidden'
                ? el.getBoundingClientRect() : null;
            const top = covered($('.ar-topbar .ar-searchbar'));
            if (isPhone()) {
                if (top) rect.top = top.bottom + 8;
                const card = covered(this.el);
                if (card) rect.bottom = Math.min(rect.bottom, card.top - 8);
            } else {
                const card = covered(this.el);
                if (card) rect.left = card.right + 16;
                const rf = window.RouteFinder && RouteFinder.panel && RouteFinder.panel.classList.contains('open')
                    ? covered(RouteFinder.panel) : null;
                if (rf) rect.left = Math.max(rect.left, rf.right + 16);
                const panel = covered($('.ar-panel.open'));
                const rail = covered($('.ar-rail'));
                rect.right = (panel || rail) ? Math.min(...[panel, rail].filter(Boolean).map(r => r.left)) - 16 : rect.right;
                if (top) rect.top = Math.max(rect.top, top.bottom + 8);
                rect.bottom -= 48;
            }
            return rect;
        },

        /** Pan (or finish a search zoom) so the place sits in the uncovered part of the map */
        reveal(feature, coordinate) {
            const geometry = feature.getGeometry();
            const view = this.map.getView();
            const size = this.map.getSize();
            if (!geometry || !size) return;

            const zoom = this.lastZoomRequest;
            const fromSearch = !!zoom && Date.now() - zoom.time < 150;
            this.lastZoomRequest = null;
            const rect = this.visibleRect();
            if (rect.right - rect.left < 80 || rect.bottom - rect.top < 80) return;

            if (geometry.getType() !== 'Point') {
                // Rivers: fit the course into the uncovered part of the map
                if (fromSearch) {
                    view.cancelAnimations();
                    view.fit(geometry.getExtent(), {
                        padding: [rect.top + 24, size[0] - rect.right + 24, size[1] - rect.bottom + 24, rect.left + 24],
                        minResolution: zoom.resolution,
                        duration: 900
                    });
                }
                return;
            }

            const point = geometry.getCoordinates();
            const resolution = fromSearch ? zoom.resolution : view.getResolution();
            const pixel = fromSearch ? [size[0] / 2, size[1] / 2] : this.map.getPixelFromCoordinate(point);
            if (!pixel) return;
            const margin = 40;
            const inside = pixel[0] >= rect.left + margin && pixel[0] <= rect.right - margin
                && pixel[1] >= rect.top + margin && pixel[1] <= rect.bottom - margin;
            if (inside && !fromSearch) return;

            // Put the place in the middle of the uncovered area
            const target = [(rect.left + rect.right) / 2, (rect.top + rect.bottom) / 2];
            const dx = size[0] / 2 - target[0];
            const dy = size[1] / 2 - target[1];
            view.cancelAnimations();
            view.animate({
                center: [point[0] + dx * resolution, point[1] - dy * resolution],
                resolution,
                duration: fromSearch ? 1000 : 300
            });
        },

        setSheetState(state) {
            this.el.classList.toggle('full', state === 'full');
        },

        /** Phone sheet: tap the grip to expand/collapse, drag it up/down, drag down to close */
        installSheetGestures() {
            const grip = $('.ar-card-grip', this.el);
            let startY = null;
            let moved = 0;
            grip.addEventListener('pointerdown', (e) => {
                if (!isPhone()) return;
                startY = e.clientY;
                moved = 0;
                grip.setPointerCapture(e.pointerId);
                this.el.classList.add('dragging');
            });
            grip.addEventListener('pointermove', (e) => {
                if (startY === null) return;
                moved = e.clientY - startY;
                this.el.style.transform = moved > 0 ? `translateY(${moved}px)` : '';
            });
            const end = () => {
                if (startY === null) return;
                startY = null;
                this.el.classList.remove('dragging');
                this.el.style.transform = '';
                const full = this.el.classList.contains('full');
                if (Math.abs(moved) < 6) {
                    this.setSheetState(full ? 'peek' : 'full');
                } else if (moved < -40) {
                    this.setSheetState('full');
                } else if (moved > 60) {
                    if (full) this.setSheetState('peek');
                    else window.uiControls.hidePopup();
                }
            };
            grip.addEventListener('pointerup', end);
            grip.addEventListener('pointercancel', end);
        }
    };

    // ---- route finder ------------------------------------------------------------------

    function initializeRouteFinder(map) {
        if (typeof RouteFinder === 'undefined' || typeof TravelRouting === 'undefined') return;
        RouteFinder.initialize(map);

        // The panel docks on the left here, so pad the left when fitting routes
        RouteFinder.fitRoutes = function () {
            const extent = this.layer.getSource().getExtent();
            if (!extent || !Number.isFinite(extent[0])) return;
            const panelRect = this.panel.getBoundingClientRect();
            const padding = isPhone()
                ? [90, 30, Math.min(panelRect.height, window.innerHeight * 0.7) + 30, 30]
                : [90, 120, 70, (this.panel.classList.contains('open') ? panelRect.right + 50 : 70)];
            this.map.getView().fit(extent, { padding, minResolution: this.fitMinResolution, duration: 800 });
        };

        const button = $('#ar-route-button');
        button.addEventListener('click', () => {
            if (isPhone()) Panels.close();
            RouteFinder.toggle();
        });
        const sync = () => {
            const open = RouteFinder.panel.classList.contains('open');
            document.body.classList.toggle('rf-open', open);
            button.classList.toggle('active', open);
        };
        new MutationObserver(sync).observe(RouteFinder.panel, { attributes: true, attributeFilter: ['class'] });
        sync();
    }

    // ---- measuring ---------------------------------------------------------------------

    function initializeMeasuring() {
        // measurementTool is a top-level const, so it isn't a property of window
        const tool = measurementTool;
        const activate = tool.activate.bind(tool);
        const deactivate = tool.deactivate.bind(tool);
        tool.activate = function () {
            activate();
            document.body.classList.add('measuring');
            Panels.close();   // the status banner takes over; keep the map clear to draw on
        };
        tool.deactivate = function () {
            deactivate();
            document.body.classList.remove('measuring');
        };
        $('#ar-measure-clear').addEventListener('click', () => tool.clearMeasurements());
        $('#ar-measure-done').addEventListener('click', () => tool.deactivate());
    }

    // ---- map controls -----------------------------------------------------------------

    function homeView() {
        return isPhone()
            ? { center: MAP_VIEW_DEFAULT_CENTER, resolution: 0.0075 }
            : { center: [2.7, MAP_VIEW_DEFAULT_CENTER[1]], resolution: 0.018 };
    }

    function initializeMapControls(map) {
        const view = () => map.getView();
        const zoomBy = (delta) => {
            const v = view();
            v.cancelAnimations();
            v.animate({ zoom: v.getZoom() + delta, duration: 220 });
        };
        $('#ar-zoom-in').addEventListener('click', () => zoomBy(1));
        $('#ar-zoom-out').addEventListener('click', () => zoomBy(-1));
        const home = () => {
            const v = view();
            v.cancelAnimations();
            v.animate({ ...homeView(), duration: 700 });
        };
        $('#ar-zoom-home').addEventListener('click', home);
        $('#ar-brand').addEventListener('click', home);

        // On phones, tapping empty map closes an open panel sheet
        map.on('click', () => {
            if (isPhone() && Panels.current) Panels.close();
        });

        const coords = $('#ar-show-coordinates');
        const saved = localStorage.getItem('ar_show_coordinates');
        coords.checked = saved === null ? true : saved === 'true';
        const applyCoords = () => {
            document.body.classList.toggle('show-coordinates', coords.checked);
            localStorage.setItem('ar_show_coordinates', String(coords.checked));
        };
        coords.addEventListener('change', applyCoords);
        applyCoords();
    }

    // ---- export ------------------------------------------------------------------------

    function initializeExport() {
        const button = $('#screenshot-button');
        const overlay = $('#export-dialog-overlay');
        const dialog = $('#export-dialog');
        const slowWarning = $('#export-slow-warning');
        const preparing = $('#export-preparing-overlay');
        const topoKeyImg = new Image();
        topoKeyImg.crossOrigin = 'anonymous';
        topoKeyImg.src = 'images/topographic_scale.png';

        const closeDialog = () => {
            overlay.classList.remove('open');
            dialog.classList.remove('open');
        };

        button.addEventListener('click', () => {
            if (button.classList.contains('exporting')) return;
            slowWarning.hidden = mapManager.getMap().getView().getResolution() <= 0.01;
            if (isPhone()) Panels.close();
            overlay.classList.add('open');
            dialog.classList.add('open');
        });
        $('#export-dialog-cancel').addEventListener('click', closeDialog);
        overlay.addEventListener('click', closeDialog);
        $('#export-dialog-ok').addEventListener('click', () => {
            closeDialog();
            doExport();
        });

        function doExport() {
            const includeScale = $('#export-include-scale').checked;
            const includeTopo = $('#export-include-topo').checked;
            button.classList.add('exporting');
            preparing.classList.add('open');

            const map = mapManager.getMap();
            const view = map.getView();
            const mapEl = map.getTargetElement();
            const origSize = map.getSize();
            const origRes = view.getResolution();
            const center = view.getCenter();

            let scaleInfo = null;
            if (includeScale) {
                const spec = getScaleBarSpec(origRes, window.getCurrentUnits(), 150);
                scaleInfo = { value: spec.value, unit: spec.unit, barFraction: spec.widthFraction, segments: spec.segments };
            }

            const aspect = origSize[0] / origSize[1];
            const exportHeight = 2160;
            const exportWidth = Math.round(exportHeight * aspect);
            let exportRes = origRes * (origSize[0] / exportWidth);
            const minRes = getTileResolution(MAP_VIEW_MAX_ZOOM);
            if (exportRes < minRes) exportRes = minRes;

            document.body.classList.add('exporting');
            mapEl.style.width = exportWidth + 'px';
            mapEl.style.height = exportHeight + 'px';
            map.setSize([exportWidth, exportHeight]);
            view.setCenter(center);
            view.setResolution(exportRes);

            map.once('rendercomplete', () => {
                try {
                    const canvas = document.createElement('canvas');
                    canvas.width = exportWidth;
                    canvas.height = exportHeight;
                    const ctx = canvas.getContext('2d');
                    mapEl.querySelectorAll('.ol-layer canvas').forEach((layerCanvas) => {
                        if (layerCanvas.width > 0) {
                            ctx.globalAlpha = parseFloat(layerCanvas.parentNode.style.opacity || 1);
                            const match = layerCanvas.style.transform.match(/matrix\(([^)]+)\)/);
                            if (match) {
                                const m = match[1].split(',').map(Number);
                                ctx.setTransform(m[0], m[1], m[2], m[3], m[4], m[5]);
                            }
                            ctx.drawImage(layerCanvas, 0, 0);
                            ctx.setTransform(1, 0, 0, 1, 0, 0);
                            ctx.globalAlpha = 1;
                        }
                    });

                    const margin = Math.round(exportHeight * 0.02);
                    if (scaleInfo) {
                        const barW = Math.round(Math.round(exportWidth * 0.12) * scaleInfo.barFraction);
                        const barH = Math.round(exportHeight * 0.006);
                        const fontSize = Math.round(exportHeight * 0.014);
                        const x = exportWidth - margin - barW;
                        const y = exportHeight - margin - fontSize - 4 - barH;
                        ctx.fillStyle = 'rgba(255, 255, 255, 0.6)';
                        ctx.fillRect(x - 10, y - 6, barW + 20, barH + fontSize + 18);
                        const segW = barW / scaleInfo.segments;
                        for (let s = 0; s < scaleInfo.segments; s++) {
                            ctx.fillStyle = s % 2 === 0 ? '#000' : '#fff';
                            ctx.fillRect(x + s * segW, y, segW, barH);
                        }
                        ctx.strokeStyle = '#000';
                        ctx.lineWidth = 1;
                        ctx.strokeRect(x, y, barW, barH);
                        for (let t = 0; t <= scaleInfo.segments; t++) {
                            ctx.beginPath();
                            ctx.moveTo(x + t * segW, y - 3);
                            ctx.lineTo(x + t * segW, y + barH + 3);
                            ctx.stroke();
                        }
                        ctx.font = `600 ${fontSize}px sans-serif`;
                        ctx.fillStyle = '#333';
                        ctx.textAlign = 'right';
                        const value = scaleInfo.value < 10 ? scaleInfo.value.toFixed(1) : Math.round(scaleInfo.value);
                        ctx.fillText(`${value} ${scaleInfo.unit}`, x + barW, y + barH + fontSize + 2);
                        ctx.textAlign = 'left';
                    }

                    if (includeTopo && topoKeyImg.complete && topoKeyImg.naturalWidth > 0) {
                        const topoH = Math.round(exportHeight * 0.32);
                        const topoW = Math.round(topoH * (topoKeyImg.naturalWidth / topoKeyImg.naturalHeight));
                        const x = exportWidth - margin - topoW;
                        let y = exportHeight - margin - topoH;
                        if (scaleInfo) y -= (Math.round(exportHeight * 0.006) + Math.round(exportHeight * 0.014) + 24);
                        ctx.fillStyle = 'rgba(255, 255, 255, 0.55)';
                        ctx.fillRect(x - 8, y - 8, topoW + 16, topoH + 16);
                        ctx.globalAlpha = 0.85;
                        ctx.drawImage(topoKeyImg, x, y, topoW, topoH);
                        ctx.globalAlpha = 1;
                    }

                    const fontSize = Math.round(exportHeight * 0.012);
                    ctx.font = `${fontSize}px sans-serif`;
                    const text = 'Map generated from atlasoftheoldworld.com @toddkozlowski. Credit to Andy Law and Games Workshop.';
                    const textWidth = ctx.measureText(text).width;
                    const padding = Math.round(fontSize * 0.6);
                    ctx.fillStyle = 'rgba(255, 255, 255, 0.35)';
                    ctx.fillRect(0, exportHeight - fontSize - padding * 2, textWidth + padding * 2, fontSize + padding * 2);
                    ctx.fillStyle = 'rgba(0, 0, 0, 0.5)';
                    ctx.fillText(text, padding, exportHeight - padding);

                    canvas.toBlob((blob) => {
                        const link = document.createElement('a');
                        link.download = 'old-world-atlas-export.png';
                        link.href = URL.createObjectURL(blob);
                        link.click();
                        URL.revokeObjectURL(link.href);
                    }, 'image/png');
                } catch (error) {
                    console.error('Screenshot export failed:', error);
                    alert('Export failed. This may be due to tile loading restrictions.');
                } finally {
                    mapEl.style.width = '';
                    mapEl.style.height = '';
                    map.setSize(origSize);
                    view.setResolution(origRes);
                    view.setCenter(center);
                    document.body.classList.remove('exporting');
                    preparing.classList.remove('open');
                    button.classList.remove('exporting');
                }
            });
            map.renderSync();
        }
    }

    // ---- rat mode ----------------------------------------------------------------------

    const TRIBE_BOXES = ['greenskin-tribes-checkbox', 'northmen-tribes-checkbox', 'araby-tribes-checkbox'];

    function initializeRatMode() {
        let active = false;
        let saved = null;
        const cb = (id) => document.getElementById(id);
        const atlasButton = $('#ar-style-atlas');
        const ratButton = $('#ratmode-toggle');
        const ui = window.uiControls;
        const setBox = (id, checked, apply) => {
            const box = cb(id);
            if (!box) return;
            box.checked = checked;
            if (apply) box.dispatchEvent(new Event('change'));
        };

        const save = () => ({
            settlement: !!cb('settlement-checkbox')?.checked,
            regions: ui.settlementRegionConfig.map(r => ({ id: r.id, checked: !!cb(r.id)?.checked })),
            poi: !!cb('poi-checkbox')?.checked,
            water: !!cb('water-checkbox')?.checked,
            rivers: !!cb('rivers-checkbox')?.checked,
            region: !!cb('region-checkbox')?.checked,
            tribes: TRIBE_BOXES.map(id => ({ id, checked: !!cb(id)?.checked }))
        });

        const applyRat = () => {
            // Every realm off (human, dwarf, wood elf, Nehekhara), along with POIs, names
            // and tribes: the Under-Empire view shows Skaven places only (refresh-ratmode.js)
            ui.settlementRegionConfig.forEach(r => setBox(r.id, false));
            ui.applySettlementFilters();
            setBox('poi-checkbox', false);
            ui.applyPOIFilters();
            setBox('water-checkbox', false, true);
            setBox('rivers-checkbox', false, true);
            setBox('region-checkbox', false, true);
            TRIBE_BOXES.forEach(id => setBox(id, false, true));
        };

        const restore = (s) => {
            if (!s) return;
            setBox('settlement-checkbox', s.settlement);
            s.regions.forEach(r => setBox(r.id, r.checked));
            ui.applySettlementFilters();
            setBox('poi-checkbox', s.poi);
            ui.applyPOIFilters();
            setBox('water-checkbox', s.water, true);
            setBox('rivers-checkbox', s.rivers, true);
            setBox('region-checkbox', s.region, true);
            s.tribes.forEach(t => setBox(t.id, t.checked, true));
        };

        const set = (on) => {
            if (on === active) return;
            active = on;
            ui.hidePopup();
            // The standard tiles stay, darkened; the old rat tileset is no longer used
            window.AtlasRatMode.setActive(on);
            document.body.classList.toggle('rat-mode', on);
            atlasButton.classList.toggle('active', !on);
            ratButton.classList.toggle('active', on);
            atlasButton.setAttribute('aria-checked', String(!on));
            ratButton.setAttribute('aria-checked', String(on));
            if (on) {
                saved = save();
                applyRat();
            } else {
                restore(saved);
                saved = null;
            }
        };
        atlasButton.addEventListener('click', () => set(false));
        ratButton.addEventListener('click', () => set(true));
    }

    // ---- keyboard ----------------------------------------------------------------------

    function initializeKeyboard() {
        document.addEventListener('keydown', (e) => {
            const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName || '');
            if (e.key === '/' && !typing && !e.ctrlKey && !e.metaKey) {
                e.preventDefault();
                $('#search-input').focus();
                return;
            }
            if (e.key !== 'Escape') return;
            if (window.aboutModal?.isOpen() || window.feedbackModal?.isOpen()) return;
            if ($('#export-dialog').classList.contains('open')) {
                $('#export-dialog-cancel').click();
            } else if (typing && document.activeElement.id === 'search-input') {
                document.activeElement.blur();
            } else if (document.body.classList.contains('measuring')) {
                measurementTool.deactivate();
            } else if (Panels.current) {
                Panels.close();
            } else if (Card.isOpen()) {
                window.uiControls.hidePopup();
            }
        });
    }

    // ---- start-up -----------------------------------------------------------------------

    function whenDefined(test, callback) {
        if (test()) callback();
        else setTimeout(() => whenDefined(test, callback), 50);
    }

    document.addEventListener('DOMContentLoaded', () => {
        document.body.classList.toggle('is-phone', isPhone());
        phoneQuery.addEventListener('change', () => document.body.classList.toggle('is-phone', isPhone()));

        updateUnitsUI();
        $('#units-miles').addEventListener('click', () => setUnits('miles'));
        $('#units-kilometers').addEventListener('click', () => setUnits('kilometers'));

        Panels.initialize();
        initializeKeyboard();
        initializeExport();

        // Opening a dialog from the Info panel closes the panel on phones
        ['about-button', 'feedback-button'].forEach((id) => {
            document.getElementById(id).addEventListener('click', () => {
                if (isPhone()) Panels.close();
            });
        });

        // uiControls.initialize builds the popup and filters; dock the card right after,
        // with the route finder's card buttons installed first so they land in the card
        const ui = window.uiControls;
        const uiInitialize = ui.initialize.bind(ui);
        ui.initialize = function (map) {
            const result = uiInitialize(map);
            try {
                initializeRouteFinder(map);
            } catch (error) {
                console.error('Refresh shell: route finder unavailable', error);
            }
            Card.initialize(ui, map);
            initializeRatMode();
            initializeMapControls(map);
            return result;
        };

        whenDefined(() => typeof measurementTool !== 'undefined' && measurementTool.map, initializeMeasuring);
        whenDefined(() => typeof mapManager !== 'undefined' && mapManager.map, () => {
            document.body.classList.add('map-ready');
        });
    });

    window.AtlasShell = { Panels, Card, setUnits };
})();
