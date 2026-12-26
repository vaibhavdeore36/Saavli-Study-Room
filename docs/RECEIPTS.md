# Receipts on your letterhead, as an image or a PDF

A receipt is the one piece of paper every student takes home, so it should look like it came from the hall. This page covers what a receipt shows, how to put the hall's name, logo, address, phone number and a note on it, and how it is shared as a picture or as a PDF that can be searched and copied.

The code is `js/views/receipt.js` (the picture, and sharing), `js/views/letterhead.js` (the Settings screen), `js/lib/pdf.js` (the PDF writer) and `js/lib/words.js` (the amount in words).

## What a receipt shows

| Line | Where it comes from |
| --- | --- |
| Hall name, location, registration number | Settings, **Hall and fees**. The name is made smaller, then split over two lines, rather than run off the page. |
| Address and phone | Settings, **Receipts and letterhead** (below). Left out when empty. |
| Logo | The same screen. Drawn on a white tile, so a light logo and a dark one are both readable. |
| FEE RECEIPT and the receipt number | `SR-00012` and so on; numbers are never reused. |
| Student, seat and time, fee for (months), paid on (date and mode) | The student's record and the payment. |
| UTR or Reference | The bank reference, when one was recorded. It is labelled UTR when it is a bank's own reference, and Reference when the app made it up (a statement row that had none, see `docs/STATEMENTS.md`). |
| Paid by | Only when the payer is not the student (a parent, for example). |
| Note | The payment's note, when there is one. |
| Amount received | In figures, and **in words**: "Rupees One Thousand Two Hundred Fifty Only". |
| Still pending | Shown when the student owes more after this payment. |
| Received by | The team member who recorded it. |
| Footer note | The hall's own line, up to four lines (for example "Fees once paid are not refundable."). |
| Ledger seal | The seal of the change history at the moment the receipt is drawn (`docs/JOURNAL.md`), so the hall can show later that its records up to that point were not altered. |

A **voided** receipt says "Amount (cancelled)", carries a large VOID mark and has no amount in words. Voided receipts have no share buttons; the text is there for the case where one is drawn anyway.

The amount is printed twice, in figures and in words, so that a digit cannot be quietly changed afterwards without the two disagreeing.

## Setting up the letterhead

Settings, then **Receipts and letterhead** (or search for "letterhead", "logo" or "receipt").

- The top of the screen is a **live preview** of a receipt for a made-up student, drawn by the same code as a real receipt. It follows what you type a moment after you stop; the cursor stays where it was. **Nothing is saved until you press Save.**
- **Phone**: up to 40 characters.
- **Address**: up to 160 characters. Line breaks become commas, and at most two lines are printed.
- **Footer note**: up to 160 characters, at most four lines.
- **Logo**: choose a PNG, JPG or WebP picture (up to 10 MB). It is shrunk to at most 240 pixels on the long side and kept as a small PNG with the hall's settings, so backups carry it. If that is still heavy (more than 90,000 characters of data) it is shrunk again to 160 and then 96 pixels; a picture too detailed even for that is refused with a message. A file that is not a picture is refused too. **Remove** takes the logo off.
- **Save a sample receipt as PDF** makes `Sample-receipt.pdf` from what is typed now, saved or not, so you can look at the real file before committing.
- Saving is one step in History: "Receipt letterhead updated", with Undo. The logo shows there as "a picture" and never as code.

A receipt is drawn each time it is shared, from the settings of that day. Receipts already sent are not touched, but sharing an old receipt again uses the letterhead as it is now.

## Sharing

Every place that offers a receipt offers both forms:

| Where | Image | PDF |
| --- | --- | --- |
| "Payment recorded" screen, straight after collecting | Share receipt image | Share receipt as PDF |
| A student's profile, on each payment | the share icon | the file icon |
| Fees tab, Recent receipts | the share icon | the file icon |

On a phone the share sheet opens (WhatsApp, Drive, Mail). Where the browser cannot share files, the file is saved instead and a message says so.

The **image** is a PNG, 840 pixels wide. The **PDF** is one A5 page holding the same picture drawn twice as sharp (1,680 pixels wide, about 300 dots per inch on the page), so it prints crisply.

## Inside the PDF

`js/lib/pdf.js` writes the file itself; no library is used. It takes numbers and bytes and returns bytes, and it is tested without a browser.

- **The picture** is lossless. Rows are stored as the difference from their neighbour or from the row above (whichever is smaller, as PNG does), then compressed by the browser's own `CompressionStream('deflate')`. A receipt is mostly flat colour and smooth gradients, so this is far smaller than raw pixels. A browser without `CompressionStream` gets a JPEG instead (quality 0.92).
- **The words** are laid over the picture as **invisible text** (text render mode 3). The file looks identical everywhere, and the words can be searched, selected, copied (a bank reference, say), read aloud by a screen reader and found by an indexer.
- **One simple font** is named but never drawn (Helvetica, nothing embedded). Every letter is given the same width and each run of text is stretched to the width it really has on the picture, so a selection box lines up with the printed words.
- **Letters beyond plain ASCII**, such as the rupee sign or a Devanagari name, get codes of their own together with a `ToUnicode` table, so copying them out gives the real letters. A receipt can hold up to 128 different such letters; any beyond that come out as `?` in the hidden layer (the picture is unaffected).
- **Properties**: title ("Fee receipt SR-00012 - Anita Deshmukh"), author (the hall's name), subject, keywords, and "Saavli" as creator and producer.
- **The date** in the properties is noon UTC on the payment's date, so every time zone shows the same day.
- **The same receipt gives the same bytes.** There is no random number and no clock in the file.
- **Size and speed**: about 350 KB for a receipt without a logo, 430 to 470 KB with one; about 150 to 250 ms on a computer to draw and pack it.

The file is not "tagged" for accessibility in the PDF/UA sense; the invisible text is what a screen reader finds, in the order the receipt is drawn, top to bottom.

## Check a PDF yourself

Any PDF tool will do. With `qpdf` and poppler (`poppler-utils`):

```
qpdf --check Receipt-SR-00012.pdf        # structure and every stream: should say "No syntax or stream encoding errors"
pdfinfo Receipt-SR-00012.pdf             # title, author, 1 page, 419.53 x 595.28 pts (A5)
pdftotext -layout Receipt-SR-00012.pdf - # the hidden words: hall, student, UTR, amount in words
pdftoppm -r 70 -png Receipt-SR-00012.pdf look   # what it looks like
```

## What it assumes, and what it cannot do

- **The page is a picture.** Text cannot be edited, and a very large zoom shows pixels, not curves. The words in the hidden layer are exactly the words on the picture, nothing more.
- **Whole rupees.** The amount in words rounds to whole rupees and goes up to 999 crore and some (₹9,99,99,99,999); beyond that, or for zero, it is left out.
- **One receipt per PDF.** There is no statement of all of a student's payments yet.
- **No digital signature.** The receipt says it is computer generated and carries the ledger seal, which proves the hall's records, not who printed the paper.
- **A logo is a small picture**, not artwork: a simple mark at 240 pixels is what it is made for.
- **Restored and older data is cleaned.** Whenever data is loaded or a backup is restored, `js/lib/letterhead.js` keeps the phone, address, note and logo only if they are what this screen could have saved: text within the limits above, and a logo that is a small PNG, JPEG, WebP or GIF picture (never a web address or a vector picture). Anything else is dropped, so a damaged or hand-edited file cannot slow the app down.
- **Older browsers.** Where a browser cannot draw rounded corners (Safari before 16) the receipt gets square ones. Where it cannot draw the receipt at all, the share button says so and suggests the WhatsApp text instead of doing nothing. These paths are tested by taking those abilities away in a browser, not on a real older iPhone.
- **The letterhead is the hall's, on this device.** It is saved with the settings, so it goes into backups and moves with them, but there is no second device to keep in step (`README.md`, Honest limits).

## Tests

| Test | What it checks |
| --- | --- |
| `tests/letterhead.test.mjs` | The letterhead rules: tidying, the limits (exactly at the limit is kept, one over is not), what counts as a logo, and that loading a damaged backup cleans it while a good letterhead passes unchanged. |
| `tests/words.test.mjs` | Known amounts in words, the receipt line, and a round trip: parsing the words back gives the number, at every boundary, 0 to 1,999 and 4,000 random amounts. |
| `tests/pdf.test.mjs` | The file's structure (header, cross-reference table with exact offsets, stream lengths, trailer), the picture round trip through an independent decoder, the row filters, strings and dates, the invisible text and its `ToUnicode` table, unusual letters (emoji, more than 128 letters, control characters), the JPEG variant, identical bytes for identical input, and, when installed, `qpdf --check`, `pdfinfo`, `pdftotext` (the rupee sign and Devanagari come out) and `pdftoppm` (pixel colours). |
| `tests/e2e/receipt.mjs` | The whole thing in a browser: the Settings screen and live preview, typing keeps the cursor, a logo (good, not a picture, too noisy), nothing saved before Save, History wording, the sample PDF, then real PDFs from all three buttons saved and read back with `qpdf`, `pdfinfo` and `pdftotext` (hall, address, phone, footer note, receipt number, Devanagari student name, amount in words, bank reference, payer, month, seal), the PNG still 840 pixels wide, a voided receipt, a hall with no letterhead, a browser without rounded corners, a browser that cannot make the picture or the PDF (the buttons say so and save nothing), no sideways scroll at 320 and 1,100 pixels, and the search palette. |
| `tests/e2e/a11y.mjs` | The letterhead screen as it opens and filled in, light and dark. |
| `tests/e2e/perf.mjs` | A receipt PDF in under 1.5 seconds and under 1.5 MB, with 50 and with 650 students. |
