// End-to-end runner: serves a copy of the app, runs every flow in a real browser and reports one line per flow.
//   node tests/e2e/run.mjs                run everything
//   node tests/e2e/run.mjs fees profile   run only flows whose file name contains one of the words
// Needs Playwright with Chromium (npm i --no-save playwright axe-core; npx playwright install chromium) and a built app (npm run build).
import http from 'node:http';
import { spawn } from 'node:child_process';
import { cpSync, existsSync, mkdtempSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url)), ROOT = path.resolve(HERE, '../..');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.woff2': 'font/woff2', '.txt': 'text/plain' };

if (!existsSync(path.join(ROOT, 'sw.js')) || !existsSync(path.join(ROOT, 'css/styles.css'))) { console.error('The app is not built yet. Run: npm run build'); process.exit(2); }
// Serve a copy so flows that rewrite sw.js never touch the repository.
const SITE = mkdtempSync(path.join(tmpdir(), 'saavli-site-'));
for (const f of ['index.html', 'manifest.webmanifest', 'sw.js', 'css', 'js', 'icons', 'vendor', 'fonts', 'screenshots']) if (existsSync(path.join(ROOT, f))) cpSync(path.join(ROOT, f), path.join(SITE, f), { recursive: true });
const OUT = process.env.E2E_OUT || path.join(tmpdir(), 'saavli-e2e'); mkdirSync(OUT, { recursive: true });

function serve(prefix = '') {
  const srv = http.createServer((req, res) => {
    let p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    if (prefix) { if (!p.startsWith(prefix)) { res.writeHead(404).end('not found'); return; } p = p.slice(prefix.length - 1); }
    if (p.endsWith('/')) p += 'index.html';
    const file = path.join(SITE, path.normalize(p));
    if (!file.startsWith(SITE) || !existsSync(file) || !statSync(file).isFile()) { res.writeHead(404).end('not found'); return; }
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream', 'Cache-Control': /sw\.js$|index\.html$/.test(file) ? 'no-cache' : 'max-age=60' });
    res.end(readFileSync(file));
  });
  return new Promise((r) => srv.listen(0, '127.0.0.1', () => r({ srv, port: srv.address().port })));
}
const root = await serve(), sub = await serve('/saavli/');
const env = { ...process.env, SAAVLI_ORIGIN: `http://127.0.0.1:${root.port}`, SAAVLI_SUB: `http://127.0.0.1:${sub.port}/saavli/`, SAAVLI_SITE: SITE, E2E_OUT: OUT, TZ: 'Asia/Kolkata' };

const VERBOSE = process.argv.includes('-v') || process.env.E2E_VERBOSE === '1'; // -v prints every check line
const want = process.argv.slice(2).filter((a) => a !== '-v');
const flows = readdirSync(HERE).filter((f) => /^[a-z0-9-]+\.mjs$/.test(f) && f !== 'lib.mjs' && f !== 'run.mjs').sort().filter((f) => !want.length || want.some((w) => f.includes(w)));
const run = (file) => new Promise((resolve) => {
  const t0 = Date.now(); let out = '';
  const ch = spawn(process.execPath, [path.join(HERE, file)], { env, cwd: ROOT });
  ch.stdout.on('data', (d) => { out += d; }); ch.stderr.on('data', (d) => { out += d; });
  const timer = setTimeout(() => { out += '\nFAIL  timed out after 240 s\n'; ch.kill('SIGKILL'); }, 240_000);
  ch.on('close', (code) => { clearTimeout(timer); resolve({ file, code, out, secs: ((Date.now() - t0) / 1000).toFixed(1) }); });
});

let failed = 0;
for (const f of flows) {
  const r = await run(f);
  const tally = (r.out.match(/(\d+)\/(\d+) checks passed; console issues: (\d+)/) || []);
  const fails = r.out.split('\n').filter((l) => /^FAIL/.test(l));
  const ok = r.code === 0 && !fails.length && tally.length > 0;
  if (!ok) failed++;
  if (VERBOSE) console.log(r.out.split('\n').filter((l) => /^(PASS|FAIL|NOTE)/.test(l)).map((l) => `      ${l}`).join('\n'));
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${f.padEnd(24)} ${tally.length ? `${tally[1]}/${tally[2]} checks, ${tally[3]} console issues` : 'no result line'}  (${r.secs}s)`);
  if (!ok) console.log(r.out.split('\n').filter((l) => /^(FAIL|\[|Error|\s+at )/.test(l) || /Error/.test(l)).slice(0, 14).map((l) => `      ${l}`).join('\n') || r.out.slice(-1500));
}
root.srv.close(); sub.srv.close(); rmSync(SITE, { recursive: true, force: true });
console.log(`\n${flows.length - failed}/${flows.length} flows passed. Screenshots: ${OUT}`);
process.exit(failed ? 1 : 0);
