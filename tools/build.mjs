// Production build: compile Tailwind, stamp a content hash into js/version.js, generate sw.js with the precache list.
// Usage: npm run build   (add --no-css to skip the Tailwind step)
import { readFileSync, writeFileSync, readdirSync, statSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { execSync } from 'node:child_process';
import { join, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

process.chdir(fileURLToPath(new URL('..', import.meta.url)));
if (!process.argv.includes('--no-css')) execSync('npx tailwindcss -c tailwind.config.js -i src/tailwind.css -o css/styles.css --minify', { stdio: 'inherit' });

const walk = (d) => readdirSync(d).flatMap((f) => { const p = join(d, f); return statSync(p).isDirectory() ? walk(p) : [p]; });
const posix = (p) => p.split(sep).join('/');
const files = ['index.html', 'manifest.webmanifest', 'css/styles.css',
  ...walk('icons').map(posix), ...walk('js').map(posix), ...walk('vendor').map(posix), ...walk('fonts').map(posix)].sort();

const h = createHash('sha256');
for (const f of files) if (f !== 'js/version.js') { h.update(f); h.update(readFileSync(f)); }
const version = h.digest('hex').slice(0, 10);
writeFileSync('js/version.js', `export const BUILD = '${version}';\n`);

const precache = ['./', ...files];
const sw = readFileSync('tools/sw.template.js', 'utf8').replaceAll('__VERSION__', version).replace('__PRECACHE__', JSON.stringify(precache, null, 2));
writeFileSync('sw.js', sw);
const total = files.reduce((a, f) => a + statSync(f).size, 0);
console.log(`build ${version}: ${files.length} files precached (${(total / 1024).toFixed(0)} KB)`);
