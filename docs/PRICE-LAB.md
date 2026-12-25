# The Price lab

The **Price lab** (Fees tab, or search for "price", "raise" or "break-even") answers two questions an owner asks before touching the fees:

1. **If I change the fees, am I better off?** It shows what a rise or a cut does to the monthly income, how many students can leave before the rise stops paying, and applies the change in one step.
2. **How full must the hall be to cover its costs?** It works out what a seat-hour costs, what it earns, and how many students the hall needs.

Trying things out changes nothing. Only the button **Change fees** writes, and one Undo takes it back. The code is `js/lib/pricing.js` (the sums), `js/views/lab.js` (the screen), `js/ops.js` (`applyFeeChange`, the only writer) and `js/views/msg.js` (the fee notice message).

## Using it: Change fees

1. Choose **Raise** or **Cut**, then **₹** (an amount) or **%** (a percentage), and type the amount or tap a preset. A percentage is rounded to the nearest ₹10 so fees stay tidy. The most it accepts is ₹20,000 or 200%; letters and a minus sign are ignored (the Raise/Cut switch decides the direction).
2. Tick which fees change. The ladder lists every fee the hall charges today and how many students pay it ("₹600: 14 students"). Untick the cheapest fee to protect those students, for example.
3. Read the headline: income now, income after the change, and the gain.
4. Set **how many students leave because of the rise** with the − and + buttons (or tap a row of the table). The headline follows, and one sentence answers the question: "You stay ahead for as long as 3 students or fewer leave. Each leaver costs about ₹867, and the rise brings ₹3,000 a month." For a cut, the same control asks how many *extra* students would join.
5. **What your records say** (shown for a rise) is the hall's own history to judge that guess by: how many students typically leave and join each month, who is at risk of leaving, who usually pays late and how many are waiting for a seat.
6. Choose **when it starts** (this month up to three months ahead; next month is the default), and whether **new admissions** pay the new price. Press **Change fees for 30 students** (the button names the number). A question says what will happen in plain words; answer **Change fees**, and the done screen offers **Tell them on WhatsApp** (a fee notice for each affected student or parent, in their language), **Undo this change** and **Back to the price lab**.

## How the numbers are worked out

The arithmetic is meant to be followed on paper.

| Term | Meaning |
| --- | --- |
| Income now | What the active students' fees add up to this month. It equals the run-rate on the Revenue tab. |
| Gain | For each chosen student, the new fee minus the old one, added up. |
| A student who leaves | Takes away the **average new fee** of the chosen students. |
| Break-even | After a rise: the most students who can leave and still leave the hall no worse off (the gain divided by the average new fee, rounded down). After a cut: the fewest extra students needed to make up the loss (rounded up). |

A worked example. 30 students pay ₹700 or ₹900 and every fee goes up by ₹100, so the average new fee is about ₹867.

| Students who leave | Change in monthly income |
| --- | --- |
| 0 | +₹3,000 |
| 1 | +₹2,133 |
| 2 | +₹1,267 |
| 3 | +₹400 |
| 4 | −₹467 |

The rise pays off as long as **at most 3 of the 30** leave. The table on the screen is exactly this, with the rows around your guess.

A cut works the other way round: it costs money until enough extra students join to make it up, and each one who joins is counted at the average new fee.

## What happens when you apply

Each chosen student gets a new entry in their fee schedule (`feePlan`: a fee **from** a month), so **past months and receipts are never changed**. Three rules decide the month:

- **Paid ahead.** The new fee starts at the first month the student has not yet paid in full at the fee they are on. Someone who paid until March keeps the old fee until March, and the screen says how many are in that situation.
- **A later change is already planned.** The student is left alone and listed as kept, so an earlier plan is not silently overwritten.
- **Same month.** Applying twice for the same month replaces the entry instead of adding a second one.

New admissions: if the box is ticked, the default monthly fee and, when the rate card is on, every tier move by the same change.

The whole change is one step in the journal: a line in History ("Raise of ₹100 for 30 students from Jan 2027"), one Undo and one Redo.

**One change covers up to 1,000 students.** The journal keeps a change under about 300 KB and takes a bigger one as a restore point that cannot be undone (`docs/JOURNAL.md`); a fee change of this kind takes about 150 bytes a student, so roughly 2,000 would fit. The cap of 1,000 (`FEE_CHANGE_MAX` in `js/ops.js`) leaves room for longer ids, and it is enforced where the writing happens, so no screen can get round it. Above it the lab says so and asks you to untick some fees, apply, and then do the rest, so that "Undo this change" is never a button that cannot work. A study hall will not come near the cap; the performance test runs 650 students.

## Break-even

Type the monthly cost of running the hall (rent, power, staff, internet, everything). If the hall has logged expenses, the average of the last finished months is offered with **Use this number**. **Save this** keeps the figure with the hall's settings (History shows "Monthly costs for planning set to ₹25,000"), so the next visit starts from it. It is separate from the expenses you log, which the Revenue tab uses.

The screen shows four numbers and a gauge:

| Number | How |
| --- | --- |
| Cost of a seat-hour | The monthly cost divided by the seat-hours the hall has: seats × opening hours × 30 days. |
| Income of a booked hour | Income divided by the seat-hours that are actually booked. |
| Break-even occupancy | The share of seat-hours that must be booked for the fees to equal the costs. The gauge marks it against today's occupancy. |
| Students needed | The monthly cost divided by the average fee of the students who pay. |

It also says how much is left over (or short) each month, what one more point of occupancy is worth, and what a ₹100 rise on every fee would do to the occupancy needed, with a link into Change fees to try it.

## What it assumes, and what it cannot know

- **Who leaves is a guess.** Nothing in the data can say how a particular student will react to a rise. The hall's own history is shown beside the guess; the app never makes the guess for you.
- **Income grows in step with the hours booked**, at today's average price of an hour. A hall that fills with cheap morning slots would earn less per hour than this says.
- **Costs are spread over 30 days**, so the cost of a seat-hour does not change with the length of the month.
- **Students on no fee** are not counted in the ladder or the averages. The screen says how many there are.
- **It does not model demand.** A rise or a cut changes the income of the students you have; it does not predict how many new students a lower price would bring beyond the number you set.
- **Fees only.** Late fees, discounts and deposits are not part of it.

## Tests

| Test | What it checks |
| --- | --- |
| `tests/pricing.test.mjs` | The ladder equals the Revenue run-rate, exact numbers for a rise, a cut and a percentage, the between-extremes property, the paid-ahead and kept rules, `applyFeeChange` (one Undo and Redo, History wording, the settings change in the same step, the largest allowed batch is still undoable, one more student is refused and nothing is written), the break-even sums (loss, unreachable, empty hall) and the notice message in English, Marathi and Hindi. |
| `tests/e2e/lab.mjs` | The whole screen in a browser: every number against the calculation, typing keeps the cursor, nothing is written while trying, the question, Escape, apply, notice, Undo restoring the data exactly, the break-even tab, no sideways scroll at 320 px. |
| `tests/e2e/a11y.mjs` | Every state of the lab, light and dark, including the question box and the done screen. |
| `tests/e2e/perf.mjs` | Opening and changing the lab with 650 students within the screen budget, and a rise for all of them (one write, one Undo). |
