/**
 * City-scale map overlays for Old World Atlas.
 *
 * Displays a city's high-resolution basemap image at its correct spot on the
 * continent map, plus its individual location markers where available, once
 * the user is zoomed in close enough to be looking at that part of the map.
 * Also relaxes
 * the view's normal minResolution (max zoom-in) while the overlay is
 * visible, since the city image has real detail beyond what the continent
 * tile pyramid provides.
 */

// Show a city overlay once the view resolution reaches this value or finer.
// Expressed in the same raw-resolution units used throughout styles-config.json.
const CITY_OVERLAY_VISIBLE_RESOLUTION = 0.05;

// Show city location markers only when zoomed in further than this resolution,
// i.e. Z < 0.001 on the coordinate readout (which shows resolution x 100).
const CITY_MARKER_MAX_RESOLUTION = 0.00001;

// Miles per degree used to size overlays given in miles: the same flat value (on both
// axes, no cos(latitude) correction) that placed the city maps themselves, so a
// sub-image sits at the right scale on top of its city (see process_city_svg.py).
// Note the scale bar and measurement tool use 83.5 miles per map unit instead.
const CITY_MILES_PER_DEGREE = 69.172;

// Per-city configuration. `geojson`/`pageUrl` are optional — only cities with
// a per-location source SVG (see oldworldatlas-tools/cities/process_city_svg.py)
// have individual location markers and a standalone page; others are just the
// basemap image placed at `extent`.
//
// For bogenhafen, `extent`/`nativeResolution` are derived from each location's
// local SVG-export coordinates and its paired geo_lon/geo_lat (both present
// per-point in the source geojson): fitting an affine transform between the
// two (R^2 = 1, i.e. an exact fit, since that's how geo_lon/geo_lat were
// generated in the first place) and extrapolating it to the basemap image's
// full canvas gives the image's real-world footprint.
//
// For ubersreik (no source SVG, just a flat image), `extent` is instead built
// directly from the settlement's atlas coordinate (data/settlements_empire.geojson)
// as the center, plus a real-world width of 1.44 miles (the taller dimension
// derived from that width and the image's own pixel aspect ratio, 3308x2540,
// rather than trusting the given 1.10mi height as well — using both independently
// risks the same horizontal-stretch bug bogenhafen had), converted to degrees
// via the same flat MILES_PER_DEGREE=69.172 the world atlas itself uses (see
// process_city_svg.py) — no cos(latitude) correction.
//
// An overlay can instead be placed by `center` ([lon, lat]), `sizeMiles` (real-world
// length of the image's longer side), `imageSize` ([width, height] in pixels) and an
// optional `rotation` (degrees counter-clockwise). Its extent and nativeResolution are
// then derived at load (getPlacedOverlayGeometry), and a rotated image is drawn onto a
// canvas, since OpenLayers' static image source can't rotate.
const CITY_OVERLAYS_CONFIG = [
    {
        id: 'bogenhafen',
        name: 'Bögenhafen',
        image: 'cities/bogenhafen/bogenhafen.png',
        geojson: 'cities/bogenhafen/locations.geojson',
        pageUrl: 'cities/bogenhafen/',
        extent: [-1.4375972912682973, 50.2979516354095, -1.429356962811701, 50.305606408750506],
        // Finer of the image's two axis resolutions (degrees per source pixel),
        // used as the zoom-in floor so the overlay is never magnified past
        // its native detail.
        nativeResolution: 0.0000011959838108267298,
    },
    {
        id: 'ubersreik',
        name: 'Übersreik',
        image: 'cities/ubersreik/ubersreik.webp',
        // Same size as derived above, but re-centred by hand on [-0.320, 49.256]
        // rather than on the settlement's atlas coordinate
        extent: [-0.3304088359451801, 49.24800772572529, -0.3095911640548199, 49.26399227427471],
        nativeResolution: 0.000006293129350169365,
    },
    {
        // Test of a much smaller sub-image (a single room) inside the Bögenhafen map.
        // Listed after bogenhafen so it draws on top of it.
        id: 'bogenhafen-lager-13',
        name: 'Bögenhafen: Lager 13',
        image: 'cities/bogenhafen/lager-13.jpg',
        center: [-1.43455, 50.30284],
        sizeMiles: 0.0105,  // 0.015 mi scaled down by 30%
        imageSize: [710, 1120],
        rotation: 45,
    },
];

/**
 * Derive the map geometry of an overlay placed by center/sizeMiles/rotation
 * @param {object} config - Overlay config with center, sizeMiles, imageSize and optional rotation
 * @returns {{extent: number[], nativeResolution: number, width: number, height: number, rotationRad: number}}
 *   extent bounds the (possibly rotated) image; width/height are the unrotated image size in degrees
 */
function getPlacedOverlayGeometry(config) {
    const [pixelWidth, pixelHeight] = config.imageSize;
    const degreesPerPixel = (config.sizeMiles / CITY_MILES_PER_DEGREE) / Math.max(pixelWidth, pixelHeight);
    const width = pixelWidth * degreesPerPixel;
    const height = pixelHeight * degreesPerPixel;
    const rotationRad = ((config.rotation || 0) * Math.PI) / 180;

    // Half-size of the rotated image's bounding box
    const cos = Math.abs(Math.cos(rotationRad));
    const sin = Math.abs(Math.sin(rotationRad));
    const halfX = (width * cos + height * sin) / 2;
    const halfY = (width * sin + height * cos) / 2;
    const [cx, cy] = config.center;

    return {
        extent: [cx - halfX, cy - halfY, cx + halfX, cy + halfY],
        nativeResolution: degreesPerPixel,
        width,
        height,
        rotationRad,
    };
}

/**
 * Image source that draws an overlay's image rotated about its center
 * @param {object} config - Placed overlay config (see getPlacedOverlayGeometry)
 * @param {object} geometry - Result of getPlacedOverlayGeometry
 * @returns {ol.source.ImageCanvas}
 */
function createRotatedImageSource(config, geometry) {
    let image = null;  // Loaded on first draw, i.e. only once the overlay is visible
    const source = new ol.source.ImageCanvas({
        canvasFunction: (extent, resolution, pixelRatio, size) => {
            const canvas = document.createElement('canvas');
            canvas.width = size[0];
            canvas.height = size[1];

            if (!image) {
                image = new Image();
                image.onload = () => source.changed();
                image.src = config.image;
            }
            if (!image.complete || !image.naturalWidth) {
                return canvas;
            }

            // Canvas pixels per map unit (size already includes the device pixel ratio)
            const scale = size[0] / (extent[2] - extent[0]);
            const ctx = canvas.getContext('2d');
            ctx.translate((config.center[0] - extent[0]) * scale, (extent[3] - config.center[1]) * scale);
            ctx.rotate(-geometry.rotationRad);  // Canvas y points down, so counter-clockwise is negative
            ctx.drawImage(
                image,
                (-geometry.width / 2) * scale,
                (-geometry.height / 2) * scale,
                geometry.width * scale,
                geometry.height * scale
            );
            return canvas;
        },
    });
    return source;
}

const CITY_MARKER_ICON = 'data:image/svg+xml;charset=UTF-8,' + encodeURIComponent(`
<svg xmlns="http://www.w3.org/2000/svg" width="32" height="42" viewBox="0 0 32 42">
  <path d="M16 0C7.163 0 0 7.163 0 16c0 11 16 26 16 26s16-15 16-26c0-8.837-7.163-16-16-16z"
        fill="#b5432c" stroke="#3a1f10" stroke-width="1.5"/>
  <circle cx="16" cy="16" r="6.5" fill="#f0e6d2" stroke="#3a1f10" stroke-width="1"/>
</svg>
`.trim());

const CITY_MARKER_STYLE = new ol.style.Style({
    image: new ol.style.Icon({
        src: CITY_MARKER_ICON,
        anchor: [0.5, 1],
        scale: 0.5,
    }),
});

class CityOverlayManager {
    constructor() {
        this.cities = []; // { config, rasterLayer, markerLayer }
        this.anyVisible = false;
    }

    /**
     * Build raster + marker layers for each configured city, load their
     * marker geojson, and add everything to the map (initially hidden). The
     * (large) basemap image itself is only actually fetched by OL once its
     * layer becomes visible and in view.
     * @param {ol.Map} map
     * @param {array} configs
     */
    async load(map, configs = CITY_OVERLAYS_CONFIG) {
        for (const baseConfig of configs) {
            const markerSource = new ol.source.Vector();

            // Overlays placed by center/size/rotation get their extent and native resolution derived here
            const geometry = baseConfig.center ? getPlacedOverlayGeometry(baseConfig) : null;
            const config = geometry
                ? { ...baseConfig, extent: geometry.extent, nativeResolution: geometry.nativeResolution }
                : baseConfig;

            const rasterLayer = new ol.layer.Image({
                source: geometry
                    ? createRotatedImageSource(config, geometry)
                    : new ol.source.ImageStatic({
                        url: config.image,
                        imageExtent: config.extent,
                    }),
                extent: config.extent,
                visible: false,
            });

            const markerLayer = new ol.layer.Vector({
                source: markerSource,
                extent: config.extent,
                maxResolution: CITY_MARKER_MAX_RESOLUTION,
                visible: false,
                style: CITY_MARKER_STYLE,
            });

            map.addLayer(rasterLayer);
            map.addLayer(markerLayer);
            this.cities.push({ config, rasterLayer, markerLayer });

            if (!config.geojson) {
                continue; // No per-location source data for this city - basemap image only.
            }

            try {
                const response = await fetch(config.geojson);
                const geojson = await response.json();
                const features = geojson.features
                    .filter((f) => isValidCoordinate([f.properties.geo_lon, f.properties.geo_lat]))
                    .map((f) => new ol.Feature({
                        geometry: new ol.geom.Point([f.properties.geo_lon, f.properties.geo_lat]),
                        name: f.properties.name,
                        featureType: 'city-location',
                        cityName: config.name,
                        cityPageUrl: config.pageUrl,
                    }));
                markerSource.addFeatures(features);
            } catch (error) {
                console.error(`Failed to load city locations for ${config.id}:`, error);
            }
        }
    }

    /**
     * Re-evaluate overlay visibility and the view's zoom-in floor for the
     * current view state. Call after pan/zoom interactions settle.
     * @param {ol.Map} map
     */
    update(map) {
        const view = map.getView();
        const resolution = view.getResolution();
        const viewportExtent = view.calculateExtent(map.getSize());

        let finestNativeResolution = null;

        for (const city of this.cities) {
            const visible = resolution <= CITY_OVERLAY_VISIBLE_RESOLUTION &&
                ol.extent.intersects(viewportExtent, city.config.extent);
            city.rasterLayer.setVisible(visible);
            city.markerLayer.setVisible(visible);
            if (visible && (finestNativeResolution === null || city.config.nativeResolution < finestNativeResolution)) {
                finestNativeResolution = city.config.nativeResolution;
            }
        }

        this.anyVisible = finestNativeResolution !== null;
        mapManager.setMinResolutionOverride(finestNativeResolution);
    }
}

const cityOverlayManager = new CityOverlayManager();
