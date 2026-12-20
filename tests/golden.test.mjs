// Golden master. A scripted scenario runs through every write operation with a frozen clock and seeded randomness.
// The final state (ids replaced by stable tokens) and the numbers derived from it must stay identical when the core is
// refactored. Regenerate only for an intended change:  GOLDEN_UPDATE=1 node --test tests/golden.test.mjs
process.env.TZ = 'Asia/Kolkata';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { runScenario } from './scenario.mjs';

const GOLDEN = new URL('./golden/ops-scenario.json', import.meta.url);

test('the golden scenario produces the stored state and numbers', () => {
  const got = runScenario();
  assert.equal(got.wasUndoable, true); assert.equal(got.label, 'Deleted Chitra R. Rao');
  assert.ok(got.state.students.some((s) => s.name === 'Chitra R. Rao'), 'undo brought the deleted student back');
  const text = `${JSON.stringify({ state: got.state, derived: got.derived }, null, 1)}\n`;
  if (process.env.GOLDEN_UPDATE === '1' || !existsSync(GOLDEN)) { writeFileSync(GOLDEN, text); console.log('golden file written'); return; }
  assert.equal(text, readFileSync(GOLDEN, 'utf8'), 'state drifted from tests/golden/ops-scenario.json');
});

test('the scenario is deterministic (two runs give the same result)', () => {
  assert.deepEqual(runScenario().state, runScenario().state);
});
