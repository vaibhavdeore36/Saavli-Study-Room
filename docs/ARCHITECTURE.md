# How the app is built, and how to add a feature

Everything runs in the browser. There is no server, no framework and no bundler: plain ES modules, Tailwind compiled to one CSS file, and a service worker that precaches the lot. The data lives in IndexedDB on the device.

## The pieces

| Where | What it is |
| --- | --- |
| `js/engine.js` | Seats and fees as pure functions. No screen code, no storage. |
| `js/ops.js` | Every operation that changes data (admit, pay, void, move a seat, close a day...). Each one is audit-logged and goes through `mutate()`. |
| `js/store.js` | The state `S`, IndexedDB, snapshots, tab sync, undo and redo, and the guards described below. |
| `js/core/` | Infrastructure with no knowledge of the hall: `sha256`, `diff` (patches), `journal` (the hash chain), `explain` (entries in plain words), `registry` (plug-in points), `migrations` (data formats). |
| `js/views/` | One file per screen or sheet. Each registers its actions with `register({...})` from `ui.js`; `views/index.js` lists the tabs and imports every feature module. |
| `js/lib/` | Where the logic of a feature goes (pure functions, no DOM), as features arrive. |
| `tests/` | Unit tests next to the code they test, a golden-master money scenario, and browser flows in `tests/e2e/`. |

A change travels one way: a view calls an op, the op changes `S` inside `mutate()`, `commit()` records the patch in the journal (see `JOURNAL.md`), and the state and the journal entry are written to IndexedDB in one transaction.

## Adding a feature

1. **Logic first.** Put the calculation in `js/lib/<feature>.js` as pure functions of the state, and test it in `tests/<feature>.test.mjs`. Anything that touches money also gets a step in the golden-master scenario (`tests/scenario.mjs`).
2. **A screen.** Add `js/views/<feature>.js`. Register its actions, build its sheet with `openSheet`, and import it from `views/index.js`. Reuse the helpers in `ui.js` and `parts.js` and the classes in `src/tailwind.css`.
3. **Plug in, don't edit other screens.** Ask the registry to show your feature where people look (the Money outlook, `js/views/outlook.js`, does exactly this at the bottom of the file):

   ```js
   import { registry } from '../core/registry.js';
   registry.register('attention', { id: 'money.aging', order: 20, provide: () => oldDues().length ? [{ tone: 'warn', icon: 'hourglass', title: '...', text: '...', act: 'openOutlook', tab: 'overdue', btn: 'Review' }] : [] });
   registry.register('commands', { id: 'money.commands', provide: () => [{ label: 'Overdue money by age', icon: 'hourglass', words: 'aging arrears overdue', run: () => actions.openOutlook({ tab: 'overdue' }) }] });
   ```

   | Point | Shown in | An item is |
   | --- | --- | --- |
   | `attention` | Today, "Needs your attention" | `{ tone, icon, title, text, act, btn }` (optional `id`, `f`, `tab`, `date` go to the button) |
   | `commands` | Search and commands (Ctrl/Cmd+K) | `{ label, icon, run }` (optional `words` for search) |

   A contribution that throws, or returns a malformed item, is skipped and noted in `registry.faults`; it cannot blank Today or the search. `order` sets the position, `enabled` is a kill switch. A new point is one entry in `POINTS` in `core/registry.js` plus the screen that asks for it with `registry.collect(point, ctx)`.
4. **Data.** A new optional field needs nothing but a default in `emptyState()` or `DEFAULT_SETTINGS()`: `normalize()` fills it for older data. A change to what existing records look like needs a **migration step** (below).
5. **Tests in the browser.** Add a flow to `tests/e2e/` (see `lib.mjs`), keep the console clean, and run the whole suite with `npm run test:all` before pushing. `npm run build` regenerates the service worker list and the version.

## A worked example: the Money outlook

| Piece | Where | What it does |
| --- | --- | --- |
| Logic | `js/lib/receivables.js` | `aging` (overdue money by age, per student), `narrow` (one or more age groups), `collection` (paid on time, late or not at all, per month), `usuallyLate`, `recovery` (how much overdue money comes back within 30 days) and `forecast` (next month, from each student's own habit pulled towards the hall's average). Pure functions of the state: pass `today` and the result can be reproduced. |
| Tests | `tests/receivables.test.mjs` | Exact numbers on a small hall made by hand, the same checks on the demo hall, and boundary days (due today, last day of the month, 30 days ahead). |
| Screen | `js/views/outlook.js` | A sheet with three tabs. Sums are worked out once per change of data and day, however often the screen or Today asks. |
| Plug-ins | bottom of `outlook.js` | An `attention` item on Today (money over 60 days overdue) and three `commands` for search. |
| Browser flow | `tests/e2e/outlook.mjs` | Compares every number on screen with the calculation and with the fee engine's own arrears. |

The calculation reads the fee engine's rules (`feeFor`, `spellMonths`, `paidMap`, the due day), never its own copy, so the overdue total equals the arrears on the Fees tab. A test enforces it for a hand-made hall and for the demo hall.

## A worked example: matching a bank statement

This one reads something from outside, proposes changes and writes only what the owner approves (`docs/STATEMENTS.md` explains it for users).

| Piece | Where | What it does |
| --- | --- | --- |
| Reading | `js/lib/statement.js` | `readStatement` turns a CSV, pasted rows or bank alert messages into credits (date, amount, reference, payer, words). Pure: text in, credits out. A manual column map is accepted when the columns cannot be told for certain. |
| Matching | `js/lib/matching.js` | `matchAll` scores each credit against each student (mobile number, payer seen before, name words, amount) and sorts it into `sure`, `check`, `booked`, `done`, `ignored` or `none`. Reads the state, changes nothing. |
| Saving | `js/ops.js` | `recordFromStatement`, `linkReceipts`, `dismissCredits`, `restoreCredit`: the only writers. A bank reference may be on one live receipt only; a long list is saved in steps of 400 so each stays undoable. |
| Data | `payment.ref`, `payment.payer`, `payment.src`, `recon.dismissed` | Optional fields with defaults in `emptyState()`/`normalize()`, so no migration. The statement itself is never stored. |
| Screen | `js/views/match.js` | Add, column check and four piles. Module state is thrown away when the sheet closes. |
| Plug-ins | bottom of `match.js` | A `commands` entry for search. The Fees tab has a button. |
| Tests | `tests/statement*.test.mjs`, `tests/matching.test.mjs`, `tests/e2e/match.mjs` | Bank layouts, scoring on a small hall and on the demo hall (never a wrong "sure"), undo and History wording, and the whole flow in a browser. |

The shape to copy for any import: **parse (pure) -> propose (pure) -> approve (the owner) -> write through one op -> undo and History for free.**

## A worked example: trying a price change

This one answers "what if?" with arithmetic the owner can follow, lets them play without writing anything, and then does the whole thing in one undoable step (`docs/PRICE-LAB.md` explains it for users).

| Piece | Where | What it does |
| --- | --- | --- |
| Logic | `js/lib/pricing.js` | `ladder` (who pays what), `whatIf` (income after a rise or cut, the table of leavers, break-even leavers), `plan` (student by student: new fee and the month it starts), `movement` and `loggedCosts` (the hall's own history), `breakEven` (what a seat-hour costs and how full the hall must be). Pure functions of the state with a `today` argument. |
| Saving | `js/ops.js` | `applyFeeChange` is the only writer: up to `FEE_CHANGE_MAX` students, their fee schedules and optionally the default fee, the rate card and the planning cost, in the same step. Above the cap it writes nothing. |
| Screen | `js/views/lab.js` | Two tabs. What the person is trying lives in module state and is thrown away with the sheet; typing repaints only the regions below the input, so the cursor stays. |
| Message | `js/views/msg.js` | A `feeNotice` template in English, Marathi and Hindi. |
| Plug-ins | bottom of `lab.js` | Two `commands` entries for search; the Fees tab has a button. |
| Tests | `tests/pricing.test.mjs`, `tests/e2e/lab.mjs` | Exact numbers on a hall of 30 made by hand, properties on the demo hall, the cap, and the screen compared with the calculation in a browser. |

The shape to copy for any "what if": **compute (pure) -> let the owner play (writes nothing) -> confirm in words -> apply through one op -> Undo, History and a message for the people affected.**

## A worked example: a file people take away (the receipt PDF)

A screen is for the owner; a file is for someone else, so it has to be right on its own, in a program we do not control (`docs/RECEIPTS.md` explains it for users).

| Piece | Where | What it does |
| --- | --- | --- |
| Words | `js/lib/words.js` | `rupeesInWords`: the amount in the Indian system ("Rupees One Lakh Fifty Thousand Only"). Pure, and tested by reading the words back into the number. |
| File format | `js/lib/pdf.js` | `buildPdf`: numbers and bytes in, bytes out; one page holding a picture and the same words as invisible text. No DOM, no clock, no random numbers, so the same input is always the same file. |
| Drawing | `js/views/receipt.js` | `renderReceipt` draws the receipt once on a canvas. The image share (scale 1), the PDF (scale 2), the Settings preview and the sample all use it, so they cannot disagree. It measures on a scratch canvas first, because the height depends on the text, and can record every word it draws for the PDF's hidden layer. |
| Screen | `js/views/letterhead.js` | Settings with a live preview from the real renderer, fed the unsaved form values (`over`), and the logo reader that keeps the stored picture small. |
| Settings | `js/store.js`, `js/core/explain.js` | Four new fields with empty defaults, which `store.js` merges into data saved by an older version, so no upgrade step is needed, and cleans with `js/lib/letterhead.js` whenever data is loaded or restored, so a damaged backup cannot carry an oversize logo or text. History words them ("a picture" for the logo). |
| Tests | `tests/words.test.mjs`, `tests/pdf.test.mjs`, `tests/e2e/receipt.mjs` | Our own decoder reads the picture back, and independent programs (`qpdf`, poppler) read the file, when installed. |

The shape to copy for any file the hall hands out: **draw it once, in one function -> write the bytes with pure code -> check them with somebody else's tool.**

## A worked example: a rule that changes how a payment is made (the advance discount)

A new money rule is easy to get wrong in the books, so the aim is to teach the existing books **nothing new** (`docs/FEE-RULES.md` explains it for users).

| Piece | Where | What it does |
| --- | --- | --- |
| The idea | `js/ops.js` (`pushPayment`) | The discount lives **inside the payment that earned it** (`discount`, `discBy`, `discNote`). `alloc` still covers each month at the full fee, so balances, arrears, aging, the forecast and statement matching are right without a change. `amount` stays the cash, so day close and "cash received" are right too. Voiding the payment removes its discount automatically, and one Undo takes it all back. |
| Rules | `js/lib/feerules.js` | Pure: clean the rules (`cleanTiers`), check what was typed and say what is wrong (`checkTiers`), choose the rule (`tierFor`), quote (`advanceQuote`) and share a discount over months to the rupee (`splitDiscount`, largest remainder, tested with a property test). |
| The guard | `js/ops.js` (`discountPlan`) | The one place that decides whether a discount is allowed: cash plus discount must equal what all the months owe, and the discount must be inside the months it is for. It runs **before** `mutate`, so a refusal writes nothing (no payment, no receipt number, no History entry). |
| The two views of revenue | `js/engine.js` (`earnedIn`, `discountTotal`) | Cash basis is untouched. The "fee earned" basis asks `earnedIn(payment, month)` (the fee less the discount for that month) instead of reading `alloc` directly. Both ignore anything that is not a positive number, so a damaged backup cannot create money. |
| Settings | `js/store.js`, `js/core/explain.js` | One new setting with an empty default, merged into older data and cleaned on every load and restore, so no upgrade step is needed. History words it ("5% off for 3 months or more"). |
| Screens | `js/views/feerules.js`, `js/views/collect.js` | Settings with a live example and plain-words errors; Collect with the choice, the fixed amount and a payment QR that is redrawn as the amount changes. |
| Tests | `tests/feerules.test.mjs`, `tests/e2e/feerules.mjs` | Rules and books in Node; the whole flow in a browser, including the PDF and the WhatsApp text. |

The shape to copy for any rule that touches the money: **put it inside a record the books already understand -> guard it in the op, before anything is written -> make every number that reads the record go through one small helper.**

## A worked example: money you hold for someone (the security deposit)

A deposit cannot live inside a payment: every payment is income, and a deposit is not. So it is the one money record that gets **a list of its own**, and the rest of the app is taught only what that list means (`docs/FEE-RULES.md` explains it for users).

| Piece | Where | What it does |
| --- | --- | --- |
| The idea | `js/ops.js` (`takeDeposit`, `settleDeposit`, `voidDeposit`) | An optional `deposits` list on the student: `in` when taken, `out` when settled. A settlement does not invent a new kind of income: it **makes ordinary payments** (the fees it pays, in the usual `alloc` form, and an amount kept) and flags them `fromDeposit`, so balances, arrears, Revenue and statement matching are right without a change. Cancelling a settlement voids exactly the payments it made. |
| Rules | `js/lib/charges.js` | Pure: what is held (`heldOf`, which counts only valid positive amounts), what a settlement may do (`settleCheck`, with every refusal in plain words), and how a deposit record reads as a receipt (`asReceipt`, `refundRows`). It imports nothing from the app except the rupee formatter. |
| The guards | `js/ops.js` | Everything is checked **before** `mutate`: a refusal writes nothing. A student who holds a deposit cannot be deleted; a payment made from a deposit cannot be voided alone; a deposit already settled cannot be cancelled first. |
| Cash | `js/engine.js` (`cashFlow`, `depositsHeld`) | The drawer is the one number that must count money that is **not** income: `cashFlow` keeps collections (payments) and the drawer (collections, deposits taken, refunds paid) as separate figures, and skips payments made from a deposit so the same money is never counted twice. |
| Words | `js/core/explain.js`, `js/views/receipt.js`, `js/views/msg.js` | History, the receipt, the refund voucher and the WhatsApp text (three languages) each learned the deposit through the same kind table, not through special cases. |
| Screens | `js/views/deposits.js` (and small additions to the profile, Admit, Revenue, Today, day close and Mark as left) | The card, the settle sheet that follows what is typed without redrawing, the list of deposits held, and two entries in the registry (an attention card and a search command) so Today and search needed no change of their own. |
| Tests | `tests/deposit.test.mjs`, `tests/e2e/deposit.mjs`, `tests/e2e/a11y.mjs` | Rules and books in Node; the whole flow in a browser; the screens scanned for accessibility. |

The shape to copy for money that is **not** income: **give it a list of its own -> let a settlement turn into ordinary records instead of inventing new ones -> keep "what the drawer holds" and "what was earned" as two different numbers.**

## A worked example: a feature that only watches (expense budgets)

A limit on spending changes no record, so it needs no new kind of record: one small setting and one function that every screen asks (`docs/BUDGETS.md` explains it for users).

| Piece | Where | What it does |
| --- | --- | --- |
| The idea | `settings.budgets` in `js/store.js` | A plain `{ category: whole rupees }` setting with an empty default, merged into older data and cleaned on every load and restore (`cleanBudgets`), so no upgrade step is needed. Expenses stay exactly where they were (`calendarLogs`). |
| Rules | `js/lib/budgets.js` | Pure: clean saved limits, check typed ones with the mistake in words (`checkBudgets`), where spending stands (`standing`: fine, close from 80%, over), the sentence for it (`standingText`), spending and the usual amount by month, and the ordered rows (`budgetRows`). No screens, no storage, no clock. |
| The one question | `js/engine.js` (`budgetStatus`) | Every screen asks this one function for a month, so the Calendar, the hint, the toast and Today can never disagree. |
| The write | `js/ops.js` (`setBudgets`) | One `mutate`: one journal entry, one History entry, one Undo ("Budgets"). Opening the sheet, typing and every hint write nothing. |
| Words | `js/core/explain.js` | History says each limit added, changed or removed, and "Monthly budgets removed". |
| Screens | `js/views/budgets.js` | The sheet (a status under each box that follows what is typed without redrawing the boxes), the rows for the Calendar card, the hint and heads-up for the expense form, and two registry entries (an attention card on Today and a search command), so Today and search needed no change of their own. The Calendar and Settings call three small exports. |
| Tests | `tests/budgets.test.mjs`, `tests/e2e/budgets.mjs`, `tests/e2e/a11y.mjs` | Rules and books in Node; the whole flow in a browser; the screens scanned for accessibility. |

The shape to copy for a feature that only watches: **store one small setting -> compute the status in one pure function that every screen calls -> let the screens read it and add nothing to the books.**

## Data formats and upgrades

The stored data carries a format number, `schema` (`SCHEMA` in `store.js`, currently 13, the first). `core/migrations.js` holds the steps that turn format N into N + 1:

```js
{ from: 13, to: 14, note: 'Every student gets a check-in token.', up(state) { for (const s of state.students) s.qr ||= newToken(); } }
```

- `up()` edits a private copy and must be safe to run twice. `note` is shown to the owner in the restore preview and in the history entry that records the upgrade.
- `normalize()` runs the steps for anything it loads: the device's own data, a backup file, a safety snapshot. A step that fails leaves the original untouched.
- Add a unit test with a small sample of format N, then raise `SCHEMA`. `tests/core-migrations.test.mjs` fails if a step is missing or out of order.

**Newer data is never touched by older code.** A backup from a newer format is refused with a clear message. If the device itself holds newer data (an out-of-date window, a rolled-back deployment), the app stops and shows a screen with *Reload* and *Download a copy of my data*; from that moment nothing is written, so the stored data stays exactly as it was. The same stop applies when an upgrade fails. `tests/e2e/upgrade.mjs` proves each case against the real storage.

## Rules that keep the money trustworthy

- Money moves only through ops in `ops.js`, so it is always audit-logged, journaled and undoable.
- Receipts are numbered once and never reused, even after an undo. Voided receipts stay.
- Anything the hall hands out (a receipt image, a receipt PDF, a printed report) is drawn by one function, so two forms of the same thing cannot say different things. A voided receipt is never shown as paid.
- Features add their own records and fields; they never rewrite another feature's.
- A new view of existing money (aging, forecasts, reports) is computed from the engine's rules and must agree with the Fees tab to the rupee; it stores nothing of its own.
- Anything read from outside (a statement, a file) is a **proposal** until the owner accepts it, and only the fields a receipt needs are kept, never the source.
- A bank reference may be on one live receipt only, so the same transfer cannot pay twice. A voided receipt gives its reference back.
- A change must stay inside what the journal can take back: one step of at most 1,000 students for a fee change (`FEE_CHANGE_MAX`), and the screen says so before it asks. An Undo button that cannot work is worse than no button.
- A change that touches many records is saved in steps of at most 400 (`BATCH` in `ops.js`): the journal keeps one change under about 300 KB, and a bigger one could not be undone.
- If a change alters a single rupee in the golden scenario, the test fails and the difference must be reviewed before it is accepted.
