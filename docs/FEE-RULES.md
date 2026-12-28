# Fee rules: discounts and charges you decide by hand

Saavli never changes what a student owes, and never charges anything, on its own. A fee rule is something **you** decide to give or take, student by student, at the counter. This page covers the rules the app has today, what each one does to the books, and what it deliberately leaves out.

The code is `js/lib/feerules.js` (the discount rules), `js/lib/charges.js` (the one-time charges), `js/views/feerules.js` (the Settings screen), `js/views/collect.js` (the Collect screen), `js/views/charges.js` (the admission fee form) and the handling in `js/ops.js` (`pushPayment`, `recordCharge`, `admitStudent`) and `js/engine.js` (`discountTotal`, `earnedIn`).

## What is included, and what is not

| Rule | State |
| --- | --- |
| **Advance-payment discount**: pay several months together, get a percentage off | Included, below. |
| **Admission fee**: a one-time fee, separate from the monthly fee | Included, below. |
| Refundable security deposit and its refund when a student leaves | Planned next (see `docs/ENTERPRISE-ROADMAP.md`). |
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

## Tests

- `tests/feerules.test.mjs`: the rules (tiers, quote, sharing a discount over months to the rupee, with a property test), the typed-rules check, and the books (balances, total paid, History wording, refusals that write nothing, part-paid months, months ahead only, void, Undo, bank references, damaged backups).
- `tests/e2e/feerules.mjs`: the whole flow in a browser: the Settings screen and its mistakes, the Collect screen with a UPI QR that follows the amount, the books, the receipt PDF and the WhatsApp text in three languages, Revenue, void and Undo, a hall with no rules (the screen is as it was) and screens of 320 and 1100 pixels.
- `tests/charges.test.mjs`: the admission fee as a pure rule (kinds, amounts as typed), in the books (no balance moves, income in its month, void, Undo, references, refusals that write nothing), when admitting a student, and the saved default.
- `tests/e2e/charges.mjs`: the Fee rules field, the Admit tick box, the profile form, the receipt as image, PDF and WhatsApp text in three languages, the Back button, Revenue on both views, the day's cash, void and Undo, and screens of 320 and 1100 pixels.
- `tests/e2e/a11y.mjs` scans the Fee rules screen, the Collect screen (hint, discount given, discount off), the Admit form with the admission fee ticked and the admission fee form (also with the warning and a UPI reference), in light and dark.
