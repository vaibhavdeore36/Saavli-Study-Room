# Saavli: design proposal for the first round

Written 2026-12-19, after the review in `ENTERPRISE-ROADMAP.md`.

Decisions already made by the owner:

- **Scope:** only Saavli (owner plus a few staff).
- **Data:** on-device first, sync across phones later.
- **First round:** Money, Automation and insight, Student experience. (People and access is not in this round.)
- **Cost:** strictly free, no card, no paid services.

## 1. What the first round delivers

| Step | Theme | Feature | Where the owner meets it |
| --- | --- | --- | --- |
| M0 | Safety net | Automatic tests on every push (CI), the end-to-end test scripts moved into the repo, contrast fix, data-format version 14 | Nothing visible. It keeps every later step from breaking money |
| M1 | Money | **Match deck**: upload a bank or UPI statement and swipe through the credits, each with a best-guess student | Revenue, Money tools |
| M1 | Money | Arrears aging (0-30, 31-60, 61+ days), collection efficiency and next-month income forecast | Revenue, Money tools |
| M1 | Money | **Price lab**: "fee up ₹100 and three leave: what is my net?", break-even occupancy, income per seat-hour | Revenue, Money tools |
| M1 | Money | Receipts as PDF with the hall letterhead | Share receipt |
| M1 | Money | Money history: before and after values on fee changes, voids and deletions (my addition, small) | Student profile |
| M2 | Automation and insight | **Owner briefing**: today in plain words, shareable to WhatsApp | Top of Today |
| M2 | Automation and insight | **Retention radar**: ghost radar grown into a risk score where every flag says why, plus seat-map lenses (now, fees, risk, tenure) | Roll call, Today map |
| M2 | Automation and insight | **Notices and vacancy forecast**: record "leaving on the 20th", see which seats free up in 30 days, pre-offer them to the waitlist | Student profile, Today |
| M2 | Automation and insight | Demand heatmap (hour by weekday) with "sell the empty hours" suggestions | Insights |
| M2 | Automation and insight | **Type to do**: the search bar understands "Rohan paid 1500 UPI" and offers to record it | Search (Ctrl/Cmd+K) |
| M3 | Student experience | **QR ID card** per student, scan to mark arrival and again for leaving (camera scanner in the app) | Student profile, Roll call |
| M3 | Student experience | **Leads pipeline**: enquiry, trial day, waiting, admitted or lost, with follow-up dates and a conversion funnel | Students, Leads |
| M3 | Student experience | Streaks, badges, monthly topper card to share, referral tracking, exam date and countdown | Student profile |

Left out of this round on purpose: staff logins, roles and approvals, sync, parent portal, automatic WhatsApp or Telegram sending (they need sync, paid services or both), late-fee rules, Hindi and Marathi screens, encrypting stored data with the PIN. All stay on the roadmap.

## 2. Three ways to build it

| | A. Fast add-ons | B. Rebuild the core first | C. Clean modules plus a safety net (recommended) |
| --- | --- | --- | --- |
| Idea | Bolt each feature onto the current files in the current style | Redesign how every change is recorded (tamper-proof journal), split the code into modules, then build features | Build each feature as its own tested module. Leave the proven core alone. Add the safety net first and the few small hooks that make sync cheaper later |
| First visible feature | Soonest | Latest | Soon (after a short safety-net step) |
| Risk to existing money logic | Medium: `engine.js`, `ops.js` and `today.js` keep growing | High: every write path changes | Low: new logic lives in new files with its own tests |
| Effort to add staff logins and sync later | High: retrofit everything | Low | Medium: ids and timestamps are already there, the journal is added then |
| Code health | Gets heavier | Best | Good |
| Verdict | Fine for one or two features, wrong for this many | Right if sync and roles were chosen now. They were not | Best fit for "on-device first, sync later" and a tight free-tier budget |

## 3. Approach C in detail

### Files

```
js/hooks.js            NEW  tiny registry so features add their own Today alerts, search commands and seat-map lenses
js/lib/                NEW  pure logic, no screen code, each with unit tests
  aging.js  recon.js  pricing.js  risk.js  forecast.js  demand.js
  brief.js  nlp.js  streaks.js  pdf.js  scan.js
js/views/              new screens: insights, recon (match deck), moneytools, idcard, leads
tests/                 unit tests next to the existing ones, plus tests/e2e (money, accessibility, overflow, offline, speed at 650 students)
.github/workflows/     ci.yml: build, unit tests, end-to-end flows, accessibility scan on every push
```

Existing screens change only to register with `hooks.js` (a few dozen lines in total) and to add their entry points.

### Data (version 14, additive, old backups open unchanged)

| Where | New field | Used for |
| --- | --- | --- |
| Student | `qr` (random check-in token), `examDate`, `noticeOn` (announced leaving date), `referredBy` | ID card, countdown, vacancy forecast, referrals |
| Payment | `ref` (UTR or reference), `src` (`stmt` when matched from a statement) | Statement matching without double-recording |
| `S.attOut[date][studentId]` | leaving time (`HH:MM`) | Real hours on seat, demand heatmap |
| `S.recon` | rows already seen (hash to payment id or "ignored"), capped | Importing the same statement twice is harmless |
| Waitlist entry | `stage`, `source`, `trial`, `lostReason` (`followUp` already exists) | Leads pipeline |
| Activity entry | `before`, `after` on money operations | Money history |
| Settings | briefing options, alert thresholds, `deviceId` | Briefing, sync later |

All new records carry ids and created or updated stamps, so a later sync layer can adopt them without a rewrite.

### Definition of done for every step

Build passes, unit tests pass (the 18 existing ones plus the new ones), end-to-end flows pass, accessibility scan shows no violations, every screen stays under 150 ms with 650 students, screenshots checked at 360 px, 390 px and desktop width, and the work is pushed to `main`.

## 4. How the headline features work

- **Match deck.** Pick a CSV from your bank or UPI app (or paste the rows). Credits become cards. Each card shows amount, date and narration, plus the best guess: for example "Rohan Patil, December fee, ₹1,200 (amount and name match)". Confirm records the payment as UPI with the reference. "Someone else" opens a student picker. "Not a fee" ignores it for good. Nothing is recorded without a tap.
- **Owner briefing.** A short paragraph built from data the app already has: what came in, who owes what, who has gone quiet, seats freeing up, and one suggested action. One tap shares it to WhatsApp.
- **Retention radar.** Each student gets a score from plain rules: missed days in a row, drop in recent attendance, late payments, first-month drop-off window, exam date passed, announced notice. The list shows the reasons next to each name and offers the right message in the student's language. It is a ranking by transparent rules, not a trained prediction, and it can be checked against the hall's own leavers.
- **Vacancy forecast.** Known facts first (announced notices), guesses second (risk-weighted), clearly separated. Seats freeing up are matched to the waitlist and leads before the day arrives.
- **Type to do.** The search bar tries to read a sentence as an action: payment, expense, present, find. It shows what it understood and waits for Enter. A rule-based parser, no cloud AI, works offline.
- **QR ID card.** A printable sheet of cards (hall name, student, seat and time, QR) and a shareable image. Scanning with the phone's camera opens the app and marks arrival. An in-app scanner does the same continuously at the desk, and a second scan marks leaving.

## 5. Risks and honest limits

- **Statements.** CSV and pasted rows only. PDF statements cannot be read. I can build against common bank and UPI layouts and synthetic samples, but I cannot see real ones from here, so the first real file needs your try-out (names and amounts can be changed before sharing).
- **Scores and forecasts** are estimates and are labelled as such.
- **Scanner.** Needs camera permission. The browser's built-in barcode reader is not available everywhere, so a small decoder library will be bundled (I will check current browser support before building this). A shared photo of a card could be scanned by someone else, so keep scanning at the desk where staff can see who is standing there.
- **CI.** GitHub may refuse a push that adds a workflow file when the token lacks that permission. If so, I will give you a two-minute copy-and-paste step in the GitHub website instead.
- **Cannot be checked from my workspace:** that GitHub Pages is live, real phone camera behaviour, real WhatsApp behaviour.

## 6. Order of work and checkpoints

M0, then M1, M2, M3 (the order can change on request). Inside a milestone each feature is built, tested and pushed on its own, so if the usage limit is reached the repo always holds a working app and this file shows what is next.
