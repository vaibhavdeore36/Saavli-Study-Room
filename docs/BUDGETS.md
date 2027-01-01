# Expense budgets: a monthly limit for each kind of spending

Saavli never stops you spending. A budget is a number **you** choose for one kind of spending, and the app tells you where that spending stands: on the Calendar, under the expense form, when an expense brings it close to the limit, and on Today. Nothing is blocked, nothing is charged, and nothing about any student, payment or balance is touched.

The code is `js/lib/budgets.js` (the rules, pure), `js/views/budgets.js` (the Settings sheet, the Calendar rows, the hint under the expense form, the heads-up, the Today card and the search entry), `budgetStatus` in `js/engine.js`, `setBudgets` in `js/ops.js`, the History wording in `js/core/explain.js`, and the one setting, `settings.budgets`, in `js/store.js`.

## What is included, and what is not

| Feature | State |
| --- | --- |
| A monthly limit for each expense category and each cleaning service | Included. |
| "Close to the limit" (from 80%) and "over" warnings, on the Calendar, under the expense form, after an expense is added, and on Today | Included. |
| Using the usual amount as the limit with one tap | Included. |
| Stopping or refusing an expense that goes over | **Not included, by design.** The app says so and leaves the decision to you. |
| A different limit for each month, or carrying unused money forward | Not included. One limit applies to every month, so an earlier month is shown against today's limit. |
| Counting salaries, rent or bills you do not record as expenses | Not included. The app can only count what is recorded. |
| A message on your phone when the app is closed | Not included: there is no server. The warning is there when you open the app (Today) and when you record an expense. |
| One total budget for all spending | Not included. |

## Setting limits

**Settings, then Expense budgets** (or search for "budget" or "monthly limit"; Today and the Calendar have buttons too). The sheet has one box for every expense category and every cleaning service, in two groups, because the Calendar offers both when you record an expense.

- Under each box: **This month, last month and usually** (the average of the months in the last six in which that kind of spending happened; months with nothing recorded are not counted, so a new category is not dragged down). A **Use ₹5,373** button puts the usual amount in the box. A kind of spending with nothing ever recorded says "No spending recorded yet".
- As you type, a bar and a sentence show where this month stands against what is in the box ("₹1,700 of ₹2,000, ₹300 left this month"), without moving the cursor. A mistake is said in words right there ("The amount must be a number, like 500.").
- **An empty box, or 0, means no limit.** Limits are whole rupees, up to ₹10,00,000.
- **Nothing is saved until Save.** Closing the sheet keeps nothing. Save with a mistake in any box is refused, names the kind of spending, and saves none of the boxes. Save with nothing changed says "Nothing changed." and writes nothing.
- After Save the toast says how many limits are set, and warns if any kind of spending is already over this month. The sheet goes back to Settings, or closes when it was opened from Today, the Calendar or search.

## What counts as spending

Whatever was recorded as an expense on a day in that **calendar month** (Calendar, a day, Expenses), rounded to whole rupees per expense, for the category it was recorded under. An expense you delete is no longer counted. A limit for a category you later remove from Settings is hidden, and is dropped the next time you save the budgets.

| Share of the limit | Called | Shown |
| --- | --- | --- |
| Below 80% | fine | a green bar and "₹N left" |
| From 80% up to and including the limit | close | an amber bar; exactly at the limit says "At the limit" |
| Above the limit | over | a full red bar and "₹N over the budget" |

Colour is never the only signal: every state is also said in words, and each bar is a labelled progress bar for screen readers ("Tea and Snacks, 85% of the monthly budget").

## Where you see it

- **Calendar, Expenses by category:** the kinds of spending that have a limit come first, the most over first, then the close ones, then the fine ones, each against its limit. The rest follow under "No budget" with plain grey bars (red bars would be mistaken for "over"). With no limits set the card is exactly as it was before.
- **The expense form (a day in the Calendar):** a line under the category shows where it stands, and as you type an amount it shows where it **would** stand with it ("With this: ₹3,500 of ₹3,000, ₹500 over this month."), amber when close and red when over. A kind of spending with no limit shows nothing.
- **After you add an expense:** a toast, only when its category is now close or over ("Stationery: ₹2,500 of ₹3,000, ₹500 left this month."). Spending with no limit, or still fine, gets no toast.
- **Today:** one card when anything is over (red) or close (amber): "2 kinds of spending are over budget", the worst three with their figures, and a **See budgets** button. It counts in the Today tab's badge. It goes away when nothing is over or close.
- **Search:** "Expense budgets" (also found by "monthly limit", "spending", "over budget").

## Safeguards

- **A budget never changes an expense.** It is read-only over the expenses already in the books. The golden master changed by one line (`"budgets": {}` in the settings).
- **Damaged or older data cannot hurt.** `cleanBudgets` runs on every load and restore: it keeps only real names with a valid whole-rupee amount and ignores anything else, so a hand-edited backup cannot create a bad limit. Older data simply has no `budgets` and gets the empty default, so there is no upgrade step.
- **One History entry and one Undo.** Saving writes one entry ("Monthly budgets set: Repairs ₹800, Stationery ₹3,000", or "Monthly budgets removed") with a line for each limit added, changed or removed; Undo and Redo (labelled "Budgets") take the whole save back or forward.
- **No surprise writes.** Opening the sheet, typing, and the hints write nothing.

## Tests

- `tests/budgets.test.mjs` (16 tests): cleaning saved limits, checking typed ones (every mistake in words), the three states and their boundaries, the sentences, spending by month, the usual amounts (including across a new year), the order of the rows, defaults and damaged or older data, one journal entry with Undo and Redo, History wording, and that budgets never touch students, payments or expenses.
- `tests/e2e/budgets.mjs` (92 checks): the whole flow in a browser: the Settings row and sheet, the figures to go by, the live status while typing, mistakes and "nothing saved until Save", History and Undo, the Calendar rows and their order and colours, the hint and the heads-up on the expense form, Today's card and its button and badge, the search, taking every limit away, Undo and Redo, and screens of 320, 390 and 1100 pixels.
- `tests/e2e/a11y.mjs` scans Today and the Calendar with limits over, close and fine, the sheet with limits and with a mistake typed, and the expense form's hint in each state, in light and dark.
