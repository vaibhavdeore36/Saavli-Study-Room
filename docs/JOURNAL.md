# The change journal and the History screen

Every change to the hall's data is written to a **journal** on the device, in the same database transaction as the data itself.
The **History** screen (Settings → History and verification, the command palette, Today → See all, or a student's profile) reads it:
what changed, who did it, when, exactly what it was before and after, and a button that checks the data still agrees with the history.

## What the owner gets

- **A full audit trail** that is more than a list of messages: each entry keeps the exact before and after of everything it touched.
  A payment, a fee change, a voided receipt, a seat move, a day close, a setting. Open an entry to read it in plain words.
- **Multi-step undo and redo** built on the same entries (see `undo()` in `js/store.js`). Receipt numbers are never reused, even after an undo.
- **A check that catches edits made outside the app**: someone editing the browser's stored data, or the history itself.
- **A seal** you can print, copy and keep: `#4821 · 9f3a1c07` says "when this was written, the history stood at change 4821 with this fingerprint".
  It is printed on every receipt image and saved inside every backup. Settings → History → *Check a seal from a receipt or a backup* tells you whether a seal belongs to this history.
- **A restore preview that tells you what you would lose**: "made at change #4790; the 31 changes since then are not in this backup".

## How it works

1. **Entries.** Each commit that changes data adds one entry: `{ seq, t, by, dev, kind, op, text, ref?, act?, of?, ch?, prev, hash }`.
   `ch` is a *patch* (`js/core/diff.js`): a list of `{ p: path, o: 'set' | 'add' | 'del', a: after, b: before }`. Lists of records with ids (students, payments,
   expenses, waitlist...) are addressed by id (`#abc123`), so a patch says "payment X was added to student Y", not "item 14 changed".
   `by` is the team member selected under "acting as"; `dev` is a random id of this browser.
2. **The chain.** `hash = SHA-256(prev hash + canonical entry)` (`js/core/sha256.js`, `canon` in `js/core/journal.js`). Change any past entry and its hash,
   and every hash after it, stops matching.
3. **Checkpoints.** A checkpoint records a *fingerprint of all the data* (`st`): the SHA-256 of the whole state (without volatile parts such as attendance).
   One is written when the app starts and finds none, and at the first start of each new day. A hall that leaves the app open for days gets one right after the first change made on a
   new day, and after any run of about 300 changes without one, so checking never has to look far back. Whole-data events (loading demo data, restoring a backup, erasing,
   changes too large to patch) are checkpoints too, and record the fingerprint of the data before (`bh`) and after (`st`).
4. **The check** (`verifyHistory` in `js/store.js`, `verifyChain` / `verifyDeep` in `js/core/journal.js`):
   - the *chain* check recomputes every hash and the links between them, and compares the end with the sealed head;
   - the *deep* check takes the data as stored now and **undoes every entry back to the latest checkpoint** (all the way to the first with "Check everything"),
     then compares the result with the fingerprint recorded there. If the stored data, or any patch, was altered, the fingerprints differ and the report names the entry.
5. **Storage.** Entries live in the existing IndexedDB `kv` store under keys `j:<10-digit seq>`, written in one transaction with the state. If the browser refuses storage,
   the app keeps the chain in memory and says so. Open tabs share one chain through the `saavli-sync` broadcast channel.
6. **Cost.** Recording a payment takes about 4 ms with the demo data and 25 ms with 650 students (a budget of 80 ms is enforced in `tests/e2e/perf.mjs`).

## What it proves, and what it does not

It is **tamper-evident**, not tamper-proof.

- ✔ A rename, a deleted payment, a changed amount or a rewritten entry made directly in the browser's storage (developer tools, a script, another program with access to the profile) is detected, and the report points at the first entry that no longer fits.
- ✔ A receipt or backup you gave out earlier can be matched against the history later. If history before that point was rewritten, the fingerprint no longer matches.
- ✘ Someone who can run code in this browser **and** knows how the chain works can rewrite the data, the entries and the hashes together, and the check will pass. Nothing on one device can prevent that. The seals printed on receipts and kept in backups are the defence: they live outside the device, so a rewritten history cannot match them.
- ✘ **Who** did a change is as reliable as the "acting as" selector. It is an attribution aid, not a login.
- ✘ Attendance and the "recent activity" list are not part of the chain (attendance is high-volume and recreated daily). Everything else that carries money or people is.
- ✘ The journal is not inside backups (the seal is). Restoring a backup on a new phone starts a new history there, and the first entry says so.
- ✘ Undoing an old entry on its own is refused when later changes depend on it (for example, undoing a payment that has since been voided). Undo works from the most recent change backwards.

## Where the code is

| File | Job |
| --- | --- |
| `js/core/sha256.js` | Synchronous SHA-256 (about 25 ms per MB), checked against the FIPS test vectors |
| `js/core/diff.js` | Patches: `diff`, `invert`, `applyPatch` (with conflict detection) |
| `js/core/journal.js` | `Ledger` (chain, checkpoints, pending writes), `verifyChain`, `verifyDeep`, `parseSeal` |
| `js/core/explain.js` | Turns an entry into plain-language lines; classifies entries for the filters |
| `js/store.js` | Writes entries with the data, `readJournal`, `verifyHistory`, `matchSeal`, undo and redo |
| `js/views/history.js` | The History screen |
| `tests/core-*.test.mjs`, `tests/undo.test.mjs` | Unit tests, including tampering cases |
| `tests/e2e/journal.mjs`, `history.mjs`, `undo-redo.mjs` | The same in a real browser |

## Planned

- **Compaction**: keep at least 1,000 entries and 400 days, fold older ones into a `compact` marker that carries the last hash and a fingerprint, so the history stays small on a hall that runs for years.
- A **weekly seal digest** the owner can send to themselves (a one-line message), as a cheap external anchor.
