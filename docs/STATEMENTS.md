# Matching a bank statement

**Match a statement** (Fees tab, or search for "statement") reads a bank or UPI statement and works out who paid, so you do not type each payment. This page says what it does, how it decides, what it stores and what it cannot do. The code is `js/lib/statement.js` (reading the file), `js/lib/matching.js` (finding the student), `js/ops.js` (saving) and `js/views/match.js` (the screen).

## The idea in one paragraph

A bank statement is the truth about what really arrived. The app is the truth about what each student owes. Matching puts the two side by side and **proposes** which payment belongs to which student. A proposal is never saved by itself: you approve it, and one Undo takes back everything a batch recorded.

## Using it

1. Download the statement from net banking as **CSV**, or select its rows and copy them, or copy the credit alerts the bank sent you. UPI apps are not needed: the bank statement already shows every payment that came in.
2. Choose the file or paste the text. Excel and PDF files are not read; the screen says so and tells you to save as CSV or paste the rows.
3. If the columns cannot be told for certain, the screen asks which column is the date, the details, the money received and (optionally) the reference, and shows the first rows so you can see.
4. Work through four piles:

| Pile | What is in it | What you do |
| --- | --- | --- |
| **Ready** | The payer is clear and the amount is exactly what the student owes | Untick any you doubt, then record the rest together |
| **To check** | A likely student, but a person should look; or nobody could be found | One payment at a time: choose who, then record, skip, or set it aside as "not a fee" |
| **In books** | The payment matches a receipt you already recorded (same amount, about the same day) | Link them: the receipt gets the bank reference and no money is recorded twice |
| **Settled** | Already recorded with its reference, or set aside | Nothing. A set-aside payment can be brought back |

Reading the same statement again is safe: payments already recorded show as Settled, so you can come back to a half-finished statement or load a longer one that overlaps.

## How it decides

For each payment it collects evidence about each student and keeps the three best:

- **Mobile number** in the details (UPI often shows it). The strongest evidence.
- **A payer seen before.** When you record a payment from a statement, the payer's name as the bank wrote it is kept on the receipt. Next time the same payer is recognised straight away. This is the only learning, and you can see all of it: it is just a field on the receipts.
- **Name words.** Full name (both words) is strong, one word of the name or the parent's name is a lead, an initial or a one-letter typo is a weak lead.
- **The amount.** Exactly what the student owes counts for more when few students owe that amount. A smaller amount is a part payment, a larger one pays ahead.

A payment is **Ready** only if all of this holds: the evidence is strong (a full name, a mobile number or a known payer), the runner-up is clearly weaker, the amount is exactly what the student owes, the line is not a repeat of another identical line, and no other Ready payment is for the same student. Typos, initials and a first name alone are never Ready. The last rule matters for money: two payments of the same amount for one student would both be planned against the same unpaid month, so only the earlier one is Ready and the next becomes Ready once the first is recorded.

A payment pairs with a receipt you already recorded when the amount is the same, the receipt is UPI or bank (not cash), has no reference yet, and is dated from 3 days before to 5 days after the payment. A pairing with no name evidence at all is shown as doubtful and is not ticked. Each receipt is claimed once.

Receipts that the statement should show but does not (UPI or bank receipts inside the statement's dates) are listed under **In books**, so you can check each one really came through the bank.

## What is saved, and what is not

Saved, and only for what you approved:

| Where | What |
| --- | --- |
| The receipt | `ref` the bank reference (the UTR, or a fingerprint of the line when the bank gives none), `payer` the name as the bank wrote it (up to 60 characters), `src: 'stmt'` when it was recorded from a statement |
| `recon.dismissed` | Payments you set aside as not fees: date, amount, the first 80 characters of the details and the day. The newest 400 are kept |

Not saved: the file, its name, its other rows, balances, account numbers. Reading happens on the device and nothing is sent anywhere. Closing the screen forgets the statement.

A bank reference sits on **one live receipt only**. Recording a second receipt with the same reference is refused (in Collect and in the statement screen), and a voided receipt gives its reference back, so a mistake can be corrected. Everything goes through `ops.js`, so each step is in History in plain words ("Recorded 6 payments worth ₹7,800 from a bank statement"), is undoable, and counts as money in the ledger.

## Limits, said plainly

- CSV or pasted text only. No PDF, no Excel, no connection to a bank.
- A match is a proposal. Names on statements are messy, and two students can share a name; that is why only clear cases are Ready and everything else is shown one at a time with the reason.
- Up to 5,000 payments and 8 MB per statement. A change bigger than 400 records is saved in several steps (each one undoable), because one huge change could not be undone.
- A payment is recorded for the months the student owes, oldest first, as Collect does. To split it differently, record it by hand in Collect and type the bank reference there.
- Bank charges, interest and refunds appear as credits with no student. Set them aside with "Not a fee".
- Dates are read day first, the Indian way (`05/12/2026` is 5 December). Only when some dates have a number above 12 in the second place (`12/25/2026`) and none in the first, the whole statement is read month first.

## For developers

```
js/lib/statement.js   readStatement(text, { today, map }) -> credits, range, notes, table   pure, no state
js/lib/matching.js    matchAll({ credits, range }) -> items by kind, counts, unseen        pure reads of S
js/ops.js             recordFromStatement, linkReceipts, dismissCredits, restoreCredit    the only writers
js/views/match.js     the sheet, four piles, one card at a time
tests/statement.test.mjs      29 bank layouts and edge cases (HDFC, SBI, ICICI, Kotak, Axis, PhonePe, Paytm, alerts, TSV, paise, month-first dates)
tests/matching.test.mjs       a small hand-made hall, then property tests on the demo hall (never a wrong "sure")
tests/statement-ops.test.mjs  one reference per receipt, undo of a batch, History wording, long statements
tests/e2e/match.mjs           the whole flow in a browser, compared with the calculation
```

Add a bank layout by adding a sample to `tests/statement.test.mjs` first; `roleOf` in `statement.js` decides what a column heading means.
