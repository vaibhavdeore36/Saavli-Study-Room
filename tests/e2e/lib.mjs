// Shared helpers for the end-to-end flows. The runner (run.mjs) starts the servers and passes their addresses in the environment.
import { createRequire } from 'node:module';
import { mkdirSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import path from 'node:path';

const { chromium } = createRequire(import.meta.url)('playwright');
export const ORIGIN = process.env.SAAVLI_ORIGIN || 'http://127.0.0.1:8123';
export const URL_ = `${ORIGIN}/index.html`;
export const SUB = process.env.SAAVLI_SUB || 'http://127.0.0.1:8125/saavli/';
export const SITE = process.env.SAAVLI_SITE || process.cwd();
export const SP = process.env.E2E_OUT || path.join(tmpdir(), 'saavli-e2e');
mkdirSync(SP, { recursive: true });

/**
 * E2E_NOW=2027-01-03T10:00:00+05:30 runs the flow as if it were that moment (the browser's clock starts there and keeps running).
 * The demo hall is built relative to today, so this is how to check that nothing depends on the day of the month or the year.
 */
export const NOW = process.env.E2E_NOW ? new Date(process.env.E2E_NOW) : null;
export const thisYear = () => (NOW || new Date()).getFullYear();
export const fakeClock = async (ctx) => { if (NOW) await ctx.clock.install({ time: NOW }); return ctx; };

export async function launch({ w = 390, h = 844, opts = {} } = {}) {
  const b = await chromium.launch();
  const ctx = await fakeClock(await b.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 1, locale: 'en-IN', timezoneId: 'Asia/Kolkata', acceptDownloads: true, ...opts }));
  const pg = await ctx.newPage(); const errs = [];
  pg.on('console', (m) => { if (['error', 'warning'].includes(m.type())) errs.push(`[${m.type()}] ${m.text()}`); });
  pg.on('pageerror', (e) => errs.push('[pageerror] ' + e.message));
  await pg.addInitScript(() => { window.print = () => { window.__printed = (window.__printed || 0) + 1; }; });
  return { b, ctx, pg, errs };
}

let n = 0, bad = 0;
export const check = (name, ok, extra = '') => { n++; if (!ok) bad++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : '  ' + extra}`); };
/** Prints the tally and sets a failing exit code when any check failed. Console warnings are reported, not failed. */
export const summary = (errs = []) => {
  console.log(`\n${n - bad}/${n} checks passed; console issues: ${errs.length}`);
  for (const e of errs.slice(0, 8)) console.log(`NOTE  console: ${e.split('\n')[0].slice(0, 300)}`); // the runner shows NOTE lines with -v
  process.exitCode = bad ? 1 : 0;
};
/** True when a command-line tool (pdftotext, pdftoppm ...) is installed, so flows can skip checks that need it. */
export const have = (cmd) => spawnSync('sh', ['-c', `command -v ${cmd}`]).status === 0;
/** A named step that never throws: a failure becomes a failed check. */
export const step = async (name, fn) => { try { await fn(); check(name, true); } catch (e) { check(name, false, String(e.message || e).split('\n')[0]); } };
/** Today as the page sees it (the browser context runs in Asia/Kolkata). */
export const pageToday = (pg) => pg.evaluate(() => new Date().toLocaleDateString('en-CA'));
