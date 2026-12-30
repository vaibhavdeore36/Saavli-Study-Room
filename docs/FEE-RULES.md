# Fee rules: discounts and charges you decide by hand

Saavli never changes what a student owes, and never charges anything, on its own. A fee rule is something **you** decide to give or take, student by student, at the counter. This page covers the rules the app has today, what each one does to the books, and what it deliberately leaves out.

The code is `js/lib/feerules.js` (the discount rules), `js/lib/charges.js` (the one-time charges), `js/views/feerules.js` (the Settings screen), `js/views/collect.js` (the Collect screen), `js/views/charges.js` (the form for the admission fee and the deposit), `js/views/deposits.js` (the deposit card, the settle sheet and the list of deposits held) and the handling in `js/ops.js` (`pushPayment`, `recordCharge`, `takeDeposit`, `settleDeposit`, `voidDeposit`, `admitStudent`) and `js/engine.js` (`discountTotal`, `earnedIn`, `depositsHeld`, `cashFlow`).

## What is included, and what is not

| Rule | State |
| --- | --- |
| **Advance-payment discount**: pay several months together, get a percentage off | Included, below. |
| **Admission fee**: a one-time fee, separate from the monthly fee | Included, below. |
| **Security deposit**: money held for a student and settled when they leave | Included, below. |
| Late fees | **Not included, by the hall's choice.** A month still only becomes an arrear after the due day, with no extra charge. |
| Scholarships, one-month waivers, referral credits | Not included, by the hall's choice. |
| Rules that apply by themselves to a list of students | Not included: every rule is applied by hand. |

## The advance-payment discount

### Setting it up

Settings, then **Fee rules** (or search for "fee rules" or "discount"). A rule says "this many months together earn this percentage off":

- **Months together**: a whole number from 2 to 36.
- **Discount (%)**: from 0.5 to 50, in whole or half percents (5, 7.5, 12.5).
- One rule for each number of months. With several rules, paying more months together earns the rule with the most months that the payment reaches (3 months at 5% and 6 months at 10%: five months earn 5%, six earn 10%).

Under the rules a box shows what they mean **in rupees at your default fee** ("3 months together: pay ₹1,710 instead of ₹1,800 (₹90 off)"), so you see rupees and not only percentages. Nothing is saved until you press Save. A mistake is explained in plain words and nothing is saved: "Rule 2: months together must be a whole number from 2 to 36", "Two rules are for 3 months", "the discount must be from 0.5% to 50%, in whole or half percents, like 5 or 7.5". Removing every rule switches the discount off. Saving is one step in History ("Advance-payment discount set: 5% off for 3 months or more") and can be undone.

### At the counter

With rules saved, the **Collect** screen gains:

- **Pay ahead** buttons, one for each rule ("3 months 5% off"). Pressing one chooses the months that are already pending, plus the next 3 months (more months are listed as needed, up to 36 ahead), and switches the discount on, because the button says so.
- **More months** next to the month buttons, to list four more months ahead.
- When the months chosen reach a rule: a box **Advance discount** with the rule in words, and two choices, **No discount** and **Give ₹90 off**. The discount is **off until you give it**; choosing months by hand never gives it by itself.
- When it is on: the **Discount (₹)** box, filled in with the rule's amount, which you can change (give ₹100 instead of ₹90, or ₹0). The **Amount received** is then fixed to the full fee of the chosen months less the discount, and cannot be edited, so a discount always settles the months in full. The button, the amount and the UPI QR follow what you type. A discount as large as the months owe is refused on the spot, with the reason.
- Before the months reach a rule, a one-line hint says how many months earn a discount.

**Pending months are never discounted.** The discount is a percentage of the months paid ahead: the month that is due and the months to come. A month that is already overdue is paid at the full fee in the same payment, and the screen says so. This keeps the discount for paying in advance and stops it becoming a way to reduce what is already owed late.

### What it does to the books

A discounted payment is **one payment**. It settles the months at the **full fee** and receives **less cash**. Nothing else in the app had to learn a new idea:

| Where | What it shows |
| --- | --- |
| The payment | `amount` is the cash received; `discount` the rupees given; `discBy` the share on each month ahead; `discNote` the reason ("Advance payment"). `alloc` still covers each month at the full fee. A plain payment has none of these fields. |
| Balances, arrears, aging, forecast, statement matching | Unchanged: the months are paid in full, so they do not owe. |
| A student's **Total paid** | The cash that came in (full fees less discounts). |
| **Day close** and "Cash received" on Revenue | The cash. |
| **Fees earned** on Revenue | Each month at its fee less the discount given for it, so a month paid with a discount earns the lower figure. |
| Revenue | An **Advance discounts given** chip appears when there were any in the year. |
| The student's payments, the Fees tab, Revenue's list | A small "₹90 discount" next to the payment. |
| History | "₹1,710 from Aarav Patil (UPI) — Jan to Mar 2027, after a ₹90 advance discount". The per-month split is bookkeeping and is not shown. |

**Voiding** a discounted receipt takes the discount away with it: the months owe again and nothing is counted as given. **Undo** takes the whole payment back in one step; Redo brings it back with its discount.

### The receipt

The receipt picture and PDF show **Full fee** and **Discount** (with the reason) above the amount box, and the amount received is the cash. The WhatsApp receipt text says it next to the amount, in English, Marathi and Hindi: "₹1,710 (after a ₹90 advance discount)".

### Safeguards

- The discount is accepted only if the **cash plus the discount equals what all the chosen months owe**, so a discount can never leave a month part-paid or give away money that was not owed. Anything else is refused with a message, before anything is written: no payment, no receipt number used, no History entry.
- The discount must be more than nothing and less than what the months ahead owe (a discount as big as the fee would be a waiver, which is not offered).
- A damaged or hand-edited backup cannot turn a discount into extra money: only positive numbers count, rules that do not fit are dropped when a backup is loaded, and a backup made before this feature simply has no rules.

## The admission fee

A one-time fee, separate from the monthly fee. The hall can set a **usual amount** (Settings, then **Fee rules**, then "Usual admission fee"; leave it empty if you take none) and takes the fee **by hand, student by student**. Nothing adds it by itself.

### Taking it

- **When admitting a student.** If a usual amount is set, the Admit form has a tick box **Take the admission fee**, **off until you tick it**. Ticking fills in the usual amount (change it for this student) and a "Paid by" choice. The admission fee and the first monthly payment are written together, in one History entry; the monthly payment is written last so its receipt stays the newest, and that is the one the WhatsApp button offers first.
- **Later.** The student's profile has an **Other charges** button, and the Collect screen has an "Admission fee instead?" link. The form asks for the amount (the usual one is filled in), how it was paid, a bank reference when it was not cash (the same transfer cannot be recorded twice, here or as a fee), the date and a note. If the student already has an admission fee, the form warns "already received on ... Record another only if this is a second charge" and still lets you.
- **Amounts** are whole rupees from 1 to ₹10,00,000. A slip with a zero too many is refused in plain words and nothing is written.

### What it does to the books

An admission fee is **one payment** with `kind: 'admission'`, no months and nothing allocated, so nothing in the fee books had to learn a new idea:

| Where | What it shows |
| --- | --- |
| Balances, arrears, aging, forecast | Unchanged: it pays no month. |
| A student's **Total paid** | Monthly fees only. The payment list shows the admission fee with an **Admission fee** label and no month. |
| **Day close**, the day's cash, "Cash received" on Revenue | The money: an admission fee paid in cash is in the drawer figure of its day. |
| **Fees earned** on Revenue | Income of the month it was received (it has no month of its own to belong to). |
| History | "₹500 admission fee from Aarav Patil (Cash)". Undo is named "Admission fee". |
| Statement matching | A UPI admission fee with no reference can be matched to a bank credit like any payment. |
| Voiding | Like any payment: the receipt is cancelled and kept on record, it earns nothing afterwards, and Undo brings it back. |

### The receipt

Its own title, **ADMISSION FEE RECEIPT**, and "Paid for: Admission fee (one time)". It has no months and no "still pending" line. The WhatsApp text has its own wording in English, Marathi and Hindi: "Receipt SR-00123: ₹500 received as the admission fee on 28 Dec 2026 (Cash)."

### Safeguards

- A one-time charge never settles a month and never takes a discount, whatever is passed to it.
- Anything refused (an amount of nothing, too large, an unknown kind of charge, a reference already used, a student who no longer exists) is refused before anything is written: no payment, no receipt number used, no History entry.
- A damaged or hand-edited backup cannot turn the usual amount into a negative or absurd figure: it is cleaned to a whole number of rupees or to "none" when a backup is loaded, and a backup made before this feature simply has none.

## The security deposit

Money you **hold** for a student and give back when they leave. It is not income, and it is not a payment: it sits in a list of its own on the student, and nothing in the fee books moves when it is taken. The hall can set a **usual amount** (Settings, then **Fee rules**, then "Usual security deposit"; leave it empty if you take none). Like everything on this page, it is taken and settled **by hand**.

### Taking it

- **When admitting a student.** If a usual amount is set, the Admit form has a tick box **Take the security deposit**, **off until you tick it**. Ticking fills in the usual amount (change it for this student) and a "Paid by" choice, and the button's total includes it. The deposit, an admission fee if one is ticked, and the first monthly payment are written together, in one History entry.
- **Later.** The student's profile has a **Security deposit** card with **Take a deposit**; the same form (it also opens from **Other charges** and from the Collect screen's "Admission fee or deposit instead?" link) switches between **Admission fee** and **Security deposit** at the top. It warns when a deposit is already held ("Take another only if this is an additional deposit") and still lets you. A bank reference works as for any payment: the same transfer cannot be recorded twice, here, as a fee or as a refund.
- **Amounts** are whole rupees from 1 to ₹10,00,000. A slip with a zero too many is refused in plain words and nothing is written.

### Settling it

**Settle and refund** on the card (or on the list of deposits held, or at once when you mark a student as left: the app asks "Settle the security deposit now?" with **Settle now** and **Later**). The sheet shows what is held and what fees are unpaid, and you choose three figures:

| Figure | What it does |
| --- | --- |
| **Use for unpaid fees** | Pays the student's unpaid months, **oldest first**, as ordinary payments (mode "Other", note "Paid from security deposit"). Never more than the fees that are unpaid, and never more than is held. For a student who has **left**, the unpaid fees are filled in for you; for one who is still studying nothing is filled in. |
| **Keep** | An amount you keep for a reason you write down (a broken key, notice not given). A reason is required. It is income of its own, with no month. |
| **Handed back** | Whatever is left, worked out for you. Choose how it was handed back (Cash, UPI, Bank, Other) and, if you like, the bank reference. |

The three always add up to **everything held**: a settlement closes the deposit, it does not leave a part behind. The sheet follows what you type without redrawing, shows each figure in words, and turns red with the reason when a figure is refused ("Only ₹2,400 of fees is unpaid, so no more than that can be taken from the deposit", "Say why part of the deposit is kept", "That is more than the ₹3,000 held"). Before anything is written the app asks, in words: "Hand back ₹500 to Aditya Gaikwad? ₹2,400 pays their unpaid fees. ₹200 is kept (Broken key). ₹500 is handed back (Cash)."

### What it does to the books

| Where | What it shows |
| --- | --- |
| The deposit | A record on the student, apart from the payments: `kind: 'in'` when taken, `kind: 'out'` when settled (with the figures and the payments it made). Both have a receipt number from the same `SR-` sequence as payments. |
| Balances, arrears, aging, forecast | Unchanged by **taking** a deposit. **Settling** pays months through ordinary payments, so those months are paid. |
| **Revenue** | The deposit is **never** income. What pays fees and what you keep become income like any payment: on "Cash received" they count on the day of the settlement (under "Other", since no new money came in that day), and on "Fees earned" the fees count for the months they pay and the amount kept for the month of the settlement. What you hand back never was income. A chip "Deposits held, not income: ₹X · N students" says what you hold. |
| A student's **Total paid** | Counts the fee payments made from the deposit; not the deposit. |
| **Today**, "Collected today" | Payments only. |
| **Day close** | The drawer expects the deposits **taken in cash** and the refunds **paid in cash**, each on its own line ("+ Security deposits taken in cash", "− Deposit refunds paid in cash"). The fees paid from a deposit are **not** counted as cash collected again: the money was already in the drawer. |
| Needs your attention (Today) | "N students left with a deposit to settle". Also in the command search ("Security deposits held"). |
| A student with a deposit held | Cannot be deleted until it is settled or cancelled. |
| History | "₹2,000 security deposit from Aarav Patil (Cash)", "Deposit of ₹3,000 settled for Aditya Gaikwad: ₹2,400 paid fees, ₹200 kept (Broken key), ₹400 refunded (Cash)". Undo is named "Security deposit" or "Deposit settled". |
| Statement matching | A deposit's bank reference counts as already recorded, so the bank credit is shown as done and is not booked a second time. |

### Cancelling

Every record can be **cancelled with a reason**; it stays on file, struck through, and **Undo** is offered at once. Cancelling a **settlement** cancels the payments it made too: the deposit is held again and those months are unpaid again. A payment made from a deposit cannot be voided on its own (the app says "Cancel the settlement from the Security deposit card on the profile instead", and its void button does that for you). A deposit that has been settled cannot be cancelled until its settlement is.

### The receipts

- **Taking a deposit**: **DEPOSIT RECEIPT**, "Paid for: Security deposit (refundable)", "Received on". No months and no "still pending" line.
- **Settling with something handed back**: **DEPOSIT REFUND VOUCHER** with the rows Deposit held, Used for unpaid fees, Kept (amount and reason) and Handed back, "Refunded on" with the date and how, the amount in figures and words, and "Refunded by ... Please keep this voucher".
- **Settling with nothing handed back**: **DEPOSIT SETTLEMENT**, a statement of the same rows, with no payment mode and no amount in words (there is no amount to write).
- **The fee receipts a settlement makes** say "From security deposit" instead of a payment mode; the amount kept has its own **DEPOSIT DEDUCTION RECEIPT**.
- The WhatsApp text has its own wording for each, in English, Marathi and Hindi: "Deposit refund SR-00254: ₹400 handed back on 30 Dec 2026 (UPI). Deposit held: ₹3,000. ₹2,400 used for unpaid fees. ₹200 kept (Broken key)."

### Safeguards

- A settlement can never use more than what is held, or more fees than are unpaid, and a kept amount needs a reason. Anything refused (a figure that is not a number, too large, a reference already used, a student who no longer exists, nothing held) is refused **before anything is written**: no receipt number used, no payment, no History entry.
- A damaged or hand-edited backup cannot invent money: only valid positive amounts count towards what is held, the usual amount is cleaned to a whole number of rupees or "none" when a backup is loaded, and a backup made before this feature simply has no deposits.
- Not included, by design: interest on a deposit, a deposit that is taken or forfeited by itself, a part-settlement that leaves some money held, and refunds to anyone but the student.

## Tests

- `tests/feerules.test.mjs`: the rules (tiers, quote, sharing a discount over months to the rupee, with a property test), the typed-rules check, and the books (balances, total paid, History wording, refusals that write nothing, part-paid months, months ahead only, void, Undo, bank references, damaged backups).
- `tests/e2e/feerules.mjs`: the whole flow in a browser: the Settings screen and its mistakes, the Collect screen with a UPI QR that follows the amount, the books, the receipt PDF and the WhatsApp text in three languages, Revenue, void and Undo, a hall with no rules (the screen is as it was) and screens of 320 and 1100 pixels.
- `tests/charges.test.mjs`: the admission fee as a pure rule (kinds, amounts as typed), in the books (no balance moves, income in its month, void, Undo, references, refusals that write nothing), when admitting a student, and the saved default.
- `tests/e2e/charges.mjs`: the Fee rules field, the Admit tick box, the profile form, the receipt as image, PDF and WhatsApp text in three languages, the Back button, Revenue on both views, the day's cash, void and Undo, and screens of 320 and 1100 pixels.
- `tests/deposit.test.mjs`: the rules (what is held, the settlement figures and their refusals in words), the books (a deposit is never income, receipt numbers, the day's drawer, fees paid oldest first, part-paid months, a kept amount with its reason, a settlement with nothing handed back, refusals that write nothing, Undo and Redo, cancelling in any order, the delete guard, left students, bank references, Admit with a deposit, damaged data, statement matching, History wording).
- `tests/e2e/deposit.mjs`: the whole flow in a browser: the Fee rules field and its mistakes, the Admit tick box, the profile card, the form and its kind switch, the receipt as image, PDF and WhatsApp text in three languages, the offer to settle when marking a student as left, the settle sheet (live figures, refusals, the question before writing), the voucher, the day's cash, cancelling a settlement and Undo, the delete guard, the Revenue chip and the list, History, a settlement with nothing handed back, and screens of 320, 390 and 1100 pixels.
- `tests/e2e/a11y.mjs` scans the Fee rules screen, the Collect screen (hint, discount given, discount off), the Admit form with the admission fee ticked and the admission fee form (also with the warning and a UPI reference), and the deposit screens (Fee rules, the Admit tick box, the form, the profile card with a cancelled entry, the settle sheet refused and good, the list, the day close, Today and Revenue), in light and dark.
