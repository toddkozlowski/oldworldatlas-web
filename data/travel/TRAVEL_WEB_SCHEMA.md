# Old World Atlas travel graph for the web, schema v1

The website's route finder data. Written by `scripts/export_travel_web.py` (module `scripts/atlas_v2/travel_web.py`) in the **oldworldatlas-tools** project into `output/v2/travel_network/web/`, and copied from there into **oldworldatlas-web** `data/travel/`. The website only reads these files. It never builds or edits them, and any change to the data is made in oldworldatlas-tools and copied again.

| file | size (raw / gzip) | contents |
|---|---|---|
| `travel_graph_web.json` | ~4.6 MB / ~0.75 MB | everything needed to find and describe routes |
| `travel_geometry_web.json` | ~4.3 MB / ~1.8 MB | the drawn line of every edge (only needed to draw a found route) |
| `travel_test_routes.json` | ~0.35 MB | test routes with the results the reference router gives |
| `TRAVEL_WEB_SCHEMA.md` | | this document |

The reference implementation of routing is `scripts/atlas_v2/travel_routing.py` in oldworldatlas-tools (Python, standard library only). A port must give the same results on `travel_test_routes.json`.

Coordinates are the atlas map coordinates `[lon, lat]`, the same as every GeoJSON file in `data/`. A map unit is 83.5 miles (`miles_per_map_unit`), on a flat map.

## `travel_graph_web.json`

### Top level

| field | meaning |
|---|---|
| `schema` | `"old-world-atlas travel graph for the web v1"` |
| `routing_rules_version` | Integer. Bumped when the routing rules in `travel_routing.py` change in a way a port must follow. Compare it with the version the website implements, and warn in the console if they differ. |
| `generated`, `source` | When the export was written, and the schema and creation time of the travel graph it came from |
| `miles_per_map_unit` | 83.5 |
| `transfer_min_size` | 3: river ↔ road changes happen only at settlements this big on both networks (precomputed as `locations[].transfer_point`) |
| `ferry_rules` | Information only: the radii and sizes used to place ferries |
| `cost_defaults` | The default cost model. See [Costs](#costs). |
| `cost_fields`, `cost_labels` | Cost field order and the labels used in the desktop route finder |
| `modes` | Travel mode → allowed edge networks: `both`: river, road, mode, ferry; `river`: river; `road`: road, ferry |
| `mode_labels` | `both`: "rivers and roads", `river`: "rivers only", `road`: "roads (and ferries) only" |
| `max_stops` | 4 |
| `routing` | `alt_min_new_fraction` 0.15, `alt_min_new_miles` 5, `alt_max_candidates` 5000, `near_place_distance` 0.03 (map units), `default_alternatives` 2, `default_max_ratio` 1.5 |
| `enums` | Code tables. Every `*_kind`, `type`, `network`, `fwd`/`back`, `class`, `bank` code below indexes these lists. |
| `counts` | nodes, edges, ways, ferries, locations |
| `nodes`, `edges` | Column arrays (one array per field, all of the same length). Index *i* of every array is node / edge *i*. |
| `ways`, `ferries`, `locations` | Arrays of objects |

`enums` (v1):

```
node_kind:  ["location", "end", "junction", "crossroads", "ferry"]
network:    ["river", "road", "mode", "ferry"]
edge_type:  ["River", "Canal", "Transfer", "Highway", "Road", "Path", "Link", "Mode change", "Ferry"]
travel:     ["downstream", "upstream", "still", "highway", "road", "path", "transfer", "link", "mode change", "ferry"]
road_class: ["highway", "road", "path"]
bank:       ["left", "right"]
ferry_kind: ["provider", "client", "highway", "in town"]
```

Read the code tables from the file rather than hard-coding them.

### `nodes` (columns)

| column | meaning |
|---|---|
| `id` | Node id (string). River nodes `RN####`, road nodes `RD#####`. A location's nodes are `<location id>@<line id>`, and its ferry landing is `<location id>@ferry`. Ids appear in some descriptions ("the end of the road near X [RD01091]"). |
| `lon`, `lat` | Position |
| `kind` | `node_kind` code: `location` (a location's point on one river or road), `end` / `junction` / `crossroads` (river or road topology), `ferry` (a location's ferry landing) |
| `network` | `network` code: river or road (ferry landings are road nodes) |
| `location` | Index into `locations`, or -1 |
| `bank` | `bank` code for riverside location nodes on rivers whose flow is known, or -1 |

### `edges` (columns)

Every edge can be travelled both ways.

| column | meaning |
|---|---|
| `from`, `to` | Node indices. Geometry runs from `from` to `to`. |
| `type` | `edge_type` code. River, Canal and Transfer edges are in the river network; Highway, Road, Path and Link in the road network; Mode change in `mode`; Ferry in `ferry`. |
| `network` | `network` code: checked against the travel mode's allowed networks |
| `miles` | **The miles this edge counts for as a step.** It is already resolved: for Transfer, Link and Mode change edges it is the distance between the location's two points; for the rest it is the length. Use this value for all costs and totals. |
| `length` | The edge's own length. It differs from `miles` only for Transfer, Link and Mode change edges, where `length` is 0. Leg grouping uses it to spot zero-length river and road pieces. |
| `fwd`, `back` | `travel` code going `from` → `to`, and `to` → `from`. River edges with a known flow are downstream one way and upstream the other. Canals and rivers whose flow is unknown are `still` both ways. |
| `way` | Index into `ways` for River, Canal, Highway, Road and Path edges, else -1. Ferries are not ways. |
| `tier` | River tier (−1 = widest … 3) for river-network edges (may be null), else null |
| `class` | `road_class` code for Highway, Road and Path edges, else -1 |
| `ferry` | Index into `ferries` for Ferry edges, else -1 |

The adjacency list is built in edge order: for edge *i*, append (to, *i*, fwd) to `from`'s list, then (from, *i*, back) to `to`'s list. Keep this order, because it decides ties.

### `ways`

One per river or road identity (3,408).

| field | meaning |
|---|---|
| `key` | Identity. Unnamed rivers and roads have keys starting with `#`. |
| `label` | Display name: the name, or e.g. `unnamed tier 3 river (path1259)`, `unnamed highway` |
| `kind` | `river` or `road` |
| `named` | Whether the way has a real name |
| `road_named` | Roads only: whether the road has a name (used when describing crossroads) |

A road leg's key is the way `key` if `named`, else `"~" + class` (all unnamed roads of one class form one leg).

### `ferries`

| field | meaning |
|---|---|
| `river`, `river_label` | The river crossed or followed (key, display name) |
| `from_name`, `to_name` | Names of the landings at the edge's `from` / `to` end. They are null for an unnamed highway landing; describe such a landing by the location of its node, or else the nearest location within 2 × `near_place_distance`. |
| `from_kind`, `to_kind` | `ferry_kind` codes. `in town` means a crossing inside one town (both names are the same). |
| `across` | Across the river (true) or along it (false) |

### `locations`

8,327 settlements and points of interest on at least one network. `id` is the same as the `id` of the feature in `data/settlements_*.geojson` / `data/points_of_interest.geojson`, so a clicked map feature can be looked up directly. Under-Empire settlements, and places on no river or road, are not included.

| field | meaning |
|---|---|
| `id`, `name`, `category` (`settlement` / `poi`), `type`, `size` (settlement size 1–6 or null), `region`, `province`, `lon`, `lat` | As in the GeoJSON |
| `label` | Unique display label, e.g. `Altdorf (settlement, Reikland)` (an id is appended when two places would read the same) |
| `river_nodes`, `road_nodes`, `ferry_nodes` | Node indices of the location's points on each network. A route may start or end at any of them that the travel mode allows: `river` mode uses river_nodes; `road` mode uses road_nodes and ferry_nodes; `both` uses all three. |
| `transfer_point` | Changes between river and road are possible here |

## `travel_geometry_web.json`

```json
{"schema": "old-world-atlas travel geometry for the web v1", "encoding": "delta-int", "scale": 100000,
 "edges": [[x0, y0, dx1, dy1, dx2, dy2, ...], null, ...]}
```

`edges[i]` is the line of edge *i*, from its `from` node to its `to` node. It is null if the edge has no drawn line, in which case draw a straight line between the two nodes. Decode it as follows:

```js
function decodeLine(code, scale) {
  const pts = []; let x = 0, y = 0;
  for (let k = 0; k < code.length; k += 2) {
    if (k === 0) { x = code[0]; y = code[1]; } else { x += code[k]; y += code[k + 1]; }
    pts.push([x / scale, y / scale]);
  }
  return pts;
}
```

Reverse the points when a route travels the edge from `to` to `from`.

## Costs

A step's weighted cost is `miles × factor(travel) + extra(travel)`:

| travel | factor (default) | extra (default) |
|---|---|---|
| downstream | `downstream` 0.75 | |
| upstream | `upstream` 1.3 | |
| still | `still` 1.0 | |
| highway / road / path | `highway` 0.9 / `road` 1.2 / `path` 1.5 | |
| transfer (changing rivers at a place) | `overland` 3.0 | `transfer` 0 |
| link (changing roads in a place) | `in_town` 1.5 | |
| mode change (river ↔ road) | `in_town` 1.5 | `mode_change` 10 |
| ferry | `ferry` 1.0 | `ferry_fee` 5 |
| stop (moving on after a stop) | 0 (0 miles) | |

Going backwards along an edge (the backward search) uses the opposite travel: downstream ↔ upstream, and everything else unchanged.

## `travel_test_routes.json`

```json
{"schema": "old-world-atlas travel test routes v1", "routing_rules_version": 1, "tolerance_miles": 0.01,
 "cases": [{
   "label": "...", "start": "<location id>", "end": "<location id>", "stops": ["<location id>", ...],
   "mode": "both|river|road", "alternatives": 2, "max_ratio": 1.5, "costs": {"highway": 0.6, ...},
   "names": {"start": "Altdorf", "end": "Nuln", "stops": [...]},
   "error": "<message>",                      // only for cases that must fail
   "routes": [{"miles": 0, "weighted": 0, "chain": "...", "legs": [{
       "kind": "river|road|transfer|mode|ferry|stop", "miles": 0, "weighted": 0,
       "from_node": "<node id>", "to_node": "<node id>",
       "edges": [<edge index>, ...], "travel": ["downstream", ...],   // a stop step has edge -1, travel "stop"
       "key": "...", "title": "...", "leg_travel": "...", "tier": 0, "class": "...", "canal": false,
       "passes": ["<name>", ...],             // river and road legs
       "text": "..."                          // ferry legs: "Ferry from X to Y across the Z"; stop legs: the place name
   }]}],
   "description": "<the full text description, exactly as the reference prints it>"
 }]}
```

`costs` holds only the fields that differ from `cost_defaults`. Miles are rounded to 4 dp, so compare them within `tolerance_miles`. The route order, the edge sequence and the description text should match exactly.
