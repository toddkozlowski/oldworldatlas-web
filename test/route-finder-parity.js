/**
 * Parity test for the route finder (js/travel-router.js) against the reference router's
 * results in data/travel/travel_test_routes.json (written by oldworldatlas-tools).
 *
 * Compares, per case: the error message, or the number of routes, each route's miles and
 * weighted miles (within tolerance_miles) and chain, every leg's kind, ends, edges, travel,
 * key, title, tier, class, canal flag, places passed and text, and the full description.
 *
 * Browser: open test/route-finder-parity.html (served from the site root).
 * Node:    node test/route-finder-parity.js
 */
(function (root) {
    'use strict';

    function runParityCase(router, testCase, tolerance) {
        const problems = [];
        const check = (what, got, want) => {
            const same = typeof want === 'number' && typeof got === 'number'
                ? Math.abs(got - want) <= tolerance
                : JSON.stringify(got) === JSON.stringify(want);
            if (!same) problems.push(`${what}: got ${JSON.stringify(got)}, expected ${JSON.stringify(want)}`);
        };
        const model = router.costModel(testCase.costs || {});
        const started = performance.now();
        let routes;
        try {
            routes = router.routes(testCase.start, testCase.end, {
                mode: testCase.mode, stops: testCase.stops, alternatives: testCase.alternatives,
                maxRatio: testCase.max_ratio, model
            });
        } catch (error) {
            const ms = performance.now() - started;
            if (error.name !== 'RouteError') throw error;
            check('error', error.message, testCase.error ?? '(no error)');
            return { problems, ms };
        }
        const ms = performance.now() - started;
        if (testCase.error) {
            problems.push(`expected the error ${JSON.stringify(testCase.error)}, got ${routes.length} routes`);
            return { problems, ms };
        }
        check('number of routes', routes.length, testCase.routes.length);
        routes.slice(0, testCase.routes.length).forEach((route, r) => {
            const want = testCase.routes[r];
            const at = `route ${r + 1}`;
            check(`${at} miles`, route.miles, want.miles);
            check(`${at} weighted`, route.weighted, want.weighted);
            check(`${at} chain`, router.chain(route), want.chain);
            check(`${at} number of legs`, route.legs.length, want.legs.length);
            route.legs.slice(0, want.legs.length).forEach((leg, i) => {
                const w = want.legs[i];
                const l = `${at} leg ${i + 1}`;
                check(`${l} kind`, leg.kind, w.kind);
                check(`${l} miles`, leg.miles, w.miles);
                check(`${l} weighted`, leg.weighted, w.weighted);
                check(`${l} from_node`, router.nodeId[leg.start], w.from_node);
                check(`${l} to_node`, router.nodeId[leg.end], w.to_node);
                check(`${l} edges`, leg.steps.map(s => s.edge), w.edges);
                check(`${l} travel`, leg.steps.map(s => s.travel), w.travel);
                if (leg.kind === 'river' || leg.kind === 'road') {
                    check(`${l} key`, leg.key, w.key);
                    check(`${l} title`, router.legTitle(leg), w.title);
                    check(`${l} leg_travel`, leg.travel, w.leg_travel);
                    check(`${l} tier`, leg.tier, w.tier);
                    check(`${l} class`, leg.roadClass, w.class);
                    check(`${l} canal`, leg.canal, w.canal);
                    check(`${l} passes`, leg.passes.map(p => router.location(p).name), w.passes);
                } else if (leg.kind === 'ferry') {
                    check(`${l} text`, router.ferryText(leg), w.text);
                } else if (leg.kind === 'stop') {
                    check(`${l} text`, router.stopName(leg), w.text);
                }
            });
        });
        const description = router.describe(routes, testCase.start, testCase.end, model, testCase.mode, testCase.stops);
        if (description !== testCase.description) {
            const got = description.split('\n'), want = testCase.description.split('\n');
            const line = got.findIndex((text, i) => text !== want[i]);
            const at = line === -1 ? want.length : line;
            problems.push(`description differs at line ${at + 1}:\n    got:      ${JSON.stringify(got[at])}\n    expected: ${JSON.stringify(want[at])}`);
        }
        return { problems, ms };
    }

    function caseTitle(testCase) {
        const n = testCase.names;
        return `${testCase.label}: ${n.start} -> ${n.end}${n.stops.length ? ' via ' + n.stops.join(', ') : ''} [${testCase.mode}]`;
    }

    function runParity(router, tests) {
        return tests.cases.map(testCase => ({ testCase, title: caseTitle(testCase), ...runParityCase(router, testCase, tests.tolerance_miles) }));
    }

    const api = { runParity, runParityCase, caseTitle };
    if (typeof module !== 'undefined' && module.exports) {
        module.exports = api;
    } else {
        root.RouteFinderParity = api;
    }

    // Node: run every case and print the results
    if (typeof require !== 'undefined' && typeof module !== 'undefined' && require.main === module) {
        const fs = require('fs');
        const path = require('path');
        const dataDir = path.join(__dirname, '..', 'data', 'travel');
        const { TravelRouter } = require(path.join(__dirname, '..', 'js', 'travel-router.js'));
        const read = name => JSON.parse(fs.readFileSync(path.join(dataDir, name), 'utf-8'));
        let t = performance.now();
        const router = new TravelRouter(read('travel_graph_web.json'));
        const loadMs = performance.now() - t;
        const results = runParity(router, read('travel_test_routes.json'));
        let passed = 0;
        for (const r of results) {
            if (!r.problems.length) passed++;
            console.log(`${r.problems.length ? 'FAIL' : 'pass'}  ${r.title}  (${r.ms.toFixed(0)} ms)`);
            for (const p of r.problems.slice(0, 8)) console.log('      ' + p);
            if (r.problems.length > 8) console.log(`      ... ${r.problems.length - 8} more`);
        }
        console.log(`\n${passed}/${results.length} passed; graph set up in ${loadMs.toFixed(0)} ms (after JSON parse)`);
        process.exitCode = passed === results.length ? 0 : 1;
    }
})(typeof globalThis !== 'undefined' ? globalThis : this);
