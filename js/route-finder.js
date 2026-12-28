/**
 * Route finder panel (beta) - test build only.
 *
 * Loaded by js/test-features.js on the /test page (atlas-live.html), never by
 * index.html. Visitors pick a start, up to 4 stops and an end; routes by river,
 * road and ferry come from the ported reference router (js/travel-router.js)
 * and are listed with step-by-step directions and drawn on the map.
 *
 * The travel data (data/travel/*.json, from oldworldatlas-tools) is fetched
 * the first time the panel is opened. Settlement and POI cards get "Route from
 * here", "Route to here" and "Add as stop" buttons.
 */
const RouteFinder = {
    graphUrl: 'data/travel/travel_graph_web.json',
    geometryUrl: 'data/travel/travel_geometry_web.json',
    routeColors: ['#d62828', '#1f5fbf', '#2a9d3a', '#8e44ad', '#e07b00', '#00897b'],
    kmPerMile: 1.60934,
    matchDistance: 0.15,      // map units: how far a card's place may be from the travel data's position
    fitMinResolution: 0.0015, // zoom in no further than search does
    mobileQuery: window.matchMedia('(max-width: 768px)'),
    noCardTypes: new Set(['skavendom', 'river', 'water', 'province', 'greenskin-tribe', 'northmen-tribe',
        'araby-tribe', 'city-location']),

    map: null,
    router: null,
    loading: null,            // Promise of the router
    geometryLoading: null,    // Promise of the geometry
    byName: new Map(),        // location name -> locations
    state: { start: null, end: null, stops: [], mode: 'both', alternatives: 2, maxRatio: 1.5, costs: {} },
    result: null,             // {routes, model, mode, start, end, stops, ms}
    selected: 0,
    layer: null,
    timings: { loadMs: null },
    runTimer: null,

    initialize(map) {
        this.map = map;
        this.injectStyles();
        this.createToggleButtons();
        this.createPanel();
        this.installCardHook();
        window.addEventListener('unitsChanged', () => this.renderResults());
    },

    // -- loading ----------------------------------------------------------------------

    ensureLoaded() {
        if (this.loading) {
            return this.loading;
        }
        const started = performance.now();
        this.showStatus('Loading travel data…');
        const fetchJson = (url) => fetch(url).then((response) => {
            if (!response.ok) {
                throw new Error(`${url}: HTTP ${response.status}`);
            }
            return response.json();
        });
        // The geometry is only needed to draw a route; fetch it alongside the graph
        this.geometryLoading = fetchJson(this.geometryUrl).catch((error) => {
            console.warn('Route finder: no route geometry, drawing straight lines', error);
            return null;
        });
        this.loading = fetchJson(this.graphUrl).then((graph) => {
            const router = new TravelRouting.TravelRouter(graph);
            this.router = router;
            for (const loc of router.locations) {
                if (!this.byName.has(loc.name)) this.byName.set(loc.name, []);
                this.byName.get(loc.name).push(loc);
            }
            this.timings.loadMs = performance.now() - started;
            console.log(`Route finder: travel graph loaded in ${this.timings.loadMs.toFixed(0)} ms `
                + `(${graph.counts.nodes} nodes, ${graph.counts.edges} edges, ${graph.counts.locations} places)`);
            this.geometryLoading.then((geometry) => {
                if (geometry) router.setGeometry(geometry);
            });
            this.buildSettings();
            this.renderPlaces();
            this.showStatus('');
            this.panel.classList.add('loaded');
            return router;
        }).catch((error) => {
            console.error('Route finder: could not load the travel data', error);
            this.loading = null;
            this.showStatus(`Couldn't load the travel data (${error.message}). Close and reopen the route finder to try again.`, true);
            throw error;
        });
        return this.loading;
    },

    // -- panel ----------------------------------------------------------------------------

    open() {
        this.panel.classList.add('open');
        this.panel.classList.remove('collapsed');
        this.toggleButton.classList.add('active');
        this.ensureLoaded().catch(() => {});
    },

    close() {
        this.panel.classList.remove('open');
        this.toggleButton.classList.remove('active');
    },

    toggle() {
        if (this.panel.classList.contains('open')) {
            this.close();
        } else {
            this.open();
        }
    },

    createToggleButtons() {
        // Desktop: next to the measuring tool
        this.toggleButton = document.createElement('button');
        this.toggleButton.id = 'route-finder-button';
        this.toggleButton.className = 'measure-button';
        this.toggleButton.title = 'Route finder (beta)';
        this.toggleButton.textContent = '🧭';
        this.toggleButton.addEventListener('click', () => this.toggle());
        const controls = document.querySelector('.measurement-controls');
        if (controls) {
            controls.appendChild(this.toggleButton);
        }

        // Mobile: an item in the menu
        const dropdown = document.getElementById('mobile-dropdown');
        if (dropdown) {
            const item = document.createElement('div');
            item.className = 'mobile-dropdown-item';
            const button = document.createElement('button');
            button.id = 'mobile-route-finder-button';
            button.textContent = 'Route Finder [BETA] 🧭';
            button.addEventListener('click', () => {
                dropdown.classList.remove('active');
                const menuButton = document.getElementById('mobile-menu-button');
                if (menuButton) menuButton.classList.remove('active');
                this.open();
            });
            item.appendChild(button);
            const about = document.getElementById('mobile-about-button');
            dropdown.insertBefore(item, about ? about.closest('.mobile-dropdown-item') : null);
        }
    },

    createPanel() {
        const panel = document.createElement('div');
        panel.className = 'route-finder-panel';
        panel.setAttribute('role', 'dialog');
        panel.setAttribute('aria-label', 'Route finder');
        panel.innerHTML = `
            <div class="rf-header">
                <span class="rf-title">Route finder <span class="rf-beta">BETA</span></span>
                <span class="rf-header-buttons">
                    <button type="button" class="rf-icon-button rf-collapse" title="Minimise">&#8211;</button>
                    <button type="button" class="rf-icon-button rf-close" title="Close">&times;</button>
                </span>
            </div>
            <div class="rf-body">
                <div class="rf-status"></div>
                <div class="rf-form">
                    <div class="rf-places"></div>
                    <div class="rf-settings"></div>
                    <div class="rf-actions">
                        <button type="button" class="rf-button rf-primary rf-find">Find routes</button>
                        <button type="button" class="rf-button rf-clear">Clear</button>
                    </div>
                </div>
                <div class="rf-message"></div>
                <div class="rf-results"></div>
            </div>`;
        document.body.appendChild(panel);
        this.panel = panel;
        this.statusEl = panel.querySelector('.rf-status');
        this.placesEl = panel.querySelector('.rf-places');
        this.settingsEl = panel.querySelector('.rf-settings');
        this.messageEl = panel.querySelector('.rf-message');
        this.resultsEl = panel.querySelector('.rf-results');

        panel.querySelector('.rf-close').addEventListener('click', () => this.close());
        panel.querySelector('.rf-collapse').addEventListener('click', (e) => {
            e.stopPropagation();
            panel.classList.toggle('collapsed');
        });
        panel.querySelector('.rf-header').addEventListener('click', () => panel.classList.remove('collapsed'));
        panel.querySelector('.rf-find').addEventListener('click', () => this.run());
        panel.querySelector('.rf-clear').addEventListener('click', () => this.clear());
    },

    showStatus(text, isError = false) {
        this.statusEl.textContent = text;
        this.statusEl.classList.toggle('rf-error', isError);
        this.statusEl.style.display = text ? 'block' : 'none';
    },

    showMessage(text, isError = true) {
        this.messageEl.textContent = text;
        this.messageEl.classList.toggle('rf-error', isError);
        this.messageEl.style.display = text ? 'block' : 'none';
    },

    // -- places (start, stops, end) -------------------------------------------------------------

    renderPlaces() {
        const r = this.router;
        const s = this.state;
        this.placesEl.innerHTML = '';
        const rows = [{ role: 'start', label: 'From', id: s.start }];
        s.stops.forEach((id, i) => rows.push({ role: 'stop', index: i, label: `Stop ${i + 1}`, id }));
        rows.push({ role: 'end', label: 'To', id: s.end });
        for (const row of rows) {
            this.placesEl.appendChild(this.createPicker(row));
        }
        const tools = document.createElement('div');
        tools.className = 'rf-place-tools';
        const addStop = document.createElement('button');
        addStop.type = 'button';
        addStop.className = 'rf-link-button';
        addStop.textContent = '+ Add stop';
        addStop.disabled = s.stops.length >= r.maxStops;
        addStop.title = addStop.disabled ? `At most ${r.maxStops} stops` : 'Add a stop between the start and the end';
        addStop.addEventListener('click', () => {
            s.stops.push(null);
            this.renderPlaces();
            const inputs = this.placesEl.querySelectorAll('.rf-picker-input');
            inputs[s.stops.length].focus();
        });
        const reverse = document.createElement('button');
        reverse.type = 'button';
        reverse.className = 'rf-link-button';
        reverse.textContent = '⇅ Reverse';
        reverse.title = 'Swap the start and the end, and reverse the stops';
        reverse.addEventListener('click', () => {
            [s.start, s.end] = [s.end, s.start];
            s.stops.reverse();
            this.renderPlaces();
            this.placesChanged();
        });
        tools.appendChild(addStop);
        tools.appendChild(reverse);
        this.placesEl.appendChild(tools);
    },

    getPlace(row) {
        return row.role === 'start' ? this.state.start : row.role === 'end' ? this.state.end : this.state.stops[row.index];
    },

    setPlace(row, id) {
        if (row.role === 'start') this.state.start = id;
        else if (row.role === 'end') this.state.end = id;
        else this.state.stops[row.index] = id;
    },

    createPicker(row) {
        const r = this.router;
        const wrapper = document.createElement('div');
        wrapper.className = `rf-picker rf-picker-${row.role}`;
        const marker = row.role === 'start' ? '<span class="rf-dot rf-dot-start"></span>'
            : row.role === 'end' ? '<span class="rf-dot rf-dot-end"></span>'
                : `<span class="rf-dot rf-dot-stop">${row.index + 1}</span>`;
        wrapper.innerHTML = `
            <div class="rf-picker-row">
                <label class="rf-picker-label">${marker}${row.label}</label>
                <input type="text" class="rf-picker-input" autocomplete="off" spellcheck="false"
                    placeholder="Search for a place…" aria-label="${row.label}">
                <span class="rf-picker-buttons"></span>
            </div>
            <ul class="rf-suggestions" role="listbox"></ul>`;
        const input = wrapper.querySelector('input');
        const list = wrapper.querySelector('.rf-suggestions');
        const buttons = wrapper.querySelector('.rf-picker-buttons');
        const id = this.getPlace(row);
        input.value = id ? r.label(id) : '';

        if (row.role === 'stop') {
            const addButton = (text, title, action, disabled = false) => {
                const b = document.createElement('button');
                b.type = 'button';
                b.className = 'rf-icon-button';
                b.innerHTML = text;
                b.title = title;
                b.disabled = disabled;
                b.addEventListener('click', action);
                buttons.appendChild(b);
            };
            const stops = this.state.stops;
            const move = (by) => () => {
                const j = row.index + by;
                [stops[row.index], stops[j]] = [stops[j], stops[row.index]];
                this.renderPlaces();
                this.placesChanged();
            };
            addButton('&#8593;', 'Move up', move(-1), row.index === 0);
            addButton('&#8595;', 'Move down', move(1), row.index === stops.length - 1);
            addButton('&times;', 'Remove this stop', () => {
                stops.splice(row.index, 1);
                this.renderPlaces();
                this.placesChanged();
            });
        }

        let matches = [];
        let active = -1;
        const showMatches = () => {
            const text = input.value;
            matches = this.rankSuggestions(text, r.search(text, this.state.mode, Infinity)).slice(0, 30);
            active = matches.length ? 0 : -1;
            list.innerHTML = matches.length
                ? matches.map((lid, i) => `<li role="option" data-index="${i}" class="${i === active ? 'active' : ''}">${this.escapeHtml(r.label(lid))}</li>`).join('')
                : `<li class="rf-no-match">No place on ${this.escapeHtml(r.modeLabels[this.state.mode])} matches</li>`;
            list.style.display = 'block';
        };
        const hideMatches = () => {
            list.style.display = 'none';
        };
        const choose = (lid) => {
            this.setPlace(row, lid);
            input.value = r.label(lid);
            input.classList.remove('rf-invalid');
            hideMatches();
            this.placesChanged();
        };
        input.addEventListener('focus', () => {
            input.select();
            showMatches();
        });
        input.addEventListener('input', () => {
            this.setPlace(row, null);
            showMatches();
        });
        input.addEventListener('keydown', (e) => {
            if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
                if (!matches.length) return;
                e.preventDefault();
                active = (active + (e.key === 'ArrowDown' ? 1 : -1) + matches.length) % matches.length;
                list.querySelectorAll('li').forEach((li, i) => li.classList.toggle('active', i === active));
                const item = list.children[active];
                if (item) item.scrollIntoView({ block: 'nearest' });
            } else if (e.key === 'Enter') {
                e.preventDefault();
                if (active >= 0 && matches[active]) {
                    choose(matches[active]);
                    input.blur();
                }
            } else if (e.key === 'Escape') {
                hideMatches();
                input.blur();
            }
        });
        list.addEventListener('mousedown', (e) => {
            // mousedown, not click: it comes before the input's blur
            const li = e.target.closest('li[data-index]');
            if (li) {
                e.preventDefault();
                choose(matches[Number(li.dataset.index)]);
                input.blur();
            }
        });
        input.addEventListener('blur', () => {
            hideMatches();
            const current = this.getPlace(row);
            if (current) {
                input.value = r.label(current);
                return;
            }
            const text = input.value.trim();
            if (!text) {
                input.classList.remove('rf-invalid');
                return;
            }
            const found = r.resolve(text).filter(lid => r.available(lid, this.state.mode));
            if (found.length === 1) {
                choose(found[0]);
            } else {
                input.classList.add('rf-invalid');
            }
        });
        return wrapper;
    },

    /**
     * Order picker suggestions by how important the place is, using the same
     * hierarchy as the map's label priorities (largest settlements first): an
     * exact name match first, then names starting with the text, then names
     * containing it; within each group by importance, then alphabetically.
     */
    rankSuggestions(text, ids) {
        const key = TravelRouting.normalize(text);
        const r = this.router;
        if (!this.searchNameCache) {
            // Normalized names by location id (the router's searchNames list is sorted by name)
            this.searchNameCache = new Map(r.searchNames.map(entry => [r.locations[entry.index].id, entry.name]));
        }
        const ranked = ids.map((lid, order) => {
            const name = this.searchNameCache.get(lid);
            const group = !key ? 2 : name === key ? 0 : name.startsWith(key) ? 1 : 2;
            return { lid, group, priority: this.locationPriority(lid), name, order };
        });
        ranked.sort((a, b) => a.group - b.group || b.priority - a.priority
            || a.name.localeCompare(b.name) || a.order - b.order);
        return ranked.map(entry => entry.lid);
    },

    /**
     * A travel location's importance on the map's own scale, from the same
     * getFeatureImportance (styling.js) the search bar uses: settlement size 6..1,
     * Karaks, wood elf and Tomb Cities with size-3 towns, other dwarf holds with
     * size 2, and 2.5 for POIs
     */
    locationPriority(lid) {
        if (!this.priorityCache) this.priorityCache = new Map();
        let priority = this.priorityCache.get(lid);
        if (priority !== undefined) return priority;
        const loc = this.router.location(lid);
        // The map feature fields the importance function reads, rebuilt from the travel data
        const type = loc.type || '';
        const fields = loc.category === 'poi' ? { featureType: 'poi' }
            : loc.region === 'Karaz Ankor' || /^(Karak|Kazad|Khazid|Grung)\b/.test(type)
                ? { featureType: 'dwarf', dwarfType: type.split(' ')[0] }
                : loc.region === 'Wood Elves' ? { featureType: 'woodelf' }
                    : loc.region === 'Nehekhara' ? { featureType: 'nehekhara', nehekharaType: type }
                        : { sizeCategory: loc.size };
        priority = typeof getFeatureImportance === 'function'
            ? getFeatureImportance({ get: (name) => fields[name] })
            : Number(loc.size) || 1;
        this.priorityCache.set(lid, priority);
        return priority;
    },

    /** Start and end chosen: find the routes */
    placesChanged() {
        if (this.state.start && this.state.end) {
            this.scheduleRun();
        }
    },

    // -- settings -------------------------------------------------------------------------

    buildSettings() {
        const r = this.router;
        const s = this.state;
        s.alternatives = r.defaultAlternatives;
        s.maxRatio = r.defaultMaxRatio;
        const modes = Object.keys(r.modeLabels).map(m =>
            `<option value="${m}"${m === s.mode ? ' selected' : ''}>${this.escapeHtml(this.capitalize(r.modeLabels[m]))}</option>`).join('');
        const costRows = r.costFields.map(field => `
            <label class="rf-cost-field">
                <span>${this.escapeHtml(r.costLabels[field] || field)}</span>
                <input type="number" min="0" step="0.05" data-cost="${field}" value="${r.costDefaults[field]}">
            </label>`).join('');
        this.settingsEl.innerHTML = `
            <div class="rf-setting-row">
                <label class="rf-setting rf-setting-mode"><span>Travel by</span><select class="rf-mode">${modes}</select></label>
            </div>
            <div class="rf-setting-row">
                <label class="rf-setting"><span>Alternatives</span><input type="number" class="rf-alternatives" min="0" max="5" step="1" value="${s.alternatives}"></label>
                <label class="rf-setting" title="Alternatives may cost at most this many times the shortest route"><span>Max cost ratio</span><input type="number" class="rf-max-ratio" min="1" max="5" step="0.1" value="${s.maxRatio}"></label>
            </div>
            <details class="rf-costs">
                <summary>Costs <span class="rf-hint">(weighted miles per mile, and extras)</span></summary>
                <div class="rf-cost-grid">${costRows}</div>
                <button type="button" class="rf-link-button rf-reset-costs">Reset costs</button>
            </details>`;

        this.settingsEl.querySelector('.rf-mode').addEventListener('change', (e) => {
            s.mode = e.target.value;
            this.settingsChanged();
        });
        this.settingsEl.querySelector('.rf-alternatives').addEventListener('change', (e) => {
            const value = Math.round(Number(e.target.value));
            s.alternatives = Number.isFinite(value) ? Math.min(5, Math.max(0, value)) : r.defaultAlternatives;
            e.target.value = s.alternatives;
            this.settingsChanged();
        });
        this.settingsEl.querySelector('.rf-max-ratio').addEventListener('change', (e) => {
            const value = Number(e.target.value);
            s.maxRatio = Number.isFinite(value) && value >= 1 ? value : r.defaultMaxRatio;
            e.target.value = s.maxRatio;
            this.settingsChanged();
        });
        this.settingsEl.querySelectorAll('[data-cost]').forEach((input) => {
            input.addEventListener('change', () => {
                const field = input.dataset.cost;
                const value = Number(input.value);
                if (input.value === '' || !Number.isFinite(value) || value < 0) {
                    input.value = s.costs[field] ?? r.costDefaults[field];
                    return;
                }
                if (value === r.costDefaults[field]) delete s.costs[field];
                else s.costs[field] = value;
                input.classList.toggle('rf-changed', field in s.costs);
                this.settingsChanged();
            });
        });
        this.settingsEl.querySelector('.rf-reset-costs').addEventListener('click', () => {
            s.costs = {};
            this.settingsEl.querySelectorAll('[data-cost]').forEach((input) => {
                input.value = r.costDefaults[input.dataset.cost];
                input.classList.remove('rf-changed');
            });
            this.settingsChanged();
        });
    },

    /** Settings changed: find the routes again if some are shown */
    settingsChanged() {
        if (this.result) {
            this.scheduleRun();
        }
    },

    scheduleRun() {
        clearTimeout(this.runTimer);
        this.runTimer = setTimeout(() => this.run(), 150);
    },

    // -- routing --------------------------------------------------------------------------

    async run() {
        clearTimeout(this.runTimer);
        let r;
        try {
            r = await this.ensureLoaded();
        } catch (error) {
            return;   // the panel already shows the loading error
        }
        const s = this.state;
        const missing = this.placesEl.querySelector('.rf-invalid');
        if (missing) {
            this.showMessage(`"${missing.value}" is not a place on ${r.modeLabels[s.mode]}. Pick one from the list.`);
            return;
        }
        if (!s.start || !s.end) {
            this.showMessage('Choose where to start and where to go.');
            return;
        }
        const stops = s.stops.filter(Boolean);
        if (stops.length !== s.stops.length) {
            s.stops = stops;
            this.renderPlaces();
        }
        const model = r.costModel(s.costs);
        const started = performance.now();
        let routes;
        try {
            routes = r.routes(s.start, s.end, { mode: s.mode, stops, alternatives: s.alternatives, maxRatio: s.maxRatio, model });
        } catch (error) {
            if (error.name !== 'RouteError') throw error;
            this.result = null;
            this.removeLayer();
            this.resultsEl.innerHTML = '';
            this.showMessage(error.message);
            return;
        }
        const ms = performance.now() - started;
        console.log(`Route finder: ${routes.length} route(s) in ${ms.toFixed(0)} ms`);
        this.showMessage('');
        this.result = { routes, model, mode: s.mode, start: s.start, end: s.end, stops, ms };
        this.selected = 0;
        this.renderResults();
        await this.draw(true);
    },

    clear() {
        const s = this.state;
        s.start = null;
        s.end = null;
        s.stops = [];
        this.result = null;
        this.resultsEl.innerHTML = '';
        this.showMessage('');
        this.removeLayer();
        if (this.router) this.renderPlaces();
    },

    // -- results --------------------------------------------------------------------------

    formatDistance(miles) {
        const units = window.getCurrentUnits ? window.getCurrentUnits() : 'miles';
        return units === 'kilometers'
            ? `${(miles * this.kmPerMile).toFixed(1)} km`
            : `${TravelRouting.formatFixed1(miles)} mi`;
    },

    formatCost(weighted) {
        return TravelRouting.formatFixed1(weighted);
    },

    renderResults() {
        if (!this.result || !this.router) {
            return;
        }
        const r = this.router;
        const { routes, model, ms } = this.result;
        const f1 = TravelRouting.formatFixed1;
        const html = [`<div class="rf-summary">${routes.length === 1 ? '1 route' : `${routes.length} routes`}, `
            + `ordered by cost <span class="rf-hint" title="Weighted miles: miles multiplied by the cost factors (cheaper downstream and on highways, dearer upstream and on paths), plus fixed costs for changes and ferries. They are a cost, not a distance.">(weighted miles) ⓘ</span></div>`];
        routes.forEach((route, k) => {
            const color = this.routeColors[k % this.routeColors.length];
            const title = k === 0 ? 'shortest' : `+${f1(route.weighted - routes[0].weighted)} cost`;
            html.push(`<div class="rf-route${k === this.selected ? ' selected' : ''}" data-route="${k}" tabindex="0">
                <div class="rf-route-head">
                    <span class="rf-swatch" style="background:${color}"></span>
                    <span class="rf-route-name">Route ${k + 1}</span>
                    <span class="rf-route-tag">${title}</span>
                    <span class="rf-route-distance">${this.formatDistance(route.miles)}</span>
                </div>
                <div class="rf-route-cost">Cost: ${this.formatCost(route.weighted)} weighted miles</div>
                <div class="rf-chain">${this.escapeHtml(r.chain(route))}</div>
                <details class="rf-directions"${k === this.selected ? ' open' : ''}>
                    <summary>Directions</summary>
                    <ol class="rf-legs">${this.legsHtml(route, model)}</ol>
                </details>
            </div>`);
        });
        html.push(`<div class="rf-footer">
            <button type="button" class="rf-link-button rf-copy">Copy directions as text</button>
            <span class="rf-timing">Found in ${ms.toFixed(0)} ms${this.timings.loadMs ? ` · data loaded in ${(this.timings.loadMs / 1000).toFixed(1)} s` : ''}</span>
        </div>`);
        this.resultsEl.innerHTML = html.join('');

        this.resultsEl.querySelectorAll('.rf-route').forEach((el) => {
            const select = (e) => {
                if (e.target.closest('summary, details[open] .rf-legs')) return;
                this.selectRoute(Number(el.dataset.route));
            };
            el.addEventListener('click', select);
            el.addEventListener('keydown', (e) => {
                if (e.key === 'Enter' && e.target === el) this.selectRoute(Number(el.dataset.route));
            });
        });
        this.resultsEl.querySelector('.rf-copy').addEventListener('click', (e) => this.copyDirections(e.target));
    },

    legsHtml(route, model) {
        const r = this.router;
        const items = [];
        let n = 0, stop = 0;
        route.legs.forEach((leg, i) => {
            const info = r.legInfo(route, i, model);
            if (leg.kind === 'stop') {
                stop += 1;
                items.push(`<li class="rf-leg rf-leg-stop"><span class="rf-dot rf-dot-stop">${stop}</span>Stop ${stop}: ${this.escapeHtml(info.text)}</li>`);
                return;
            }
            if (leg.kind === 'transfer' || leg.kind === 'mode') {
                const walk = leg.miles >= 0.05 ? `, ${this.formatDistance(leg.miles)} between them` : '';
                const text = leg.kind === 'transfer'
                    ? `Change rivers at ${this.escapeHtml(info.text)}${walk}`
                    : `${info.toRoad ? 'Leave the river and take the road' : 'Leave the road and take a boat'} at ${this.escapeHtml(info.text)}${walk} `
                        + `<span class="rf-leg-cost">(cost ${this.formatCost(leg.weighted)})</span>`;
                items.push(`<li class="rf-leg rf-leg-change">${leg.kind === 'mode' ? '<span class="rf-square"></span>' : ''}${text}</li>`);
                return;
            }
            n += 1;
            const amounts = `<span class="rf-leg-amounts">${this.formatDistance(leg.miles)} <span class="rf-leg-cost">(cost ${this.formatCost(leg.weighted)})</span></span>`;
            if (leg.kind === 'ferry') {
                items.push(`<li class="rf-leg rf-leg-ferry"><span class="rf-leg-number">${n}.</span>
                    <div class="rf-leg-main"><div class="rf-leg-title">${this.escapeHtml(info.title)} ${amounts}</div></div></li>`);
                return;
            }
            const passes = info.passes.length
                ? `<details class="rf-passes"><summary>Passes ${info.passes.length} place${info.passes.length === 1 ? '' : 's'}</summary>
                    <div class="rf-passes-list">${info.passes.map(p => this.escapeHtml(p)).join(', ')}</div></details>`
                : '';
            items.push(`<li class="rf-leg rf-leg-${leg.kind}"><span class="rf-leg-number">${n}.</span>
                <div class="rf-leg-main">
                    <div class="rf-leg-title"><span class="rf-leg-kind rf-leg-kind-${leg.kind}" title="${leg.kind === 'river' ? 'By river' : 'By road'}"></span>${this.escapeHtml(info.title)}, ${this.escapeHtml(info.travelText)} ${amounts}</div>
                    <div class="rf-leg-places">from ${this.escapeHtml(info.fromPlace)} to ${this.escapeHtml(info.toPlace)}</div>
                    ${passes}
                </div></li>`);
        });
        return items.join('');
    },

    selectRoute(k) {
        if (!this.result || k === this.selected) return;
        this.selected = k;
        this.resultsEl.querySelectorAll('.rf-route').forEach((el) => {
            const on = Number(el.dataset.route) === k;
            el.classList.toggle('selected', on);
            if (on) el.querySelector('.rf-directions').open = true;
        });
        if (this.layer) this.layer.changed();
    },

    copyDirections(button) {
        const { routes, model, mode, start, end, stops } = this.result;
        const text = this.router.describe(routes, start, end, model, mode, stops);
        const done = (ok) => {
            const original = 'Copy directions as text';
            button.textContent = ok ? 'Copied' : 'Could not copy';
            setTimeout(() => { button.textContent = original; }, 1500);
        };
        if (navigator.clipboard && navigator.clipboard.writeText) {
            navigator.clipboard.writeText(text).then(() => done(true), () => done(false));
        } else {
            done(false);
        }
    },

    // -- map drawing ----------------------------------------------------------------------

    async draw(fit) {
        const result = this.result;
        if (!result) return;
        await this.geometryLoading;
        if (result !== this.result) return;   // a newer search replaced it while the geometry loaded
        const r = this.router;
        const features = [];
        result.routes.forEach((route, k) => {
            for (const leg of route.legs) {
                if (leg.kind === 'stop') continue;
                const points = r.legPoints(leg);
                if (points.length >= 2) {
                    features.push(new ol.Feature({ geometry: new ol.geom.LineString(points), routeIndex: k, legKind: leg.kind }));
                }
                if (leg.kind === 'mode') {
                    const loc = r.locations[r.nodeLocation[leg.steps[leg.steps.length - 1].start]];
                    features.push(new ol.Feature({ geometry: new ol.geom.Point([loc.lon, loc.lat]), routeIndex: k, marker: 'change' }));
                }
            }
        });
        const placeMarker = (lid, marker, number) => {
            const loc = r.location(lid);
            features.push(new ol.Feature({ geometry: new ol.geom.Point([loc.lon, loc.lat]), marker, number }));
        };
        placeMarker(result.start, 'start');
        result.stops.forEach((lid, i) => placeMarker(lid, 'stop', i + 1));
        placeMarker(result.end, 'end');

        this.removeLayer();
        this.styleCache = new Map();
        this.layer = new ol.layer.Vector({
            source: new ol.source.Vector({ features }),
            style: (feature) => this.styleFor(feature),
            updateWhileAnimating: true,
            updateWhileInteracting: true
        });
        // Above the base map, rivers and region labels; below the place markers and labels
        const layers = this.map.getLayers();
        const riverLayer = mapManager.getRiverLayer && mapManager.getRiverLayer();
        const at = riverLayer ? layers.getArray().indexOf(riverLayer) + 1 : 1;
        layers.insertAt(Math.max(1, at), this.layer);

        if (fit) {
            this.fitRoutes();
        }
    },

    fitRoutes() {
        const extent = this.layer.getSource().getExtent();
        if (!extent || !Number.isFinite(extent[0])) return;
        const panelRect = this.panel.getBoundingClientRect();
        const mobile = this.mobileQuery.matches;
        const padding = mobile
            ? [90, 30, Math.min(panelRect.height, window.innerHeight * 0.7) + 30, 30]
            : [70, (this.panel.classList.contains('open') ? panelRect.width + 70 : 60), 70, 70];
        this.map.getView().fit(extent, { padding, minResolution: this.fitMinResolution, duration: 800 });
    },

    removeLayer() {
        if (this.layer) {
            this.map.removeLayer(this.layer);
            this.layer = null;
        }
    },

    styleFor(feature) {
        const marker = feature.get('marker');
        const k = feature.get('routeIndex');
        const selected = k === this.selected;
        const key = marker === 'stop' ? `stop-${feature.get('number')}`
            : marker ? `${marker}-${marker === 'change' ? `${k}-${selected}` : ''}`
                : `line-${k}-${feature.get('legKind')}-${selected}`;
        if (this.styleCache.has(key)) return this.styleCache.get(key);
        let style;
        if (marker === 'start' || marker === 'end') {
            style = new ol.style.Style({
                image: new ol.style.Circle({
                    radius: 7,
                    fill: new ol.style.Fill({ color: marker === 'start' ? '#2a9d3a' : '#222' }),
                    stroke: new ol.style.Stroke({ color: '#fff', width: 2.5 })
                }),
                zIndex: 1000
            });
        } else if (marker === 'stop') {
            style = new ol.style.Style({
                image: new ol.style.Circle({
                    radius: 9,
                    fill: new ol.style.Fill({ color: '#fff' }),
                    stroke: new ol.style.Stroke({ color: '#222', width: 2 })
                }),
                text: new ol.style.Text({
                    text: String(feature.get('number')),
                    font: 'bold 11px Arial, sans-serif',
                    fill: new ol.style.Fill({ color: '#222' })
                }),
                zIndex: 1000
            });
        } else if (marker === 'change') {
            const color = this.routeColors[k % this.routeColors.length];
            style = new ol.style.Style({
                image: new ol.style.RegularShape({
                    points: 4,
                    radius: selected ? 6 : 4.5,
                    angle: Math.PI / 4,
                    fill: new ol.style.Fill({ color }),
                    stroke: new ol.style.Stroke({ color: '#fff', width: 1.5 })
                }),
                zIndex: selected ? 900 : 800 - k
            });
        } else {
            // Lines: river legs solid, road legs dashed, ferry legs dotted; the selected route
            // (by default the best one) on top, then the others best first
            const kind = feature.get('legKind');
            const color = this.routeColors[k % this.routeColors.length];
            const width = selected ? 4.5 : 3;
            const zIndex = selected ? 500 : 400 - k * 2;
            const lineDash = kind === 'road' ? [10, 7] : kind === 'ferry' ? [0.1, 7] : undefined;
            style = [
                new ol.style.Style({
                    stroke: new ol.style.Stroke({ color: selected ? 'rgba(255,255,255,0.95)' : 'rgba(255,255,255,0.7)', width: width + 3.5, lineCap: 'round', lineJoin: 'round' }),
                    zIndex
                }),
                new ol.style.Style({
                    stroke: new ol.style.Stroke({
                        color: selected ? color : this.withAlpha(color, 0.7),
                        width: kind === 'ferry' ? width + 1.5 : width,
                        lineDash,
                        lineCap: kind === 'ferry' ? 'round' : 'butt',
                        lineJoin: 'round'
                    }),
                    zIndex: zIndex + 1
                })
            ];
        }
        this.styleCache.set(key, style);
        return style;
    },

    withAlpha(hex, alpha) {
        const n = parseInt(hex.slice(1), 16);
        return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${alpha})`;
    },

    // -- cards -----------------------------------------------------------------------------

    /**
     * Add route buttons to settlement and POI cards. Installed before MobileCardSheet
     * wraps showSettlementPopup, so the buttons also land in the mobile sheet.
     */
    installCardHook() {
        const ui = window.uiControls;
        const original = ui.showSettlementPopup.bind(ui);
        ui.showSettlementPopup = (feature, coordinate) => {
            original(feature, coordinate);
            try {
                this.addCardActions(feature, ui.popupElement);
            } catch (error) {
                console.error('Route finder: could not add card buttons', error);
            }
        };
    },

    addCardActions(feature, element) {
        const geometry = feature.getGeometry();
        if (this.noCardTypes.has(feature.get('featureType')) || !geometry || geometry.getType() !== 'Point') return;
        const card = element.querySelector('.settlement-popup');
        if (!card) return;

        // On narrow screens the card sheet and the panel share the bottom of the screen
        if (this.mobileQuery.matches && this.panel.classList.contains('open')) {
            this.panel.classList.add('collapsed');
        }

        const box = document.createElement('div');
        box.className = 'rf-card-actions';
        if (this.router && !this.locationFor(feature)) {
            box.innerHTML = '<span class="rf-card-note">Not on any river or road, so the route finder can\'t reach it.</span>';
            card.appendChild(box);
            return;
        }
        const roles = [['start', 'Route from here'], ['end', 'Route to here'], ['stop', 'Add as stop']];
        for (const [role, text] of roles) {
            const b = document.createElement('button');
            b.type = 'button';
            b.className = 'rf-card-button';
            b.textContent = text;
            b.addEventListener('click', (e) => {
                e.stopPropagation();
                this.useFeature(feature, role);
            });
            box.appendChild(b);
        }
        card.appendChild(box);
    },

    /** The travel data's location id for a map feature: same name, nearest position */
    locationFor(feature) {
        const candidates = this.byName.get(feature.get('name')) || [];
        const [x, y] = feature.getGeometry().getCoordinates();
        let best = null;
        for (const loc of candidates) {
            const d = Math.hypot(loc.lon - x, loc.lat - y);
            if (d <= this.matchDistance && (!best || d < best.d)) best = { d, id: loc.id };
        }
        return best ? best.id : null;
    },

    async useFeature(feature, role) {
        this.open();
        let r;
        try {
            r = await this.ensureLoaded();
        } catch (error) {
            return;
        }
        window.uiControls.hidePopup();
        const lid = this.locationFor(feature);
        if (!lid) {
            this.showMessage(`${feature.get('name')} is not on any river or road, so the route finder can't reach it.`);
            return;
        }
        const s = this.state;
        if (role === 'start') {
            s.start = lid;
        } else if (role === 'end') {
            s.end = lid;
        } else {
            const empty = s.stops.indexOf(null);
            if (empty >= 0) {
                s.stops[empty] = lid;
            } else if (s.stops.length >= r.maxStops) {
                this.showMessage(`At most ${r.maxStops} stops.`);
                return;
            } else {
                s.stops.push(lid);
            }
        }
        this.showMessage('');
        this.renderPlaces();
        this.placesChanged();
    },

    // -- helpers ---------------------------------------------------------------------------

    capitalize(text) {
        return text.charAt(0).toUpperCase() + text.slice(1);
    },

    escapeHtml(text) {
        return String(text ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    },

    injectStyles() {
        const style = document.createElement('style');
        style.textContent = `
            .route-finder-panel {
                position: fixed;
                top: 10px;
                right: 56px;
                width: 380px;
                max-height: calc(100vh - 50px);
                z-index: 10000;
                display: none;
                flex-direction: column;
                background: #fff;
                border-radius: 6px;
                box-shadow: 0 4px 16px rgba(0, 0, 0, 0.25);
                font-family: 'Lucida Grande', Geneva, Arial, Verdana, sans-serif;
                font-size: 13px;
                color: #222;
            }
            .route-finder-panel.open { display: flex; }
            .route-finder-panel.collapsed .rf-body { display: none; }
            .route-finder-panel:not(.loaded) .rf-form { display: none; }
            .rf-header {
                display: flex;
                align-items: center;
                justify-content: space-between;
                padding: 8px 8px 8px 12px;
                border-bottom: 1px solid #e3e3e3;
                cursor: default;
            }
            .route-finder-panel.collapsed .rf-header { border-bottom: none; cursor: pointer; }
            .rf-title { font-weight: bold; font-size: 14px; }
            .rf-beta {
                margin-left: 6px; padding: 1px 6px; border-radius: 3px;
                background: #b8860b; color: #fff; font-size: 10px; letter-spacing: 0.06em; vertical-align: 1px;
            }
            .rf-header-buttons { display: flex; gap: 2px; }
            .rf-icon-button {
                width: 26px; height: 26px; border: none; border-radius: 4px; background: transparent;
                font-size: 16px; line-height: 26px; color: #444; cursor: pointer; padding: 0;
            }
            .rf-icon-button:hover:not(:disabled) { background: rgba(0, 0, 0, 0.07); }
            .rf-icon-button:disabled { opacity: 0.3; cursor: default; }
            .rf-body { flex: 1 1 auto; min-height: 0; overflow-y: auto; padding: 10px 12px 12px; overscroll-behavior: contain; }
            .rf-status, .rf-message { display: none; margin: 4px 0 8px; padding: 8px 10px; border-radius: 4px; background: #f3f5f8; color: #333; }
            .rf-status.rf-error, .rf-message.rf-error { background: #fdecea; color: #8a1c13; }
            .rf-picker { margin-bottom: 6px; }
            .rf-picker-row { display: flex; align-items: center; gap: 6px; }
            .rf-picker-label { flex: 0 0 64px; display: flex; align-items: center; gap: 5px; font-size: 12px; color: #555; }
            .rf-picker-input {
                flex: 1 1 auto; min-width: 0; padding: 6px 8px; border: 1px solid #ccc; border-radius: 4px;
                font: inherit; font-size: 13px;
            }
            .rf-picker-input:focus { outline: none; border-color: #1f5fbf; box-shadow: 0 0 0 2px rgba(31, 95, 191, 0.15); }
            .rf-picker-input.rf-invalid { border-color: #d62828; }
            .rf-picker-buttons { display: flex; }
            .rf-suggestions {
                display: none; list-style: none; margin: 2px 0 0 70px; padding: 2px 0; max-height: 220px; overflow-y: auto;
                border: 1px solid #ddd; border-radius: 4px; background: #fff; box-shadow: 0 2px 8px rgba(0, 0, 0, 0.12);
            }
            .rf-suggestions li { padding: 5px 8px; cursor: pointer; }
            .rf-suggestions li.active, .rf-suggestions li[data-index]:hover { background: #eaf1fb; }
            .rf-suggestions li.rf-no-match { color: #888; cursor: default; }
            .rf-dot {
                display: inline-flex; align-items: center; justify-content: center; flex: 0 0 auto;
                width: 12px; height: 12px; border-radius: 50%; border: 2px solid #fff; box-shadow: 0 0 0 1px #bbb;
            }
            .rf-dot-start { background: #2a9d3a; }
            .rf-dot-end { background: #222; }
            .rf-dot-stop {
                width: 16px; height: 16px; background: #fff; border: 2px solid #222; box-shadow: none;
                font-size: 10px; font-weight: bold; color: #222; line-height: 1;
            }
            .rf-place-tools { display: flex; justify-content: space-between; margin: 2px 0 8px 70px; }
            .rf-link-button {
                border: none; background: none; padding: 2px 0; color: #1f5fbf; font: inherit; font-size: 12px; cursor: pointer;
            }
            .rf-link-button:hover:not(:disabled) { text-decoration: underline; }
            .rf-link-button:disabled { color: #aaa; cursor: default; }
            .rf-settings { border-top: 1px solid #eee; padding-top: 8px; }
            .rf-setting-row { display: flex; gap: 10px; margin-bottom: 6px; }
            .rf-setting { display: flex; align-items: center; gap: 6px; font-size: 12px; color: #555; }
            .rf-setting-mode { flex: 1; }
            .rf-setting select { flex: 1; padding: 4px 6px; font: inherit; font-size: 13px; }
            .rf-setting input { width: 56px; padding: 4px 6px; font: inherit; font-size: 13px; }
            .rf-costs { margin: 4px 0 6px; }
            .rf-costs summary { cursor: pointer; font-size: 12px; color: #333; }
            .rf-cost-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 4px 10px; margin: 6px 0; }
            .rf-cost-field { display: flex; align-items: center; justify-content: space-between; gap: 4px; font-size: 11px; color: #555; }
            .rf-cost-field input { width: 54px; padding: 3px 4px; font: inherit; font-size: 12px; }
            .rf-cost-field input.rf-changed { border-color: #b8860b; background: #fff8e6; }
            .rf-hint { color: #888; font-size: 11px; font-weight: normal; }
            .rf-actions { display: flex; gap: 8px; margin: 8px 0 4px; }
            .rf-button {
                padding: 6px 14px; border: 1px solid #ccc; border-radius: 4px; background: #fff; font: inherit; font-size: 13px; cursor: pointer;
            }
            .rf-button:hover { background: #f4f4f4; }
            .rf-primary { background: #1f5fbf; border-color: #1f5fbf; color: #fff; }
            .rf-primary:hover { background: #194f9f; }
            .rf-results { margin-top: 6px; }
            .rf-summary { margin: 6px 0; font-size: 12px; color: #555; }
            .rf-route { border: 1px solid #e3e3e3; border-radius: 6px; padding: 8px 10px; margin-bottom: 8px; cursor: pointer; }
            .rf-route:hover { border-color: #c8c8c8; }
            .rf-route.selected { border-color: #888; box-shadow: 0 1px 4px rgba(0, 0, 0, 0.12); }
            .rf-route-head { display: flex; align-items: center; gap: 6px; }
            .rf-swatch { width: 18px; height: 5px; border-radius: 2px; flex: 0 0 auto; }
            .rf-route-name { font-weight: bold; }
            .rf-route-tag { color: #777; font-size: 12px; }
            .rf-route-distance { margin-left: auto; font-weight: bold; }
            .rf-route-cost { color: #666; font-size: 12px; margin-top: 2px; }
            .rf-chain { margin-top: 4px; font-size: 12px; color: #333; line-height: 1.4; }
            .rf-directions { margin-top: 6px; }
            .rf-directions > summary { cursor: pointer; font-size: 12px; color: #1f5fbf; }
            .rf-legs { list-style: none; margin: 6px 0 0; padding: 0; cursor: auto; }
            .rf-leg { display: flex; gap: 6px; padding: 4px 0; border-top: 1px solid #f0f0f0; line-height: 1.4; }
            .rf-leg-number { flex: 0 0 18px; color: #777; text-align: right; }
            .rf-leg-main { flex: 1; min-width: 0; }
            .rf-leg-title { font-weight: 600; }
            .rf-leg-amounts { font-weight: normal; color: #333; white-space: nowrap; }
            .rf-leg-cost { color: #888; font-size: 11px; }
            .rf-leg-places { color: #555; font-size: 12px; }
            .rf-leg-change, .rf-leg-stop { color: #555; font-size: 12px; padding-left: 24px; align-items: center; }
            .rf-leg-stop { font-weight: bold; color: #222; padding-left: 0; }
            .rf-leg-kind { display: inline-block; width: 16px; height: 0; margin-right: 5px; vertical-align: middle; border-top: 3px solid #666; }
            .rf-leg-kind-road { border-top-style: dashed; }
            .rf-square { display: inline-block; width: 7px; height: 7px; background: #666; transform: rotate(45deg); margin-right: 4px; flex: 0 0 auto; }
            .rf-passes summary { cursor: pointer; font-size: 12px; color: #1f5fbf; }
            .rf-passes-list { font-size: 12px; color: #555; margin-top: 2px; }
            .rf-footer { display: flex; justify-content: space-between; align-items: center; gap: 8px; flex-wrap: wrap; margin-top: 4px; }
            .rf-timing { color: #999; font-size: 11px; }
            .rf-card-actions { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 10px; padding-top: 8px; border-top: 1px solid #eee; }
            .rf-card-button {
                padding: 4px 9px; border: 1px solid #c9d6ea; border-radius: 4px; background: #f3f7fd; color: #1f5fbf;
                font: inherit; font-size: 12px; cursor: pointer;
            }
            .rf-card-button:hover { background: #e4edfa; }
            .rf-card-note { font-size: 12px; color: #888; }
            #route-finder-button.active { background: rgba(24, 19, 150, 0.9); color: #fff; }

            @media (max-width: 768px) {
                .route-finder-panel {
                    top: auto; left: 0; right: 0; bottom: 0; width: auto; max-height: 65vh;
                    border-radius: 12px 12px 0 0; z-index: 10002;
                    padding-bottom: env(safe-area-inset-bottom);
                }
                /* Minimised, the panel's header bar goes under the card sheet (z-index 10001) */
                .route-finder-panel.collapsed { z-index: 10000; }
                .rf-header { padding: 10px 10px 10px 14px; }
                .rf-icon-button { width: 34px; height: 34px; line-height: 34px; font-size: 20px; }
                .rf-picker-input { font-size: 16px; }   /* stops iOS zooming in on focus */
                .rf-setting select, .rf-setting input, .rf-cost-field input { font-size: 16px; }
                .rf-cost-grid { grid-template-columns: 1fr; }
            }
        `;
        document.head.appendChild(style);
    }
};
