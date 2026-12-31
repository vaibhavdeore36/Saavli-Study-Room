# Saavli Study Room: enterprise roadmap

Status: **in progress**. Written on 2026-12-19 after a full review of the app at commit `72e3504`; the Progress table says what has been built since.
Nothing under "Backlog" is built unless the Progress table lists it or the item says *exists*.

## Progress

Decisions taken: Saavli only; on-device first (no sync yet, see section 3); priorities Money, then Automation and insight, then Student experience; strictly free, no card; **rebuild the core first**, money first. Last updated 2026-12-31.

| Backlog item | What was built | Commit |
| --- | --- | --- |
| E1, E2 | GitHub Actions on every push (build, unit tests, golden master, browser flows, accessibility, speed) and the flows moved into the repo | `d01e9fe` |
| A2 | Tamper-evident change journal, multi-step Undo and Redo, the History screen in plain words, daily checkpoints, the ledger seal on receipts and backups (`docs/JOURNAL.md`) | `5a6768c`, `6daa2a4`, `b2aaa20`, `8f35808` |
| (platform) | Feature registry, versioned data upgrades and a write-stop for newer data (`docs/ARCHITECTURE.md`) | `2daf02f` |
| B2 | Money outlook: overdue aging, collection habits, next-month forecast | `9501212` |
| B1 | Match a bank statement: read it, find who paid, record or link with one Undo (`docs/STATEMENTS.md`) | `53341a2` |
| B3 | Price lab: a rise or a cut tried first, who can leave, break-even, applied in one step (`docs/PRICE-LAB.md`) | `0e5b71c` |
| B5 | Receipts on the hall's letterhead (logo, address, phone, footer note), the amount in words, and as a searchable PDF (`docs/RECEIPTS.md`) | `db562a0` |
| B4 | Fee rules, all applied by hand: the advance-payment discount, the admission fee, and the refundable security deposit with its settlement, refund voucher and cash-drawer lines (`docs/FEE-RULES.md`) | `9b63593`, `c60b4d0`, `1f11da1` |
| B6 | Expense budgets: a monthly limit for each kind of spending, shown on the Calendar, under the expense form, as a heads-up when an expense takes a category close or over, and on Today (`docs/BUDGETS.md`) | the commit that adds `docs/BUDGETS.md` |

The Money step of section 4 (B1, B2, B3, B5) is now complete. Next in that order: Automation and insight (C1 to C3), then Student experience (D1, D2, D4), then Trust (E3, E4, E5). B4 (fee rules) and B6 (budgets) were chosen by the owner as the next money work: the advance-payment discount, the admission fee and the refundable security deposit are built (`docs/FEE-RULES.md`); budgets (B6) are built too (`docs/BUDGETS.md`). The owner decided there are no late fees and no scholarships, waivers or referral credits, and that every rule is applied by hand.

## 1. Review: where the app stands

### What is already strong (measured, not guessed)

| Check | Result |
| --- | --- |
| Speed with the demo hall (50 students, 47 seats) | Every screen renders in about 30 to 100 ms |
| Speed with a hall 13 times bigger (650 students, 325 seats) | Still 30 to 100 ms per screen (seat timeline 97 ms, revenue 69 ms, fees 48 ms) |
| Size of the saved data | 0.19 MB for the demo, 0.94 MB for 650 students. Saving takes about 4 ms |
| Accessibility scan (axe-core, WCAG 2 A/AA and best practice, 7 screens, light and dark, 390 px wide) | One issue type: low contrast on the small count inside the tinted filter chips (Seats and Fees, dark theme). 6 spots, one cause |
| Offline | Installs, then runs with no internet |
| Tests | 18 unit tests (fee engine, V3 migration) pass |

So the engine does not need rewriting to serve a much bigger hall. The work is around it.

### Gaps that stop it being "enterprise"

| Area | Today | Why it matters |
| --- | --- | --- |
| Several devices | Each browser keeps its own copy. One phone is the master and data moves by backup file | Two staff phones means two copies that drift apart |
| Who is who | "Acting as" is a name picker, not a login. The PIN is a privacy screen and does not encrypt what the browser stores | Anyone holding an unlocked phone can edit or delete anything, as anyone |
| Audit trail | The newest 500 actions, as text with a name and time. No before and after values, no link to the exact record, and it lives inside the same data file it describes | Cannot answer "what was this fee before, and who changed it?" |
| Automation | Every reminder is a tap that opens WhatsApp with the text filled in. Nothing runs on its own | The owner's time is the bottleneck |
| Safety net for changes | No CI and no end-to-end tests in the repo (the test scripts used during development live outside it) | A mistake can reach every installed phone unnoticed |
| Language | Screens are English only. Message Studio already writes in English, Marathi and Hindi | Staff may prefer Marathi or Hindi screens |
| Attendance detail | One arrival time per student per day, no check-out | Real hours on seat and peak-hour views need in and out times |
| Leads | Only a waitlist. No enquiry, trial or follow-up tracking | Filling empty seats starts before someone reaches the waitlist |
| Anti-framing header | `frame-ancestors 'none'` is in `_headers`, which GitHub Pages ignores (a page-level CSP tag cannot carry it) | Minor, there is no server session to hijack. Netlify or Cloudflare Pages would restore it |

Already in the app, so not on the backlog: command palette (Ctrl/Cmd+K), ghost-seat radar, seat finder with split and Repack, seat tags, waitlist matches on Today, numbered voidable receipts, UPI QR with the exact amount, daily cash close, seat QR stickers, team members with "acting as", printable monthly report.

## 2. Backlog

**Impact:** H high, M medium, L low. **Effort:** S one focused session, M a few sessions, L a milestone of its own.
**Needs:** *Device* works on the phone alone and costs nothing. *Sync* needs a shared online database. *Paid* needs a paid service.

### A. People and access

| # | Idea | Impact | Effort | Needs |
| --- | --- | --- | --- | --- |
| A1 | Staff logins and roles (Owner, Manager, Front desk, Accountant read-only). Each person signs in and sees only what their role allows | H | L | Sync |
| A2 | Tamper-evident audit trail: every change stores who, when, which record, and before and after values. Entries are chained with a hash so edits to history are detectable. A History tab on each student and payment | H | M | Device (stronger with Sync) |
| A3 | Approvals: voids, waivers and expenses above a limit wait in an owner queue | M | M | Sync |
| A4 | Staff shifts and cleaner payroll: attendance becomes a monthly salary and posts as an expense | M | M | Device |

### B. Money

| # | Idea | Impact | Effort | Needs |
| --- | --- | --- | --- | --- |
| B1 | Statement reconciliation: upload the bank or UPI statement (CSV). The app matches credits to students by amount, reference and name and lists the unmatched ones. This closes the gap that the app cannot see UPI payments today | H | M | Device |
| B2 | Arrears aging (0-30, 31-60, 61+ days), collection efficiency and next-month income forecast | H | S | Device |
| B3 | Price simulator and break-even ("fee up by ₹100 and three students leave: what is net?"), cost per seat-hour, occupancy needed to break even | M | S | Device |
| B4 | Fee rules: late fee, discount, scholarship, referral credit, security deposit and refund on leaving | M | M | Device |
| B5 | Receipts as PDF with the hall letterhead (today they share as an image) | M | S | Device |
| B6 | Budget per expense category with alerts | L | S | Device |

### C. Automation and insight

Explainable rules that run on the device. No black box, and every flag says why.

| # | Idea | Impact | Effort | Needs |
| --- | --- | --- | --- | --- |
| C1 | Owner briefing: a short digest of dues, arrears, expiries, empty seats and absentees, shareable to WhatsApp (Today already shows the raw items) | H | S | Device |
| C2 | Renewal-risk score: extend the ghost radar (attendance only today) with late payments, plan end and seat history. An "at risk" list with a ready message | H | M | Device |
| C3 | Vacancy forecast: use leaving dates and spells to show seats freeing up in the next 30 days and pre-offer them to the waitlist | M | S | Device |
| C4 | Demand heatmap (hour by weekday) with "sell the empty hours" suggestions such as half-day or night plans | M | M | Device (best with D1 check-out data) |
| C5 | Quick-add by sentence or voice ("Rohan paid 1500 UPI"): parsed, shown for confirmation, then recorded. A rule-based parser, not a cloud AI | M | M | Device |
| C6 | Scheduled messages and a daily briefing sent to the owner on Telegram | M | M | Sync plus a scheduler (see section 3) |

### D. Student experience

| # | Idea | Impact | Effort | Needs |
| --- | --- | --- | --- | --- |
| D1 | Student QR ID card (printable) and an in-app camera scanner for the front desk: scan to mark arrival, scan again to mark leaving | H | M | Device |
| D2 | Enquiry to trial to admit pipeline: lead source, follow-up date, trial pass, conversion funnel | H | M | Device |
| D3 | Read-only link for a student or parent showing fee status and attendance | M | M | Sync |
| D4 | Streaks and badges ("30 days present", hall topper of the month) and referral rewards | M | S | Device |
| D5 | Exam countdown: an exam date per student (today "exam" is only a category label) and an exam-season demand view | L | S | Device |

### E. Platform and trust

| # | Idea | Impact | Effort | Needs |
| --- | --- | --- | --- | --- |
| E1 | GitHub Actions on every push: build, unit tests, end-to-end flows and accessibility scan | H | S | A token allowed to push workflow files |
| E2 | Move the end-to-end test scripts into the repo | H | S | Device |
| E3 | Real lock: encrypt the saved data with a key derived from the PIN or a passkey (fingerprint or face), so a lost phone or browser profile is not an open book. The recovery code that already exists stays | H | M | Device |
| E4 | Import the existing student register (CSV or Excel) with column mapping and a preview, so a hall can leave paper or Excel | H | M | Device |
| E5 | Hindi and Marathi screens (string tables and a language switch) | M | M | Device |
| E6 | Several halls: a hall switcher and one owner dashboard across branches | depends on scope | L | Sync |
| E7 | Maintenance and incident log (AC, Wi-Fi, power) with photos, plus a cleaner checklist | L | S | Device |
| E8 | Fix the chip-count contrast issue | M | S | Device |
| E9 | Backup upgrades: reminder to share the backup, one-tap send to Drive or WhatsApp, a "test my backup" check | M | S | Device |
| E10 | Packaged Android app (Trusted Web Activity) for the Play Store | L | M | Paid (store fee) |

## 3. Free-tier backend options

Checked on 2026-12-19 against the official Firebase and Supabase documentation. Limits change, so re-check before relying on them.

| Option | What is free | Watch out for |
| --- | --- | --- |
| Firebase, Spark plan | No card needed. Sign-in methods have no cost and no user cap. Cloud Firestore has a free daily quota (50,000 reads and 20,000 writes). A 47-seat hall should stay far below that (estimate) | Cloud Functions, which run scheduled or server-side jobs, need the paid Blaze plan with a card on file |
| Supabase, free project | A hosted database with sign-in | A free project is paused after 7 days of low activity. It can be restored, but staff would find the app dead after a quiet week. Paid plans do not pause |
| No backend | Everything stays on the device. Phones exchange encrypted backup files | One phone remains the master |

## 4. Proposed order of work (tentative, final order after the decisions below)

Every milestone ends the same way: build, unit tests, end-to-end flows, accessibility scan, then a push to GitHub.

1. **Foundation:** E1, E2, E8, then A2. The safety net comes first so later work cannot silently break things.
2. **Money intelligence:** B1, B2, B3, B5.
3. **Automation:** C1, C2, C3.
4. **Student experience:** D1, D2, D4.
5. **Trust:** E3, E4, E5.
6. **Multi-user** (only if sync is chosen): A1, A3, the sync layer and D3. This changes the data model, so if it is chosen it moves to the front.

## 5. Decisions needed

Asked on 2026-12-19:

1. **Scope:** only Saavli (owner and staff), several halls you own, or a product other hall owners can sign up for?
2. **Data:** keep it on one phone, or sync across devices with staff logins?
3. **Priorities:** which of the four themes (people and access, money, automation, student experience) come first?
4. **Budget:** strictly free with no card, free quotas with a card on file, or paid services allowed?

## 6. How the work is protected from the usage limit

The work happens in small milestones. Each one is committed and pushed to `main` as soon as it passes its tests, so everything finished is safe in the repo even if the usage limit is reached. Helper agents are used only when they save more than they cost. This file shows what is done and what is next.
