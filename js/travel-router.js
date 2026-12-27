/**
 * Route finder core for Old World Atlas: routes by river, road and ferry.
 *
 * A port of scripts/atlas_v2/travel_routing.py in oldworldatlas-tools (the
 * reference router and the authority on behaviour), reading the web export in
 * data/travel/ (format: data/travel/TRAVEL_WEB_SCHEMA.md). It follows the
 * reference closely - same structure, same order of operations - so that it
 * gives the same routes, edge sequences and descriptions
 * (data/travel/travel_test_routes.json; test/route-finder-parity.html).
 *
 * No DOM or OpenLayers code: it runs in the browser (global TravelRouting) and
 * in Node (module.exports).
 *
 *   const router = new TravelRouting.TravelRouter(graphJson, geometryJson);
 *   const model = router.costModel({ highway: 0.6 });
 *   const routes = router.routes(startId, endId, { mode: 'both', stops: [], alternatives: 2, maxRatio: 1.5, model });
 *   router.describe(routes, startId, endId, model, 'both', []);
 *   router.routePoints(routes[0]);   // needs the geometry (setGeometry)
 */
(function (root) {
    'use strict';

    // The routing rules this port implements (the data's routing_rules_version)
    const ROUTING_RULES_VERSION = 1;

    const DOWNSTREAM = 'downstream', UPSTREAM = 'upstream', STILL = 'still';
    const HIGHWAY = 'highway', ROAD = 'road', PATH = 'path';
    const TRANSFER = 'transfer', LINK = 'link', MODE = 'mode change', FERRY = 'ferry', STOP = 'stop';
    const OPPOSITE = { [DOWNSTREAM]: UPSTREAM, [UPSTREAM]: DOWNSTREAM };

    class RouteError extends Error {
        constructor(message) {
            super(message);
            this.name = 'RouteError';
        }
    }

    /** Python normalize(): NFKD, strip combining marks, casefold, trim */
    function normalize(text) {
        return (text || '').normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().replace(/ß/g, 'ss').trim();
    }

    /**
     * Python f"{x:.1f}". Both round the exact binary value, but at an exact half
     * (only odd multiples of 0.25 can be one) Python rounds to even and
     * toFixed rounds up.
     */
    function formatFixed1(x) {
        const quarters = x * 4;
        if (Number.isInteger(quarters) && quarters % 2 !== 0) {
            let n = Math.floor(x * 10);
            if (n % 2 !== 0) {
                n += 1;
            }
            return (n / 10).toFixed(1);
        }
        return x.toFixed(1);
    }

    /** Python f"{x:g}" (6 significant digits, trailing zeros dropped) */
    function formatG(x) {
        if (x === 0) {
            return Object.is(x, -0) ? '-0' : '0';
        }
        if (!Number.isFinite(x)) {
            return Number.isNaN(x) ? 'nan' : (x > 0 ? 'inf' : '-inf');
        }
        const [mantissa, exponentText] = x.toExponential(5).split('e');
        const exponent = Number(exponentText);
        if (exponent < -4 || exponent >= 6) {
            const m = mantissa.includes('.') ? mantissa.replace(/\.?0+$/, '') : mantissa;
            return `${m}e${exponent < 0 ? '-' : '+'}${String(Math.abs(exponent)).padStart(2, '0')}`;
        }
        return String(Number(x.toPrecision(6)));
    }

    /**
     * Python sum() of floats. Since Python 3.12 it uses Neumaier's compensated
     * summation, which can differ from plain adding in the last bit (and so in a
     * rounded "58.9" vs "58.8"). The reference sums miles and weighted miles this way.
     */
    function pySum(values) {
        let total = 0.0, c = 0.0;
        for (const x of values) {
            const t = total + x;
            if (Math.abs(total) >= Math.abs(x)) {
                c += (total - t) + x;
            } else {
                c += (x - t) + total;
            }
            total = t;
        }
        if (c && Number.isFinite(c)) {
            total += c;
        }
        return total;
    }

    /** Weighted miles per mile for each kind of travel (Python CostModel) */
    class CostModel {
        constructor(defaults, overrides = {}) {
            this.name = 'default';
            Object.assign(this, defaults, overrides);
        }

        factor(travel) {
            switch (travel) {
                case DOWNSTREAM: return this.downstream;
                case UPSTREAM: return this.upstream;
                case STILL: return this.still;
                case HIGHWAY: return this.highway;
                case ROAD: return this.road;
                case PATH: return this.path;
                case TRANSFER: return this.overland;
                case LINK: return this.in_town;
                case MODE: return this.in_town;
                case FERRY: return this.ferry;
                case STOP: return 0.0;
                default: throw new Error(`unknown travel ${travel}`);
            }
        }

        extra(travel) {
            switch (travel) {
                case TRANSFER: return this.transfer;
                case MODE: return this.mode_change;
                case FERRY: return this.ferry_fee;
                default: return 0.0;
            }
        }

        describe(mode = 'both') {
            const g = formatG;
            const parts = [];
            if (mode === 'both' || mode === 'river') {
                parts.push(`downstream x${g(this.downstream)}, upstream x${g(this.upstream)}, `
                    + `canal / flow unknown x${g(this.still)}, changing rivers x${g(this.overland)}`
                    + (this.transfer ? ` +${g(this.transfer)}` : ''));
            }
            if (mode === 'both' || mode === 'road') {
                parts.push(`highway x${g(this.highway)}, road x${g(this.road)}, path x${g(this.path)}, `
                    + `through a town x${g(this.in_town)}, ferry x${g(this.ferry)} +${g(this.ferry_fee)}`);
            }
            if (mode === 'both') {
                parts.push(`river <-> road +${g(this.mode_change)}`);
            }
            return parts.join('; ');
        }
    }

    /** Binary min-heap of (cost, state), ordered like Python heapq on (cost, state) tuples */
    class StateHeap {
        constructor() {
            this.costs = [];
            this.states = [];
        }

        get size() {
            return this.costs.length;
        }

        less(i, j) {
            const a = this.costs[i], b = this.costs[j];
            return a < b || (a === b && this.states[i] < this.states[j]);
        }

        swap(i, j) {
            const c = this.costs[i]; this.costs[i] = this.costs[j]; this.costs[j] = c;
            const s = this.states[i]; this.states[i] = this.states[j]; this.states[j] = s;
        }

        push(cost, state) {
            this.costs.push(cost);
            this.states.push(state);
            let i = this.costs.length - 1;
            while (i > 0) {
                const parent = (i - 1) >> 1;
                if (!this.less(i, parent)) {
                    break;
                }
                this.swap(i, parent);
                i = parent;
            }
        }

        /** Remove the smallest entry; read it from popCost / popState */
        pop() {
            this.popCost = this.costs[0];
            this.popState = this.states[0];
            const lastCost = this.costs.pop();
            const lastState = this.states.pop();
            const n = this.costs.length;
            if (n === 0) {
                return;
            }
            this.costs[0] = lastCost;
            this.states[0] = lastState;
            let i = 0;
            for (;;) {
                const l = 2 * i + 1, r = l + 1;
                let smallest = i;
                if (l < n && this.less(l, smallest)) smallest = l;
                if (r < n && this.less(r, smallest)) smallest = r;
                if (smallest === i) {
                    break;
                }
                this.swap(i, smallest);
                i = smallest;
            }
        }
    }

    function step(start, end, edge, travel) {
        return { start, end, edge, travel };
    }

    function newLeg(kind, steps, fields = {}) {
        return {
            kind,                 // river / road / transfer / mode / ferry / stop
            steps,
            key: null,            // river identity, or road identity / "~<class>" for unnamed roads
            name: '',
            tier: null,
            roadClass: null,
            travel: STILL,
            canal: false,
            miles: 0.0,
            weighted: 0.0,
            passes: [],           // location ids passed (not stopped at)
            ...fields,
            get start() { return this.steps[0].start; },
            get end() { return this.steps[this.steps.length - 1].end; }
        };
    }

    class TravelRouter {
        /**
         * @param {Object} graph - travel_graph_web.json
         * @param {Object} [geometry] - travel_geometry_web.json (only needed to draw routes)
         */
        constructor(graph, geometry = null) {
            if (graph.routing_rules_version !== ROUTING_RULES_VERSION) {
                console.warn(`Travel data uses routing rules v${graph.routing_rules_version}; `
                    + `this route finder implements v${ROUTING_RULES_VERSION}. Routes may differ from the reference.`);
            }
            const en = graph.enums;
            this.meta = graph;
            this.modes = graph.modes;
            this.modeLabels = graph.mode_labels;
            this.maxStops = graph.max_stops;
            this.costDefaults = graph.cost_defaults;
            this.costFields = graph.cost_fields;
            this.costLabels = graph.cost_labels;
            const routing = graph.routing;
            this.altMinNewFraction = routing.alt_min_new_fraction;
            this.altMinNewMiles = routing.alt_min_new_miles;
            this.altMaxCandidates = routing.alt_max_candidates;
            this.nearPlaceDistance = routing.near_place_distance;
            this.defaultAlternatives = routing.default_alternatives;
            this.defaultMaxRatio = routing.default_max_ratio;
            this.networks = en.network;

            // Travel codes; STOP is added after the data's own
            this.travelNames = [...en.travel, STOP];
            this.travelCode = new Map(this.travelNames.map((t, i) => [t, i]));
            this.oppositeCode = Uint8Array.from(this.travelNames, t => this.travelCode.get(OPPOSITE[t] || t));

            // Nodes
            const n = graph.nodes;
            const size = n.id.length;
            this.nodeCount = size;
            this.nodeId = n.id;
            this.nodeLon = n.lon;
            this.nodeLat = n.lat;
            this.nodeKind = n.kind.map(c => en.node_kind[c]);
            this.nodeNetwork = n.network.map(c => en.network[c]);
            this.nodeLocation = Int32Array.from(n.location);
            this.nodeBank = n.bank.map(c => (c >= 0 ? en.bank[c] : null));
            this.index = new Map(n.id.map((id, i) => [id, i]));

            // Ways, ferries, locations
            this.ways = graph.ways;
            this.wayNames = new Map(graph.ways.map(w => [w.key, w.label]));
            this.roadNamed = new Map(graph.ways.filter(w => w.kind === 'road').map(w => [w.key, !!w.road_named]));
            this.ferries = graph.ferries;
            this.locations = graph.locations;
            this.locationIndex = new Map(graph.locations.map((loc, i) => [loc.id, i]));

            // Edges
            const e = graph.edges;
            const edgeCount = e.from.length;
            this.edgeCount = edgeCount;
            this.edgeFrom = Int32Array.from(e.from);
            this.edgeTo = Int32Array.from(e.to);
            this.edgeType = e.type.map(c => en.edge_type[c]);
            this.edgeNetCode = Uint8Array.from(e.network);
            this.edgeNetwork = e.network.map(c => en.network[c]);
            this.edgeMiles = Float64Array.from(e.miles);
            this.edgeLength = e.length;
            this.edgeWay = Int32Array.from(e.way);
            this.edgeTier = e.tier;
            this.edgeClass = e.class.map(c => (c >= 0 ? en.road_class[c] : null));
            this.edgeFerry = Int32Array.from(e.ferry);
            // The river or road identity of an edge (not for ferries, which are not ways)
            this.edgeWayKey = Array.from(this.edgeWay, w => (w >= 0 ? graph.ways[w].key : null));
            // An edge's name as the reference graph has it: the way label if the way is named
            this.edgeName = Array.from(this.edgeWay, w => (w >= 0 && graph.ways[w].named ? graph.ways[w].label : null));

            // Adjacency (CSR). For edge i, in edge order: (to, i, fwd) on from's list, then (from, i, back) on to's.
            const degree = new Int32Array(size + 1);
            for (let i = 0; i < edgeCount; i++) {
                degree[this.edgeFrom[i]]++;
                degree[this.edgeTo[i]]++;
            }
            this.adjOffset = new Int32Array(size + 1);
            for (let i = 0; i < size; i++) {
                this.adjOffset[i + 1] = this.adjOffset[i] + degree[i];
            }
            const cursor = this.adjOffset.slice(0, size);
            this.adjTo = new Int32Array(2 * edgeCount);
            this.adjEdge = new Int32Array(2 * edgeCount);
            this.adjTravel = new Uint8Array(2 * edgeCount);
            this.adjNet = new Uint8Array(2 * edgeCount);
            for (let i = 0; i < edgeCount; i++) {
                const a = this.edgeFrom[i], b = this.edgeTo[i];
                let k = cursor[a]++;
                this.adjTo[k] = b; this.adjEdge[k] = i; this.adjTravel[k] = this.travelCode.get(en.travel[e.fwd[i]]); this.adjNet[k] = e.network[i];
                k = cursor[b]++;
                this.adjTo[k] = a; this.adjEdge[k] = i; this.adjTravel[k] = this.travelCode.get(en.travel[e.back[i]]); this.adjNet[k] = e.network[i];
            }

            // River / road identities at each node
            this.nodeWays = Array.from({ length: size }, () => new Set());
            for (let i = 0; i < edgeCount; i++) {
                const way = this.edgeWayKey[i];
                if (way) {
                    this.nodeWays[this.edgeFrom[i]].add(way);
                    this.nodeWays[this.edgeTo[i]].add(way);
                }
            }

            // Location names for search, ordered by (normalized name, label)
            this.searchNames = graph.locations.map((loc, i) => ({ name: normalize(loc.name), label: loc.label, index: i }));
            this.searchNames.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1
                : a.label < b.label ? -1 : a.label > b.label ? 1 : 0));

            this.componentCache = new Map();
            this.geometry = null;
            this.lineCache = new Map();
            if (geometry) {
                this.setGeometry(geometry);
            }
        }

        /** Attach travel_geometry_web.json (drawn lines of the edges) */
        setGeometry(geometry) {
            this.geometry = geometry;
            this.lineCache.clear();
        }

        /**
         * The cost model: the data's defaults with any overrides
         * @param {Object} [overrides] - cost field -> value
         */
        costModel(overrides = {}) {
            return new CostModel(this.costDefaults, overrides);
        }

        // -- locations ------------------------------------------------------------

        location(lid) {
            const i = this.locationIndex.get(lid);
            return i === undefined ? null : this.locations[i];
        }

        hasLocation(lid) {
            return this.locationIndex.has(lid);
        }

        label(lid) {
            return this.location(lid).label;
        }

        locationNodes(lid, mode = 'both') {
            const loc = this.location(lid);
            let nodes = [];
            if (mode === 'both' || mode === 'river') {
                nodes = nodes.concat(loc.river_nodes);
            }
            if (mode === 'both' || mode === 'road') {
                nodes = nodes.concat(loc.road_nodes, loc.ferry_nodes || []);
            }
            return nodes;
        }

        available(lid, mode = 'both') {
            return this.locationNodes(lid, mode).length > 0;
        }

        /** Location ids (usable in the mode) whose name starts with the text, then those containing it */
        search(text, mode = 'both', limit = 200) {
            const key = normalize(text);
            const names = this.searchNames.filter(entry => this.available(this.locations[entry.index].id, mode));
            if (!key) {
                return names.slice(0, limit).map(entry => this.locations[entry.index].id);
            }
            const starts = names.filter(entry => entry.name.startsWith(key));
            const contains = names.filter(entry => entry.name.includes(key) && !entry.name.startsWith(key));
            return starts.concat(contains).slice(0, limit).map(entry => this.locations[entry.index].id);
        }

        /** Location ids matching a label, an id, or an exact name */
        resolve(text) {
            const byLabel = this.locations.find(loc => loc.label === text);
            if (byLabel) {
                return [byLabel.id];
            }
            if (this.hasLocation(text)) {
                return [text];
            }
            const key = normalize(text);
            return this.searchNames.filter(entry => entry.name === key).map(entry => this.locations[entry.index].id);
        }

        whereText(lid) {
            const loc = this.location(lid);
            const on = [['a river', loc.river_nodes], ['a road', loc.road_nodes], ['a ferry', loc.ferry_nodes]]
                .filter(([, nodes]) => nodes && nodes.length)
                .map(([what]) => what);
            const tp = loc.transfer_point ? '; a transfer point between river and road' : '';
            return on.length ? `on ${on.join(' and ')}${tp}` : 'on no river or road';
        }

        // -- connectivity -----------------------------------------------------------

        allowedMask(mode) {
            const allowed = new Set(this.modes[mode]);
            return Uint8Array.from(this.networks, net => (allowed.has(net) ? 1 : 0));
        }

        /** {component per node, name per component} for the edges allowed in the mode */
        components(mode) {
            if (this.componentCache.has(mode)) {
                return this.componentCache.get(mode);
            }
            const allowed = this.allowedMask(mode);
            const size = this.nodeCount;
            const component = new Int32Array(size).fill(-1);
            const names = [];
            for (let start = 0; start < size; start++) {
                if (component[start] !== -1) {
                    continue;
                }
                let any = false;
                for (let k = this.adjOffset[start]; k < this.adjOffset[start + 1]; k++) {
                    if (allowed[this.adjNet[k]]) {
                        any = true;
                        break;
                    }
                }
                if (!any) {
                    continue;
                }
                const cid = names.length;
                const stack = [start];
                component[start] = cid;
                const rivers = new Map();
                let biggest = null;   // [size, name]
                while (stack.length) {
                    const n = stack.pop();
                    const li = this.nodeLocation[n];
                    if (li >= 0) {
                        const loc = this.locations[li];
                        const locSize = loc.size || 0;
                        if (biggest === null || locSize > biggest[0] || (locSize === biggest[0] && loc.name > biggest[1])) {
                            biggest = [locSize, loc.name];
                        }
                    }
                    for (let k = this.adjOffset[n]; k < this.adjOffset[n + 1]; k++) {
                        const net = this.adjNet[k];
                        if (!allowed[net]) {
                            continue;
                        }
                        const ei = this.adjEdge[k];
                        const name = this.edgeName[ei];
                        if (this.networks[net] === 'river' && name) {
                            rivers.set(name, (rivers.has(name) ? rivers.get(name) : 0.0) + this.edgeLength[ei]);
                        }
                        const m = this.adjTo[k];
                        if (component[m] === -1) {
                            component[m] = cid;
                            stack.push(m);
                        }
                    }
                }
                if (mode === 'river') {
                    let best = null;
                    for (const [name, miles] of rivers) {
                        if (best === null || miles > best[1]) {
                            best = [name, miles];
                        }
                    }
                    names.push(best ? `the ${best[0]} river system` : 'unnamed rivers');
                } else {
                    names.push(biggest ? `the ${mode === 'both' ? 'network' : 'roads'} around ${biggest[1]}` : 'unconnected roads');
                }
            }
            const result = { component, names };
            this.componentCache.set(mode, result);
            return result;
        }

        systemOf(lid, mode) {
            const { component, names } = this.components(mode);
            const found = new Set();
            for (const n of this.locationNodes(lid, mode)) {
                if (component[n] >= 0) {
                    found.add(names[component[n]]);
                }
            }
            return [...found].sort().join(' / ') || 'nothing';
        }

        // -- search -----------------------------------------------------------------

        stepMiles(ei) {
            return ei < 0 ? 0.0 : this.edgeMiles[ei];   // a stop step: moving on to the next stop
        }

        stepCost(ei, travel, model) {
            return this.stepMiles(ei) * model.factor(travel) + model.extra(travel);
        }

        /**
         * Full Dijkstra on the layered graph: state = node + layer x nodeCount; layer i is the
         * stretch after the i-th stop, and moving from layer i to i + 1 is free at the nodes in
         * stopSets[i]. Forward: best cost from the source states to each state, and the step
         * arriving there. Backward: best cost from each state to the source states (as
         * targets), and the step leaving it.
         * @returns {{dist: Float64Array, other: Int32Array, edge: Int32Array, travel: Uint8Array, backward: boolean}}
         *   other[s] is the step's other state (-1: no step), so a step is (other, s) forward, (s, other) backward
         */
        dijkstra(sources, model, allowed, stopSets = [], backward = false) {
            const size = this.nodeCount, last = stopSets.length;
            const total = size * (last + 1);
            const dist = new Float64Array(total).fill(Infinity);
            const other = new Int32Array(total).fill(-1);
            const edge = new Int32Array(total).fill(-1);
            const travel = new Uint8Array(total);
            const stopCode = this.travelCode.get(STOP);
            const factor = Float64Array.from(this.travelNames, t => model.factor(t));
            const extra = Float64Array.from(this.travelNames, t => model.extra(t));
            const { adjOffset, adjTo, adjEdge, adjTravel, adjNet, edgeMiles, oppositeCode } = this;

            const heap = new StateHeap();
            for (const n of sources) {
                dist[n] = 0.0;
            }
            for (const n of sources) {
                heap.push(0.0, n);
            }
            while (heap.size) {
                heap.pop();
                const d = heap.popCost, state = heap.popState;
                if (d > dist[state]) {
                    continue;
                }
                const layer = Math.floor(state / size);
                const n = state - layer * size;
                if (!backward && layer < last && stopSets[layer][n]) {
                    const next = state + size;
                    if (d < dist[next]) {
                        dist[next] = d;
                        other[next] = state; edge[next] = -1; travel[next] = stopCode;
                        heap.push(d, next);
                    }
                }
                if (backward && layer > 0 && stopSets[layer - 1][n]) {
                    const prev = state - size;
                    if (d < dist[prev]) {
                        dist[prev] = d;
                        other[prev] = state; edge[prev] = -1; travel[prev] = stopCode;
                        heap.push(d, prev);
                    }
                }
                const base = layer * size;
                for (let k = adjOffset[n]; k < adjOffset[n + 1]; k++) {
                    if (!allowed[adjNet[k]]) {
                        continue;
                    }
                    const ei = adjEdge[k];
                    const t = backward ? oppositeCode[adjTravel[k]] : adjTravel[k];   // backward: the step m -> n
                    const nd = d + (edgeMiles[ei] * factor[t] + extra[t]);
                    const ms = base + adjTo[k];
                    if (nd < dist[ms]) {
                        dist[ms] = nd;
                        other[ms] = state; edge[ms] = ei; travel[ms] = t;
                        heap.push(nd, ms);
                    }
                }
            }
            return { dist, other, edge, travel, backward };
        }

        viaSteps(v, arrive, leave = null) {
            const head = [];
            let n = v;
            while (arrive.other[n] >= 0) {
                head.push(step(arrive.other[n], n, arrive.edge[n], this.travelNames[arrive.travel[n]]));
                n = arrive.other[n];
            }
            const steps = head.reverse();
            if (leave) {
                n = v;
                while (leave.other[n] >= 0) {
                    steps.push(step(n, leave.other[n], leave.edge[n], this.travelNames[leave.travel[n]]));
                    n = leave.other[n];
                }
            }
            return steps;
        }

        nodeSteps(steps) {
            const size = this.nodeCount;
            return steps.map(s => step(s.start % size, s.end % size, s.edge, s.travel));
        }

        makeRoute(steps, model, ends) {
            const miles = pySum(steps.map(s => this.stepMiles(s.edge)));
            const weighted = pySum(steps.map(s => this.stepCost(s.edge, s.travel, model)));
            const route = { steps, miles, weighted, legs: [] };
            route.legs = this.legs(steps, model, ends);
            return route;
        }

        /**
         * Best route first, then up to `alternatives` distinct others, visiting `stops` in
         * order (at most maxStops). Throws RouteError.
         * @param {string} start - location id
         * @param {string} end - location id
         * @param {{mode?: string, stops?: string[], alternatives?: number, maxRatio?: number, model?: CostModel, costs?: Object}} [options]
         */
        routes(start, end, options = {}) {
            const mode = options.mode || 'both';
            const alternatives = options.alternatives ?? this.defaultAlternatives;
            const maxRatio = options.maxRatio ?? this.defaultMaxRatio;
            const model = options.model || this.costModel(options.costs || {});
            const stops = [...(options.stops || [])];
            const points = [start, ...stops, end];
            if (points.some(p => !this.hasLocation(p))) {
                throw new RouteError('unknown location');
            }
            if (stops.length > this.maxStops) {
                throw new RouteError(`at most ${this.maxStops} stops`);
            }
            for (let i = 0; i + 1 < points.length; i++) {
                if (points[i] === points[i + 1]) {
                    throw new RouteError(`${this.location(points[i]).name} is given twice in a row`);
                }
            }
            const allowed = this.allowedMask(mode);
            for (const lid of new Set(points)) {
                if (!this.locationNodes(lid, mode).length) {
                    throw new RouteError(`${this.location(lid).name} is not on ${mode === 'river' ? 'a river' : 'a road'} `
                        + `(${this.whereText(lid)}).`);
                }
            }
            const size = this.nodeCount, k = stops.length;
            const stopSets = stops.map(lid => {
                const set = new Uint8Array(size);
                for (const n of this.locationNodes(lid, mode)) set[n] = 1;
                return set;
            });
            const sources = this.locationNodes(start, mode);
            const targets = this.locationNodes(end, mode).map(n => n + k * size);
            const arrive = this.dijkstra(sources, model, allowed, stopSets);
            const reached = targets.filter(t => arrive.dist[t] < Infinity);
            if (!reached.length) {
                const { component } = this.components(mode);
                for (let i = 0; i + 1 < points.length; i++) {
                    const a = points[i], b = points[i + 1];
                    const fromA = new Set(this.locationNodes(a, mode).map(n => component[n]));
                    if (!this.locationNodes(b, mode).some(n => fromA.has(component[n]))) {
                        throw new RouteError(`No connection by ${this.modeLabels[mode]}: ${this.location(a).name} is on `
                            + `${this.systemOf(a, mode)}, ${this.location(b).name} on ${this.systemOf(b, mode)}.`);
                    }
                }
                throw new RouteError(`No connection by ${this.modeLabels[mode]} through the stops in this order.`);
            }
            const ends = new Set(points);
            let bestTarget = reached[0];
            for (const t of reached) {
                if (arrive.dist[t] < arrive.dist[bestTarget]) bestTarget = t;
            }
            const bestSteps = this.viaSteps(bestTarget, arrive);
            const found = [this.makeRoute(this.nodeSteps(bestSteps), model, ends)];
            if (!alternatives) {
                return found;
            }
            const leave = this.dijkstra(targets, model, allowed, stopSets, true);
            const limit = maxRatio * found[0].weighted;
            const candidates = [];
            const toDist = arrive.dist, fromDist = leave.dist;
            for (let v = 0; v < toDist.length; v++) {
                if (toDist[v] < Infinity && fromDist[v] < Infinity) {
                    const cost = toDist[v] + fromDist[v];
                    if (cost <= limit) candidates.push([cost, v]);
                }
            }
            candidates.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
            const onRoute = new Set();
            for (const s of bestSteps) {
                onRoute.add(s.start);
                onRoute.add(s.end);
            }
            for (const [, v] of candidates.slice(0, this.altMaxCandidates)) {
                if (found.length > alternatives) {
                    break;
                }
                if (onRoute.has(v)) {
                    continue;
                }
                const steps = this.viaSteps(v, arrive, leave);
                if (!steps.length) {
                    continue;
                }
                const visited = [steps[0].start, ...steps.map(s => s.end)];
                if (new Set(visited).size !== visited.length) {
                    continue;   // goes out and back
                }
                const candidate = this.makeRoute(this.nodeSteps(steps), model, ends);
                const needed = Math.max(this.altMinNewMiles, this.altMinNewFraction * candidate.miles);
                if (found.every(r => this.newMiles(candidate, r) >= needed)) {
                    found.push(candidate);
                    for (const s of visited) onRoute.add(s);
                }
            }
            return found;
        }

        edgeSet(route) {
            return new Set(route.steps.filter(s => s.edge >= 0).map(s => s.edge));
        }

        newMiles(candidate, other) {
            const used = this.edgeSet(other);
            return pySum(candidate.steps.filter(s => s.edge >= 0 && !used.has(s.edge)).map(s => this.stepMiles(s.edge)));
        }

        // -- description ----------------------------------------------------------------

        legFor(s) {
            const ei = s.edge;
            const way = this.edgeWayKey[ei];
            if (this.edgeNetwork[ei] === 'river') {
                return newLeg('river', [], {
                    key: way, name: this.wayNames.get(way), tier: this.edgeTier[ei],
                    travel: s.travel, canal: this.edgeType[ei] === 'Canal'
                });
            }
            const key = this.edgeName[ei] ? way : `~${this.edgeClass[ei]}`;
            return newLeg('road', [], { key, name: this.wayNames.get(way), roadClass: this.edgeClass[ei], travel: s.travel });
        }

        locationIdOf(n) {
            const li = this.nodeLocation[n];
            return li >= 0 ? this.locations[li].id : null;
        }

        legs(steps, model, ends) {
            const legs = [];
            let pending = [];      // zero-length pieces and links waiting for the next leg
            const isWayLeg = leg => leg.kind === 'river' || leg.kind === 'road';
            for (const s of steps) {
                const last = legs.length ? legs[legs.length - 1] : null;
                if (s.travel === TRANSFER || s.travel === MODE || s.travel === FERRY || s.travel === STOP) {
                    if (pending.length && last && isWayLeg(last)) {
                        last.steps.push(...pending);
                        pending = [];
                    }
                    const kind = { [TRANSFER]: 'transfer', [MODE]: 'mode', [FERRY]: 'ferry', [STOP]: 'stop' }[s.travel];
                    legs.push(newLeg(kind, [...pending, s]));
                    pending = [];
                    continue;
                }
                if (s.travel === LINK) {
                    // Changing roads in a town: part of the road journey.
                    if (last && last.kind === 'road' && !pending.length) {
                        last.steps.push(s);
                    } else {
                        pending.push(s);
                    }
                    continue;
                }
                const fresh = this.legFor(s);
                if (this.edgeLength[s.edge] === 0) {
                    // Direction means nothing on a zero-length piece: keep it with the leg on its river or road.
                    if (last && last.kind === fresh.kind && last.key === fresh.key && !pending.length) {
                        last.steps.push(s);
                    } else {
                        pending.push(s);
                    }
                    continue;
                }
                if (last && last.kind === fresh.kind && last.key === fresh.key && last.travel === fresh.travel) {
                    last.steps.push(...pending, s);
                } else {
                    fresh.steps = [...pending, s];
                    legs.push(fresh);
                }
                pending = [];
            }
            if (pending.length) {   // the route ends on zero-length pieces or links
                const pendingMiles = pySum(pending.map(p => this.stepMiles(p.edge)));
                if (legs.length && (isWayLeg(legs[legs.length - 1]) || pendingMiles === 0)) {
                    legs[legs.length - 1].steps.push(...pending);   // e.g. from a ferry landing into the town
                } else {
                    const notLink = pending.find(p => p.travel !== LINK);
                    const leg = notLink ? this.legFor(notLink)
                        : newLeg('road', [], { key: '~link', name: 'through the town', roadClass: 'road', travel: ROAD });
                    leg.steps = pending;
                    legs.push(leg);
                }
            }
            for (const leg of legs) {
                leg.miles = pySum(leg.steps.map(s => this.stepMiles(s.edge)));
                leg.weighted = pySum(leg.steps.map(s => this.stepCost(s.edge, s.travel, model)));
                const tiers = leg.steps
                    .filter(s => s.edge >= 0 && this.edgeNetwork[s.edge] === 'river')
                    .map(s => this.edgeTier[s.edge])
                    .filter(t => t !== null && t !== undefined);
                if (leg.kind === 'river' && tiers.length) {
                    leg.tier = Math.min(...tiers);
                }
                if (!isWayLeg(leg)) {
                    continue;
                }
                const seen = new Set([this.locationIdOf(leg.start), this.locationIdOf(leg.end)]);
                for (const s of leg.steps.slice(0, -1)) {
                    const loc = this.locationIdOf(s.end);
                    if (loc && !ends.has(loc) && !seen.has(loc)) {
                        seen.add(loc);
                        leg.passes.push(loc);
                    }
                }
            }
            return legs;
        }

        nearestLocation(n, limit = this.nearPlaceDistance) {
            const lon = this.nodeLon[n], lat = this.nodeLat[n];
            let best = null;
            for (const loc of this.locations) {
                const d = Math.hypot(loc.lon - lon, loc.lat - lat);
                if (d <= limit && (best === null || d < best[0])) {
                    best = [d, loc.id];
                }
            }
            return best ? best[1] : null;
        }

        /** Plain-language name of a node seen from river or road `way`; `other` is the one joined or left there */
        place(n, way = null, other = null) {
            const kind = this.nodeKind[n];
            if (kind === 'location' || kind === 'ferry') {
                const loc = this.locations[this.nodeLocation[n]];
                const bank = this.nodeBank[n] ? ` (${this.nodeBank[n]} bank)` : '';
                return `${loc.name}${bank}`;
            }
            const near = this.nearestLocation(n);
            const nearText = near ? ` near ${this.location(near).name}` : '';
            const others = [...this.nodeWays[n]].filter(w => w !== way);
            if (this.nodeNetwork[n] === 'road') {
                let named = others.filter(w => this.roadNamed.get(w));
                if (other !== null && named.includes(other)) {
                    named = [other];
                }
                if (kind === 'end') {
                    return `the end of the road${nearText} [${this.nodeId[n]}]`;
                }
                let what = kind === 'crossroads' ? 'a crossroads' : 'a road junction';
                if (named.length) {
                    what = `${what} with the ${[...named].sort().slice(0, 2).map(w => this.wayNames.get(w)).join(' and the ')}`;
                }
                return `${what}${nearText}`;
            }
            if (!others.length) {
                const what = kind === 'junction' ? 'a fork of the river' : 'the end of the river';
                return `${what}${nearText} [${this.nodeId[n]}]`;
            }
            const named = other !== null && others.includes(other)
                ? [other]
                : others.filter(r => !r.startsWith('#')).sort().slice(0, 2);
            const unnamed = others.filter(r => !named.includes(r)).length;
            const parts = named.map(r => `the ${this.wayNames.get(r)}`);
            if (unnamed) {
                parts.push(`${unnamed} ${named.length ? 'other ' : ''}unnamed stream${unnamed > 1 ? 's' : ''}`);
            }
            return `the confluence with ${parts.join(' and ')}${nearText}`;
        }

        travelText(leg, model) {
            if (leg.kind === 'road') {
                return `x${formatG(model.factor(leg.travel))}`;
            }
            if (leg.travel === STILL) {
                return `${leg.canal ? 'canal' : 'flow unknown'}, x${formatG(model.still)}`;
            }
            return `${leg.travel}, x${formatG(model.factor(leg.travel))}`;
        }

        legTitle(leg) {
            if (leg.kind === 'road') {
                if (leg.key && leg.key.startsWith('~')) {
                    return `by ${leg.roadClass}`;
                }
                return `${leg.name} (${leg.roadClass})`;
            }
            return leg.name;
        }

        /** The place a ferry landing belongs to: its location, or the nearest one */
        landingName(n) {
            const lid = this.locationIdOf(n) || this.nearestLocation(n, 2 * this.nearPlaceDistance);
            return lid ? this.location(lid).name : null;
        }

        ferryText(leg) {
            const s = leg.steps.find(x => x.travel === FERRY);
            const ei = s.edge;
            const ferry = this.ferries[this.edgeFerry[ei]];
            let river = this.wayNames.has(ferry.river) ? this.wayNames.get(ferry.river) : 'the river';
            river = river.startsWith('unnamed') ? river : `the ${river}`;
            const forward = this.edgeFrom[ei] === s.start;
            let [a, b] = forward ? [ferry.from_name, ferry.to_name] : [ferry.to_name, ferry.from_name];
            if (this.meta.enums.ferry_kind[ferry.from_kind] === 'in town') {
                return `Ferry across ${river} at ${a ?? 'None'}`;
            }
            a = a || this.landingName(s.start);
            b = b || this.landingName(s.end);
            if (!a || !b || a === b) {
                const at = a || b;
                return `Ferry across ${river}` + (at ? ` at ${at}` : ` [${this.nodeId[s.start]}]`);
            }
            return `Ferry from ${a} to ${b} ${ferry.across ? 'across' : 'along'} ${river}`;
        }

        stopName(leg) {
            const n = leg.steps.find(s => s.travel === STOP).start;
            const lid = this.locationIdOf(n);
            return lid ? this.location(lid).name : this.nodeId[n];
        }

        describe(routes, start, end, model, mode = 'both', stops = []) {
            const f1 = formatFixed1;
            const out = [`From ${this.label(start)}`];
            for (const lid of stops) out.push(`Via  ${this.label(lid)}`);
            out.push(`To   ${this.label(end)}`,
                `Travel by ${this.modeLabels[mode]}. Cost model '${model.name}': ${model.describe(mode)}`, '');
            routes.forEach((route, index) => {
                const k = index + 1;
                const title = k === 1 ? 'shortest' : `alternative, +${f1(route.weighted - routes[0].weighted)} weighted miles`;
                out.push(`ROUTE ${k} (${title}): ${f1(route.miles)} miles, weighted ${f1(route.weighted)}`);
                out.push('  ' + this.chain(route));
                let n = 0, stop = 0;
                const ways = route.legs.map(leg => leg.key);
                route.legs.forEach((leg, i) => {
                    if (leg.kind === 'stop') {
                        stop += 1;
                        out.push(`  --- stop ${stop}: ${this.stopName(leg)} ---`);
                        return;
                    }
                    if (leg.kind === 'transfer' || leg.kind === 'mode') {
                        const s = leg.steps[leg.steps.length - 1];
                        const loc = this.locations[this.nodeLocation[s.start]].name;
                        const walk = leg.miles >= 0.05 ? `, ${f1(leg.miles)} mi between them` : '';
                        if (leg.kind === 'transfer') {
                            out.push(`     change rivers at ${loc}${walk}`);
                        } else {
                            const toRoad = this.nodeNetwork[s.end] === 'road';
                            const what = toRoad ? 'leave the river and take the road' : 'leave the road and take a boat';
                            out.push(`     ${what} at ${loc}${walk} (weighted ${f1(leg.weighted)})`);
                        }
                        return;
                    }
                    n += 1;
                    if (leg.kind === 'ferry') {
                        out.push(`  ${n}. ${this.ferryText(leg)}: ${f1(leg.miles)} mi (weighted ${f1(leg.weighted)})`);
                        return;
                    }
                    out.push(`  ${n}. ${this.legTitle(leg)}, ${this.travelText(leg, model)}: ${f1(leg.miles)} mi `
                        + `(weighted ${f1(leg.weighted)})`);
                    const { before, after } = this.neighbourWays(ways, i);
                    out.push(`     from ${this.place(leg.start, leg.key, before)} to ${this.place(leg.end, leg.key, after)}`);
                    if (leg.passes.length) {
                        const names = leg.passes.map(p => this.location(p).name);
                        out.push(`     passes ${names.length}: ${names.join(', ')}`);
                    }
                });
                out.push('');
            });
            return out.join('\n');
        }

        /** The river / road keys of the nearest legs before and after leg i that have one */
        neighbourWays(ways, i) {
            let before = null, after = null;
            for (let j = i - 1; j >= 0; j--) {
                if (ways[j]) { before = ways[j]; break; }
            }
            for (let j = i + 1; j < ways.length; j++) {
                if (ways[j]) { after = ways[j]; break; }
            }
            return { before, after };
        }

        /** Chain word for one leg, or null for legs not in the chain (Python chain()) */
        chainWord(leg) {
            if (leg.kind === 'river') {
                const how = leg.travel === STILL ? (leg.canal ? 'canal' : 'flow unknown') : leg.travel;
                return `${leg.name} (${how})`;
            }
            if (leg.kind === 'road') return this.legTitle(leg);
            if (leg.kind === 'mode') return `[${this.locations[this.nodeLocation[leg.steps[leg.steps.length - 1].start]].name}]`;
            if (leg.kind === 'ferry') return this.ferryText(leg).replace('Ferry', 'ferry');
            if (leg.kind === 'stop') return `| stop: ${this.stopName(leg)} |`;
            return null;
        }

        chain(route) {
            const chain = [];
            for (const leg of route.legs) {
                const word = this.chainWord(leg);
                if (word === null) continue;
                if (!chain.length || chain[chain.length - 1] !== word) chain.push(word);
            }
            return chain.join(' -> ');
        }

        // -- legs as data for the UI ----------------------------------------------------

        /**
         * One leg in display terms (the words come from the ported functions above)
         * @returns {{kind, title, travelText, miles, weighted, fromPlace, toPlace, passes: string[], text}}
         */
        legInfo(route, i, model) {
            const leg = route.legs[i];
            const info = { kind: leg.kind, miles: leg.miles, weighted: leg.weighted, passes: [], title: '', travelText: '',
                fromPlace: '', toPlace: '', text: '' };
            if (leg.kind === 'stop') {
                info.text = this.stopName(leg);
            } else if (leg.kind === 'transfer' || leg.kind === 'mode') {
                const s = leg.steps[leg.steps.length - 1];
                info.text = this.locations[this.nodeLocation[s.start]].name;
                info.toRoad = this.nodeNetwork[s.end] === 'road';
            } else if (leg.kind === 'ferry') {
                info.title = this.ferryText(leg);
            } else {
                const { before, after } = this.neighbourWays(route.legs.map(l => l.key), i);
                info.title = this.legTitle(leg);
                info.travelText = this.travelText(leg, model);
                info.fromPlace = this.place(leg.start, leg.key, before);
                info.toPlace = this.place(leg.end, leg.key, after);
                info.passes = leg.passes.map(p => this.location(p).name);
            }
            return info;
        }

        // -- geometry ---------------------------------------------------------------------

        edgeLine(ei) {
            if (!this.geometry) return null;
            if (this.lineCache.has(ei)) return this.lineCache.get(ei);
            const code = this.geometry.edges[ei];
            let points = null;
            if (code) {
                const scale = this.geometry.scale;
                points = [];
                let x = 0, y = 0;
                for (let k = 0; k < code.length; k += 2) {
                    if (k === 0) { x = code[0]; y = code[1]; } else { x += code[k]; y += code[k + 1]; }
                    points.push([x / scale, y / scale]);
                }
            }
            this.lineCache.set(ei, points);
            return points;
        }

        stepPoints(s) {
            if (s.edge < 0) {
                return [[this.nodeLon[s.start], this.nodeLat[s.start]]];
            }
            const points = this.edgeLine(s.edge);
            if (!points) {
                return [[this.nodeLon[s.start], this.nodeLat[s.start]], [this.nodeLon[s.end], this.nodeLat[s.end]]];
            }
            return this.edgeFrom[s.edge] === s.start ? points : [...points].reverse();
        }

        pointsOf(steps) {
            const points = [];
            for (const s of steps) {
                for (const p of this.stepPoints(s)) {
                    const lastPoint = points[points.length - 1];
                    if (!lastPoint || lastPoint[0] !== p[0] || lastPoint[1] !== p[1]) points.push(p);
                }
            }
            return points;
        }

        legPoints(leg) {
            return this.pointsOf(leg.steps);
        }

        routePoints(route) {
            return this.pointsOf(route.steps);
        }

        nodePoint(n) {
            return [this.nodeLon[n], this.nodeLat[n]];
        }
    }

    const api = { ROUTING_RULES_VERSION, TravelRouter, CostModel, RouteError, normalize, formatFixed1, formatG };
    if (typeof module !== 'undefined' && module.exports) {
        module.exports = api;
    } else {
        root.TravelRouting = api;
    }
})(typeof globalThis !== 'undefined' ? globalThis : this);
