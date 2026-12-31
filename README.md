# Saavli Study Room

An installable, offline-first app for running a study hall: seats, students, fees, attendance, WhatsApp reminders, cash reconciliation and reports. It is built on your **Saavli V3** draft and replaces it. There is no server, no account and no build step you need to run to use it. Everything stays on the device.

## Try it in two minutes

1. Open a terminal in this folder and run `npx serve .` (or use any static web host, see Deploying).
2. Open the address it prints, choose **Explore with demo data** and tap around.
3. When you are ready, open Settings, then Backup and data, then **Leave demo, start fresh**.

## Install it on a phone

The app must be opened over **HTTPS** (every host below gives you that; `localhost` also counts).

- **Android (Chrome):** menu, then Install app. Or tap Install on the card the app shows you.
- **iPhone (Safari):** Share, then Add to Home Screen.

After the first load it works with no internet at all. Updates download quietly and an **Update now** banner appears when a new version is ready.

## Deploying

Upload the folder as it is. All paths are relative, so it also works in a sub-folder.

| Host | How |
| --- | --- |
| GitHub Pages | Push the folder to a repo, Settings, Pages, deploy from the branch. `.nojekyll` is included. |
| Netlify / Cloudflare Pages | Drag the folder in. `_headers` is included, so the service worker is never cached. |
| Any web server | Serve the folder over HTTPS. Do not cache `sw.js` or `index.html` for long. |

Your data lives **in each browser**, under the web address it was opened at. A new address (or a different phone) starts empty, so move data with a backup file (below).

## Coming from V3

- **Same address as V3:** the first screen offers "Bring over your old data" in one tap.
- **A different address:** in V3 download your backup file, then in Saavli open Settings, Backup and data, **Choose a backup file**. The preview shows what will be converted before anything changes. Students, fee history (each payment becomes a numbered receipt), calendar logs, expenses and the waitlist carry over, and every rupee is kept.

## Backups, and what the PIN does

- **Back up now** gives you a JSON file. On a phone it opens the share sheet, so you can send it to yourself on WhatsApp or save it to Drive.
- **Encrypted backup** protects the file with a password you choose (AES-256-GCM, PBKDF2 key). If you forget the password the file cannot be opened by anyone, including us.
- A banner nudges you when your last backup is more than a week old. The app also keeps ten **safety snapshots** on the device (daily, and before any restore or erase) so a wrong tap can be undone.
- The **PIN lock** is a privacy screen that keeps casual eyes out. It does not encrypt what the browser stores. Use encrypted backups when a file leaves the device. When you set a PIN you also get a recovery code, shown once, in case you forget it.

## What is inside

**Run the day.** Today screen that tells you what needs attention (dues, ghost seats, unfinished roll call, free seats that fit someone on the waitlist). Live seat map and a timeline for all seats. Roll call that takes seconds.

**Seats that fill themselves.** The finder suggests the snuggest seat for any timing and can split a request across two seats. **Repack** tidies the hall so whole seats become free, moving only seat numbers, never someone's hours, and never a pinned student. Waitlist matches are offered the moment a seat frees up.

**Money you can trust.** Fees are allocated oldest month first, part payments are tracked per month, advances are counted, and a month only becomes an arrear after your due day. Receipts are numbered, can be voided but never deleted, and share as an image or a PDF. Collecting shows a **UPI QR with the exact amount**. The daily **cash close** compares the cash that should be in the drawer with what you count.

**Receipts on your letterhead.** Settings, then **Receipts and letterhead**, puts the hall's logo, address, phone number and a footer note on every receipt, with a live preview that changes as you type and saves nothing until you press Save. A receipt shows the amount in figures and **in words** ("Rupees One Thousand Two Hundred Fifty Only"), the bank reference (UTR) and who paid. It shares as an image or as a **PDF**: one A5 page, sharp enough to print, whose words can be searched, selected and copied (a bank reference, a name in Marathi) even though the page looks exactly like the picture. See `docs/RECEIPTS.md`.

**Discounts you give by hand.** Settings, then **Fee rules**, lets you say "3 months together earn 5% off", with a live example in rupees at your default fee. Nothing is applied by itself: on the Collect screen, **Pay ahead** buttons choose the months and offer the discount, which stays off until you give it and which you can change in rupees. The student pays the full fee less the discount, the months are settled in full, the receipt (picture, PDF and WhatsApp text) shows both figures, Revenue counts the cash and the fee earned, and voiding the receipt takes the discount away. A month that is already overdue is never discounted. There are no late fees. See `docs/FEE-RULES.md`.

**An admission fee, taken by hand.** Settings, then **Fee rules**, can hold your usual admission fee. The Admit form then has a tick box **Take the admission fee** (off until you tick it, amount changeable for each student), and a student's profile has **Other charges** to take it later. It is a one-time payment with its own receipt (picture, PDF and WhatsApp text), counted as income in the month it is received, and it never changes what the student owes for any month.

**A refundable security deposit, held and settled by hand.** Fee rules can also hold your usual deposit; the Admit form then offers a tick box **Take the security deposit** (off until you tick it), and a student's profile has a **Security deposit** card with the amount held, every record, **Take a deposit** and **Settle and refund**. A deposit is money you hold, **never income**: it does not touch what the student owes, Revenue or "Collected today", and Revenue shows it apart ("Deposits held, not income"). When a student leaves you settle it in one step: some can pay their unpaid fees (oldest months first), some can be kept for a reason you write down, and the rest is handed back, with a **refund voucher** (picture, PDF and WhatsApp text in English, Marathi and Hindi). The day close counts the cash that came in as deposits and went out as refunds, Today reminds you of students who left with a deposit, a student cannot be deleted while you hold theirs, and every step can be cancelled with a reason or undone. See `docs/FEE-RULES.md`.

**Expense budgets.** Settings, then **Expense budgets**, sets a monthly limit for each kind of spending (the expense categories and cleaning services you already use). Nothing is ever stopped. The **Calendar** shows each limit as a bar ("₹5,383 of ₹6,000, ₹617 left"), the expense form shows where a category stands and where it would stand with the amount you are typing, you get a heads-up when an expense takes a category close to its limit (from 80%) or over it, and Today shows one card when anything is over or close. A limit counts what you record as expenses in that calendar month; an empty box means no limit. Saving is one History entry with one Undo (`docs/BUDGETS.md`).

**See the money coming.** **Money outlook** (Fees tab, Today, or search) shows how old the overdue money is (1 to 30, 31 to 60, 61 to 90 and over 90 days), who owes it, with one tap to collect or remind, and a CSV or a copyable summary. It shows how well fees are collected (paid on time, paid late, still unpaid, month by month; who usually pays late) and what next month should bring: a cautious and a likely figure, worked out from how each student has actually paid and how much overdue money usually comes back within a month. Today flags money that is more than 60 days overdue. The overdue total always equals the arrears on the Fees tab; a test checks it to the rupee.

**Match a bank statement.** **Match a statement** (Fees tab, or search) reads a bank or UPI statement (a CSV, pasted rows, or the credit alerts your bank sends) and finds who paid, so you do not type each payment. The money is sorted into four piles: **Ready** (the payer is clear and the amount is exactly what the student owes: record them together), **To check** (one payment at a time, with the likely students and why), **In books** (it matches a receipt you already recorded: link it, nothing is recorded twice) and **Settled**. A match is only a proposal: nothing is saved until you approve it, one Undo takes back a whole batch, and a bank reference can sit on one receipt only, so the same transfer can never pay twice. The statement is read on the device and never stored; only the reference and the payer's name go on the receipt. Excel and PDF files are not read (save as CSV or paste the rows). See `docs/STATEMENTS.md`.

**Try a price change before you make it.** The **Price lab** (Fees tab, or search "price" or "break-even") answers "if I raise the fees by ₹100, am I better off?" Choose a rise or a cut (an amount or a percentage), tick which fees change, and see the income now and after, and **how many students can leave before the rise stops paying** (with a table for 0, 1, 2 and more leavers). Beside your guess it shows what your own records say: how many students typically leave and join in a month, who is at risk, who usually pays late, who is waiting for a seat. **Change fees** then applies it in one step: each student's new fee starts from the first month they have not paid in full (so months paid ahead keep their price), past months and receipts are never touched, new admissions can pay the new price too, a WhatsApp fee notice can go out in each student's language, and one Undo takes it all back. Trying things out writes nothing. The **Break-even** tab takes the monthly cost of running the hall and shows what a seat-hour costs and earns, how full the hall must be, and how many students that is. See `docs/PRICE-LAB.md`.

**Spot trouble early.** The **ghost radar** flags students who paid for a seat but stopped coming, with a 14-day footfall bar. **Message Studio** writes reminders in English, Marathi or Hindi, to the student or the parent, one tap per person with a sent tracker.

**History you can check.** Every change is written to a journal with the exact before and after, who made it and when. Settings, then **History and verification**, shows it in plain words (filter by money, students, hall or undo; open any entry for the detail). A button checks that the data still agrees with its history, and **undo and redo** work across many steps. Each receipt image and each backup carries a short **ledger seal** (`#4821 · 9f3a1c07`) that can be matched against the history later. See `docs/JOURNAL.md` for how it works and what it can and cannot prove.

**Reports.** Revenue on a cash-received or fees-earned basis, expenses, net, active students over time, payment modes and CSV exports. A printable monthly report. **QR seat stickers** that open the seat when staff scan them.

**Also:** command palette (`Ctrl/Cmd+K`), dark mode, privacy mode that blurs money and names, rate card by hours, team members with "acting as", cleaner and expense logs, Android back button closes sheets, works on phone and desktop.

### Fixed from V3

Dates no longer shift by a day in India (UTC bug). The Due Day setting now does something. No hard-coded years. Names and notes are escaped everywhere, so nothing typed can break the page or run as code. Re-admitting a phone number that is already active no longer wipes data. Zoom is allowed. Lists are not silently cut off. "Mark as arrears" is now a proper void with a reason. Revenue is counted by the month a payment was for as well as the month it arrived. No CDN dependencies: charts, QR, fonts and icons are bundled so it works offline. CSV exports are quoted correctly and safe to open in Excel.

## Shortcuts and links

`?seat=12` opens seat 12 (that is what the stickers use). Home-screen shortcuts use `?action=admit`, `collect`, `rollcall`. Only a fixed list of actions can be started from a link.

## Developing

```
npm install        # dev tools only: Tailwind, Chart.js, QR, icons, font
npm test           # unit tests: fees, V3 migration, change journal, undo, upgrades, money outlook, bank statements, price lab, receipts and PDF, fee rules, one-time charges, the security deposit and expense budgets (Node 20+)
npm run build      # recompiles the CSS and writes sw.js with a fresh version
npm start          # serves the folder
```

Run `npm run build` after changing anything under `js/`, `css/` or `index.html`, so every installed copy picks up the change. `npm run build:icons-png` and `npm run build:screenshots` need Playwright (`npm i -D playwright`).

Layout: `js/engine.js` (seats and fees, pure functions), `js/ops.js` (every change, audit-logged and undoable), `js/store.js` (IndexedDB, snapshots, tab sync, undo), `js/core/*` (change journal: hashing, patches, verification, plain-language explanations; the plug-in registry; versioned data upgrades), `js/lib/*` (pure calculations: money outlook, reading and matching bank statements, price changes and break-even, the PDF writer, amounts in words, letterhead rules, fee rules), `js/views/*` (one file per screen). There is no framework or bundler. `docs/ARCHITECTURE.md` explains how to add a feature and how data formats are upgraded; `docs/JOURNAL.md` explains the journal; `docs/STATEMENTS.md` explains statement matching; `docs/PRICE-LAB.md` explains the price lab; `docs/RECEIPTS.md` explains receipts, the letterhead and the PDF; `docs/FEE-RULES.md` explains the discounts you give by hand.

## Honest limits

- No sync between devices. One phone is the master; use backups to move data.
- WhatsApp messages open WhatsApp with the text filled in. You tap send, the app cannot send on its own.
- The UPI QR requests an exact amount, but the app cannot see whether the payment arrived. Confirm in your UPI app, then record it.
- Browsers can clear storage of sites that are never installed. Install the app and keep backups.
- Data written by a newer version of the app is never opened by an older one: backups are refused with a message, and a window that is out of date stops and offers a copy of the data instead of writing over it.
- The next-month figure is an **estimate**, not a promise: it learns from the last 6 months of payments, says how much history it rests on, and gives no number until a month has finished. It cannot know about students who have not joined yet or who are about to leave.
- The history check is **tamper-evident, not tamper-proof**. It finds a changed amount, a deleted payment or a rewritten entry made behind the app's back, but it cannot stop someone who can run code in the browser and rewrites the data and the history together. The seals on receipts and in backups are what such a rewrite cannot match.
- "Who made this change" is only as reliable as the **acting as** selector; it is not a login. Attendance marks are not part of the history, and backups carry the seal, not the history itself.
- A receipt PDF is a picture of the receipt with its words laid over it invisibly: it can be searched and copied but not edited, and it has no digital signature (the printed ledger seal vouches for the hall's records, not for the paper).
- The automatic checks on GitHub run in Chromium only (Chrome, Edge, Chrome on Android). Safari on iPhone and Firefox have not been tested. Where a browser cannot draw rounded corners (Safari before 16) receipts get square ones; where it cannot draw the receipt at all, the share button says so.

## Testing

- `npm test` runs the unit tests and the **golden master**: a scripted month of hall operations (admissions, payments, voids, seat moves, leaving, undo) whose exact result is stored in `tests/golden/ops-scenario.json`. If a change alters a single rupee or field, this test fails. After an intended change, regenerate it with `GOLDEN_UPDATE=1 node --test tests/golden.test.mjs` and review the difference.
- `npm run test:e2e` runs the browser flows in `tests/e2e`: every screen in light and dark, offline use, hosting from a sub-folder, accessibility, speed with 650 students, backup and restore. It needs Playwright with Chromium and axe-core: `npm i --no-save playwright axe-core && npx playwright install chromium`. Run a single flow with `npm run test:e2e -- fees`. The flows that make PDFs (receipts, print) also read them back with `qpdf` and poppler's `pdftotext` and `pdfinfo` when those are installed (`sudo apt install qpdf poppler-utils`); without them those checks are skipped.
- GitHub runs both on every push (`.github/workflows/ci.yml`) and also checks that the committed `css/styles.css`, `sw.js` and `js/version.js` match `npm run build`.

## Roadmap

`docs/ENTERPRISE-ROADMAP.md` holds the latest review of the app, the gaps between it and an enterprise-grade tool, and a backlog of ideas with impact and effort for each. `docs/DESIGN-PROPOSAL.md` describes how the first round of new features will be built.
