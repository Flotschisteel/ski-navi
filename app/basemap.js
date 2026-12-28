'use strict';
// SkiNavi Grundkarte: eigener Winterstil auf OpenStreetMap-Vektordaten (OpenFreeMap) + Relief + Fels aus Höhendaten
const DEM_URL = 'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png';
const FONT = { r: ['Noto Sans Regular'], b: ['Noto Sans Bold'], i: ['Noto Sans Italic'] };
const NAME = ['coalesce', ['get', 'name:de'], ['get', 'name']];

// Fels-Kacheln aus den Höhendaten, gerechnet im Hintergrund-Thread (dem.js)
maplibregl.addProtocol('skirock', async params => {
  const m = /skirock:\/\/(\d+)\/(\d+)\/(\d+)/.exec(params.url);
  return { data: await Dem.rock(+m[1], +m[2], +m[3]) };
});

const BASEMAP_STYLE = {
  version: 8,
  glyphs: 'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf',
  sources: {
    osm: { type: 'vector', url: 'https://tiles.openfreemap.org/planet', attribution: '© OpenMapTiles © OpenStreetMap-Mitwirkende · OpenFreeMap · Pisten: OpenSkiMap' },
    dem: { type: 'raster-dem', encoding: 'terrarium', tileSize: 256, maxzoom: 14, tiles: [DEM_URL], attribution: 'Höhen: Mapzen/AWS Terrain Tiles (u. a. SRTM, EU-DEM: Copernicus, © offene Daten Österreichs – DGM Österreich)' },
    hill: { type: 'raster-dem', encoding: 'terrarium', tileSize: 256, maxzoom: 13, tiles: [DEM_URL] },
    rock: { type: 'raster', tileSize: 256, minzoom: 10, maxzoom: 14, tiles: ['skirock://{z}/{x}/{y}'] }
  },
  layers: [
    { id: 'bg', type: 'background', paint: { 'background-color': '#fcfdff' } },
    { id: 'glacier', type: 'fill', source: 'osm', 'source-layer': 'landcover', filter: ['==', ['get', 'class'], 'ice'], paint: { 'fill-color': '#eaf4ff' } },
    { id: 'wood', type: 'fill', source: 'osm', 'source-layer': 'landcover', filter: ['==', ['get', 'class'], 'wood'],
      paint: { 'fill-color': '#d3e1da', 'fill-opacity': ['interpolate', ['linear'], ['zoom'], 9, 0.4, 14, 0.65] } },
    { id: 'residential', type: 'fill', source: 'osm', 'source-layer': 'landuse', filter: ['in', ['get', 'class'], ['literal', ['residential', 'commercial', 'industrial']]], minzoom: 11,
      paint: { 'fill-color': '#e9edf3', 'fill-opacity': 0.8 } },
    { id: 'water', type: 'fill', source: 'osm', 'source-layer': 'water', paint: { 'fill-color': '#a8cbea' } },
    { id: 'river', type: 'line', source: 'osm', 'source-layer': 'waterway', minzoom: 11, paint: { 'line-color': '#9cc3e6', 'line-width': ['interpolate', ['linear'], ['zoom'], 11, 0.6, 15, 2] } },
    // Relief und Fels hell gehalten: weiß und winterlich, damit Lifte und Pisten herausstechen (Flo 23.12.)
    { id: 'relief', type: 'hillshade', source: 'hill', paint: { 'hillshade-shadow-color': '#7f98bb', 'hillshade-highlight-color': '#ffffff', 'hillshade-accent-color': '#c0d0e3', 'hillshade-exaggeration': 0.42, 'hillshade-illumination-direction': 315 } },
    { id: 'rock', type: 'raster', source: 'rock', paint: { 'raster-opacity': 0.55, 'raster-fade-duration': 150 } },
    { id: 'road-case', type: 'line', source: 'osm', 'source-layer': 'transportation', minzoom: 11,
      filter: ['in', ['get', 'class'], ['literal', ['motorway', 'trunk', 'primary', 'secondary', 'tertiary', 'minor']]],
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: { 'line-color': '#c3ccd8', 'line-width': ['interpolate', ['exponential', 1.5], ['zoom'], 11, ['match', ['get', 'class'], ['motorway', 'trunk', 'primary'], 2.6, 1.2], 16, ['match', ['get', 'class'], ['motorway', 'trunk', 'primary'], 12, 7]] } },
    { id: 'road', type: 'line', source: 'osm', 'source-layer': 'transportation', minzoom: 11,
      filter: ['in', ['get', 'class'], ['literal', ['motorway', 'trunk', 'primary', 'secondary', 'tertiary', 'minor']]],
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: { 'line-color': ['match', ['get', 'class'], ['motorway', 'trunk', 'primary'], '#fff3d6', '#ffffff'], 'line-width': ['interpolate', ['exponential', 1.5], ['zoom'], 11, ['match', ['get', 'class'], ['motorway', 'trunk', 'primary'], 1.6, 0.5], 16, ['match', ['get', 'class'], ['motorway', 'trunk', 'primary'], 9, 5]] } },
    { id: 'rail', type: 'line', source: 'osm', 'source-layer': 'transportation', minzoom: 12, filter: ['==', ['get', 'class'], 'rail'],
      paint: { 'line-color': '#9aa6b5', 'line-width': 1.2, 'line-dasharray': [3, 2] } },
    // Häuser: beim Anschauen als 3D-Klötze. In Navigation/Vorschau (Kamera fährt ständig) setzt MapLibre die Klötze im
    // steilen Tal (z. B. Stuben) auf eine falsche Höhe → sie schweben (Flo 21.12.). Dort darum flache Grundrisse (buildings3d()).
    { id: 'building-flat', type: 'fill', source: 'osm', 'source-layer': 'building', minzoom: 14, layout: { visibility: 'none' },
      paint: { 'fill-color': '#d3dbe6', 'fill-outline-color': '#b7c2d1', 'fill-opacity': 0.95 } },
    { id: 'building', type: 'fill-extrusion', source: 'osm', 'source-layer': 'building', minzoom: 14,
      paint: { 'fill-extrusion-color': '#dfe5ee', 'fill-extrusion-height': ['coalesce', ['get', 'render_height'], 8], 'fill-extrusion-base': 0, 'fill-extrusion-opacity': 0.9 } },
    // Beschriftungen (werden nach dem Laden über die Pisten gelegt)
    { id: 'lbl-water', type: 'symbol', source: 'osm', 'source-layer': 'water_name', minzoom: 12,
      layout: { 'text-field': NAME, 'text-font': FONT.i, 'text-size': 12 }, paint: { 'text-color': '#4a7fb5', 'text-halo-color': '#fff', 'text-halo-width': 1.5 } },
    { id: 'lbl-peak', type: 'symbol', source: 'osm', 'source-layer': 'mountain_peak', minzoom: 10.5, filter: ['==', ['get', 'class'], 'peak'],
      layout: { 'icon-image': 'peak', 'icon-size': 0.5, 'icon-anchor': 'bottom', 'text-field': ['format', NAME, { 'font-scale': 1 }, '\n', {}, ['concat', ['to-string', ['get', 'ele']], ' m'], { 'font-scale': 0.82, 'text-font': ['literal', FONT.r] }],
        'text-font': FONT.b, 'text-size': ['interpolate', ['linear'], ['zoom'], 11, 11, 15, 13], 'text-anchor': 'top', 'text-offset': [0, 0.2], 'text-max-width': 8, 'text-padding': 10,
        'symbol-sort-key': ['-', 0, ['coalesce', ['get', 'ele'], 0]] },
      paint: { 'text-color': '#1f3352', 'text-halo-color': 'rgba(255,255,255,0.95)', 'text-halo-width': 1.8 } },
    { id: 'lbl-place', type: 'symbol', source: 'osm', 'source-layer': 'place', filter: ['any', ['in', ['get', 'class'], ['literal', ['town', 'village']]], ['all', ['==', ['get', 'class'], 'hamlet'], ['>=', ['zoom'], 12.5]]],
      layout: { 'text-field': NAME, 'text-font': FONT.b, 'text-padding': 8, 'text-size': ['match', ['get', 'class'], 'town', 16, 'village', 14, 12], 'text-letter-spacing': 0.02, 'text-max-width': 8,
        'symbol-sort-key': ['match', ['get', 'class'], 'town', 0, 'village', 1, 2] },
      paint: { 'text-color': '#13233d', 'text-halo-color': 'rgba(255,255,255,0.95)', 'text-halo-width': 2 } }
  ],
  sky: { 'sky-color': '#3b82d6', 'horizon-color': '#dcecff', 'fog-color': '#eef5fd', 'sky-horizon-blend': 0.6, 'horizon-fog-blend': 0.5, 'fog-ground-blend': 0.9, 'atmosphere-blend': ['interpolate', ['linear'], ['zoom'], 10, 1, 14, 0.4] }
};
const LABEL_LAYERS = ['lbl-water', 'lbl-peak', 'lbl-place'];
function buildings3d(on) { if (!map.getLayer('building')) return; map.setLayoutProperty('building', 'visibility', on ? 'visible' : 'none'); map.setLayoutProperty('building-flat', 'visibility', on ? 'none' : 'visible'); Bauten.show(on); }

// Gipfel-Symbol (kleines Dreieck) zeichnen
function addPeakIcon(map) {
  const s = 2, W = 22 * s, cv = document.createElement('canvas'); cv.width = W; cv.height = W;
  const x = cv.getContext('2d');
  x.beginPath(); x.moveTo(W / 2, 3 * s); x.lineTo(W - 3 * s, W - 4 * s); x.lineTo(3 * s, W - 4 * s); x.closePath();
  x.fillStyle = '#1f3352'; x.strokeStyle = '#fff'; x.lineWidth = 2.5 * s; x.lineJoin = 'round'; x.stroke(); x.fill();
  map.addImage('peak', { width: W, height: W, data: x.getImageData(0, 0, W, W).data }, { pixelRatio: 2 * s / 2 });
}
