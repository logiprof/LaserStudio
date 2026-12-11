// Assemble l'application en un seul fichier HTML autonome (hors-ligne) : dist/index.html
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const r = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');
const fontDir = (pkg) => require.resolve(`@fontsource/${pkg}/package.json`).replace(/package\.json$/, 'files/');
const FONTS = {
  'Roboto': ['roboto', 'roboto-latin-400-normal.woff'],
  'Roboto Bold': ['roboto', 'roboto-latin-700-normal.woff'],
  'Oswald': ['oswald', 'oswald-latin-500-normal.woff'],
  'Bebas Neue': ['bebas-neue', 'bebas-neue-latin-400-normal.woff'],
  'Playfair Display': ['playfair-display', 'playfair-display-latin-700-normal.woff'],
  'Pacifico': ['pacifico', 'pacifico-latin-400-normal.woff'],
  'Great Vibes': ['great-vibes', 'great-vibes-latin-400-normal.woff'],
  'Caveat': ['caveat', 'caveat-latin-600-normal.woff'],
};
const fonts = {};
for (const [name, [pkg, file]] of Object.entries(FONTS)) fonts[name] = readFileSync(fontDir(pkg) + file).toString('base64');
const opentype = readFileSync(require.resolve('opentype.js/dist/opentype.min.js'), 'utf8');
const js = [
  opentype,
  'window.__FONTS=' + JSON.stringify(fonts) + ';',
  r('./src/data.js'), r('./src/engine.js'), r('./src/app.js'),
].join('\n;\n').replace(/<\/script/gi, '<\\/script');
const html = r('./src/index.html').replace('/*STYLE*/', () => r('./src/style.css')).replace('/*SCRIPT*/', () => js);
mkdirSync(new URL('./dist/', import.meta.url), { recursive: true });
writeFileSync(new URL('./dist/index.html', import.meta.url), html);
console.log('dist/index.html', (html.length / 1024).toFixed(0) + ' Ko');
