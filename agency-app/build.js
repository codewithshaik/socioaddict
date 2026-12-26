/* Only needed after changing src3d/. The app itself has no build step. */
import { build } from 'esbuild';
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
await build({ stdin: { contents: "export { create, ROOMS } from './src3d/office.src.js'; export { city } from './src3d/city.js';", resolveDir: import.meta.dirname }, bundle: true, minify: true, format: 'esm', outfile: 'public/vendor/office.js', legalComments: 'inline' });
mkdirSync('public/vendor', { recursive: true });
for (const s of ['latin', 'latin-ext']) copyFileSync(`node_modules/@fontsource-variable/overpass/files/overpass-${s}-wght-normal.woff2`, `public/vendor/overpass-${s}.woff2`);
writeFileSync('public/vendor/LICENSES.txt', 'three.js 0.188.0\n\n' + readFileSync('node_modules/three/LICENSE', 'utf8') + '\n\nOverpass font\n\n' + readFileSync('node_modules/@fontsource-variable/overpass/LICENSE', 'utf8'));
/* The globe: dots on land and the middle of each country, from Natural Earth (public domain) through world-atlas. */
import { feature } from 'topojson-client'; import { geoContains, geoCentroid } from 'd3-geo';
const load = f => JSON.parse(readFileSync(`node_modules/world-atlas/${f}.json`)), land = load('land-110m'), world = load('countries-110m'), earth = feature(land, land.objects.land), dots = [];
for (let i = 0; i < 7000; i++) { const lat = Math.asin(1 - 2 * (i + .5) / 7000) * 180 / Math.PI, lon = ((i * 137.50776) % 360) - 180; if (lat > -60 && geoContains(earth, [lon, lat])) dots.push(Math.round(lon * 10) / 10, Math.round(lat * 10) / 10); }
const ALIAS = { 'United States': 'United States of America', 'Bosnia & Herzegovina': 'Bosnia and Herz.', 'Czechia': 'Czechia', 'Congo - Kinshasa': 'Dem. Rep. Congo', 'Congo - Brazzaville': 'Congo', 'Dominican Republic': 'Dominican Rep.', 'Myanmar (Burma)': 'Myanmar', 'Türkiye': 'Turkey', 'Trinidad & Tobago': 'Trinidad and Tobago', 'Côte d’Ivoire': "Côte d'Ivoire" }, SMALL = { SG: [103.8, 1.35], BH: [50.5, 26], HK: [114.2, 22.3], MT: [14.4, 35.9], MU: [57.5, -20.3], MV: [73.2, 4.2] };
const named = new Intl.DisplayNames(['en'], { type: 'region', fallback: 'none' }), mid = Object.fromEntries(feature(world, world.objects.countries).features.map(f => [f.properties.name, geoCentroid(f).map(x => Math.round(x * 10) / 10)])), places = { ...SMALL };
for (let a = 65; a < 91; a++) for (let b = 65; b < 91; b++) { const c = String.fromCharCode(a, b), n = named.of(c), p = n && (mid[ALIAS[n] ?? n]); if (p) places[c] = p; } places.US = [-98, 39]; places.FR = [2.5, 46.6];
writeFileSync('public/vendor/world.json', JSON.stringify({ dots, places }));
writeFileSync('public/vendor/LICENSES.txt', readFileSync('public/vendor/LICENSES.txt', 'utf8') + '\n\nGlobe: Natural Earth (public domain), prepared with world-atlas (ISC, Michael Bostock).\n');
