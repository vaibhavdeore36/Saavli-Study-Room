// Reading bank and UPI statements: amounts, dates, references, payers, tables from different banks, alert messages and the safety rules.
process.env.TZ = 'Asia/Kolkata';
import test from 'node:test';
import assert from 'node:assert/strict';
import { parseAmount, parseDate, refIn, cleanRef, payerIn, splitRows, roleOf, readStatement, MAX_CREDITS } from '../js/lib/statement.js';

const TODAY = '2026-12-22';
const read = (text, o = {}) => readStatement(text, { today: TODAY, ...o });
const brief = (r) => r.credits.map((c) => [c.date, c.amount, c.ref, c.payer]);

/* ---------------------------------------------------------------- numbers and dates */

test('amounts: Indian grouping, currency words, signs, brackets and Cr/Dr', () => {
  const v = (s) => parseAmount(s);
  assert.deepEqual(v('2500'), { value: 2500, sign: 0 });
  assert.deepEqual(v('2,500.00'), { value: 2500, sign: 0 });
  assert.deepEqual(v('1,23,456.50'), { value: 123456.5, sign: 0 });
  assert.deepEqual(v('₹1,500'), { value: 1500, sign: 0 });
  assert.deepEqual(v('Rs. 600'), { value: 600, sign: 0 });
  assert.deepEqual(v('INR 12,000.00'), { value: 12000, sign: 0 });
  assert.deepEqual(v('+ Rs.2500'), { value: 2500, sign: 1 });
  assert.deepEqual(v('- Rs.40'), { value: 40, sign: -1 });
  assert.deepEqual(v('-600.00'), { value: 600, sign: -1 });
  assert.deepEqual(v('(600.00)'), { value: 600, sign: -1 });
  assert.deepEqual(v('1,500.00 Cr'), { value: 1500, sign: 1 });
  assert.deepEqual(v('1500 DR'), { value: 1500, sign: -1 });
  assert.deepEqual(v('0.00'), { value: 0, sign: 0 });
  for (const bad of ['', '   ', null, undefined, 'abc', '12abc', '1.2.3', 'Rs', '--5']) assert.equal(v(bad), null, `"${bad}" is not an amount`);
});

test('dates: the formats Indian banks and UPI apps use', () => {
  const d = (s, f) => parseDate(s, f);
  assert.equal(d('01/12/2026'), '2026-12-01'); assert.equal(d('01-12-2026'), '2026-12-01'); assert.equal(d('01.12.2026'), '2026-12-01');
  assert.equal(d('01/12/26'), '2026-12-01'); assert.equal(d('1/2/26'), '2026-02-01');
  assert.equal(d('2026-12-01'), '2026-12-01'); assert.equal(d('2026/12/01'), '2026-12-01'); assert.equal(d('2026-12-01 10:42:05'), '2026-12-01');
  assert.equal(d('1 Dec 2026'), '2026-12-01'); assert.equal(d('01-Dec-2026'), '2026-12-01'); assert.equal(d('01-Dec-26'), '2026-12-01'); assert.equal(d('01Dec26'), '2026-12-01');
  assert.equal(d('01 December 2026'), '2026-12-01'); assert.equal(d('1 Sept 2026'), '2026-09-01'); assert.equal(d('01 Dec 2026, 10:42 AM'), '2026-12-01');
  assert.equal(d('Dec 01, 2026'), '2026-12-01'); assert.equal(d('Dec 1st, 2026'), '2026-12-01'); assert.equal(d('01/12/2026 14:32:11'), '2026-12-01');
  assert.equal(d('12/25/2026', false), '2026-12-25'); assert.equal(d('12/01/2026', false), '2026-12-01'); assert.equal(d('12/01/2026', true), '2026-01-12');
});

test('dates: impossible days and plain words are not dates', () => {
  for (const bad of ['31/02/2026', '29/02/2027', '00/12/2026', '32/01/2026', '13/13/2026', '', null, 'Opening Balance', '2026-13-01', '1 Foo 2026', '12345', '01/12']) assert.equal(parseDate(bad), null, `"${bad}"`);
  assert.equal(parseDate('29/02/2028'), '2028-02-29', 'a leap day is fine');
});

/* ---------------------------------------------------------------- references and names */

test('references: the 12 digits of a UPI or IMPS transfer, a labelled UTR, a NEFT or RTGS number', () => {
  assert.equal(refIn('UPI-RAHUL SHARMA-RAHUL.S@OKHDFCBANK-HDFC0000001-634512345678-PAYMENT FROM PHONE'), '634512345678');
  assert.equal(refIn('UPI/CR/634512345678/RAHUL SHARMA/HDFC/rahul@okhdfcba/Payment'), '634512345678');
  assert.equal(refIn('IMPS-634512346000-PRIYA DESHMUKH-HDFC-XXXXXXXX1234-FEE'), '634512346000');
  assert.equal(refIn('NEFT CR-SBIN0000123-SURESH PATIL-SAAVLI STUDY ROOM-SBIN52612057891234'), 'SBIN52612057891234');
  assert.equal(refIn('RTGS CR-HDFCR52026121200012345-ANITA'), 'HDFCR52026121200012345');
  assert.equal(refIn('Transfer UTR No: n362221234567890 received'), 'N362221234567890');
  assert.equal(refIn('credited by Rs2500 UPI Ref:634512360002.'), '634512360002');
  assert.equal(refIn('UTR: ABCD1234567890 and 111111111111'), 'ABCD1234567890', 'a labelled UTR wins');
});

test('references: phone numbers, account numbers, IFSC codes and ordinary words are not references', () => {
  for (const t of ['pay to 919876543210@ybl', 'paid 9876543210', 'A/c 12345678901234 HDFC0000001', 'order 1234567890123', 'cheque 000123', 'Study room fee for December', '', null]) assert.equal(refIn(t), '', `"${t}"`);
});

test('a reference column: padding zeros go, words and short numbers are ignored', () => {
  assert.equal(cleanRef('0000634512345678'), '634512345678');
  assert.equal(cleanRef(' 634512345678 '), '634512345678');
  assert.equal(cleanRef('sbin52612057891234'), 'SBIN52612057891234');
  for (const bad of ['TRANSFER FROM 4897692162094', '000123', '', 'CDM 7890', 'abcdefgh', '0000', null]) assert.equal(cleanRef(bad), '', `"${bad}"`);
});

test('payer: read from the usual narration styles', () => {
  const p = payerIn;
  assert.equal(p('UPI-RAHUL SHARMA-RAHUL.S@OKHDFCBANK-HDFC0000001-634512345678-PAYMENT FROM PHONE'), 'RAHUL SHARMA'); // HDFC
  assert.equal(p('UPI/CR/634512347001/ANITA JOSHI/HDFC/anita.j@okhdfcba/Payment from PhonePe'), 'ANITA JOSHI'); // SBI
  assert.equal(p('UPI/MEERA IYER/634512349001/Payment from Ph'), 'MEERA IYER'); // Kotak
  assert.equal(p('UPI/P2A/634512350001/ROHAN PAWAR/HDFC BANK/UPI'), 'ROHAN PAWAR'); // Axis
  assert.equal(p('IMPS-634512346000-PRIYA DESHMUKH-HDFC-XXXXXXXX1234-FEE'), 'PRIYA DESHMUKH');
  assert.equal(p('NEFT CR-SBIN0000123-SURESH PATIL-SAAVLI STUDY ROOM-SBIN52612057891234'), 'SURESH PATIL');
  assert.equal(p('UPI/634512348001/Payment from Ph/vikas.k@ybl/Yes Bank/YBL1234'), 'VIKAS K', 'ICICI gives no name: the UPI id stands in');
  assert.equal(p('Received from Sneha Kulkarni'), 'Sneha Kulkarni');
  assert.equal(p('Money received from NIKHIL JADHAV | nikhil.j@okaxis | Study room fee'), 'NIKHIL JADHAV');
  assert.equal(p('Rs. 2,500.00 credited to HDFC Bank A/c XX1234 on 01-12-26 from VPA rahul.s@okhdfcbank (UPI 634512345678)'), 'RAHUL S');
  assert.equal(p('credited by Rs2500 on 05Dec26 transfer from SURESH PATIL Ref No 634512360001 -SBI'), 'SURESH PATIL');
  for (const none of ['', null, 'CASH DEPOSIT SELF', 'CHQ DEP - MULTI CITY', 'UPI/CR/634512345678/9876543210@ybl']) assert.equal(p(none), '', `"${none}"`);
});

/* ---------------------------------------------------------------- tables */

test('rows: quotes, commas inside quotes, doubled quotes, line breaks inside a cell, BOM and CRLF', () => {
  const { delimiter, rows } = splitRows('\uFEFFDate,Note,Amount\r\n01/12/2026,"Fee, Dec ""early""",2500\r\n02/12/2026,"two\nlines",600\r\n\r\n');
  assert.equal(delimiter, ',');
  assert.deepEqual(rows, [['Date', 'Note', 'Amount'], ['01/12/2026', 'Fee, Dec "early"', '2500'], ['02/12/2026', 'two\nlines', '600']]);
});

test('rows: the separator is found from the text itself', () => {
  assert.equal(splitRows('a\tb\tc\n1\t2\t3\n4\t5\t6').delimiter, '\t');
  assert.equal(splitRows('a;b;c\n1;2;3\n4;5;6').delimiter, ';');
  assert.equal(splitRows('a|b|c\n1|2|3\n4|5|6').delimiter, '|');
  assert.equal(splitRows('a,b,c\n1,2,3\n4,5,6').delimiter, ',');
  assert.equal(splitRows('a tab separated line with "1,800.00" money\n1\t2\t1,800.00\t\n3\t4\t5\t').delimiter, '\t', 'a comma inside an amount does not make a comma file');
  const plain = splitRows('just one\nmessage per line'); assert.equal(plain.delimiter, null); assert.equal(plain.rows.length, 2);
  assert.deepEqual(splitRows(''), { delimiter: null, rows: [] });
  assert.deepEqual(splitRows('  \n \n'), { delimiter: null, rows: [] });
});

test('column headings of the banks and apps are understood', () => {
  const r = roleOf;
  const role = (list, want) => list.forEach((h) => assert.equal(r(h), want, h));
  role(['Date', 'Txn Date', 'Transaction Date', 'Tran Date', 'Value Dt', 'Value Date', 'Date & time', 'Booking Date'], 'date');
  role(['Narration', 'Description', 'Particulars', 'Transaction Remarks', 'Transaction Details', 'Other Transaction Details', 'Remarks', 'Comment', 'Payer Name'], 'text');
  role(['Chq./Ref.No.', 'Ref No./Cheque No.', 'Chq / Ref No', 'Cheque Number', 'UPI Ref No.', 'UTR', 'Transaction ID', 'CHQNO'], 'ref');
  role(['Deposit Amt.', 'Deposit Amount (INR )', 'Credit', 'CR', 'Credit Amount', 'Amount Credited'], 'credit');
  role(['Withdrawal Amt.', 'Withdrawal Amount (INR )', 'Debit', 'DR', 'Debit Amount'], 'debit');
  role(['Amount', 'Amount (₹)', 'Txn Amount', 'Transaction Amount'], 'amount');
  role(['Type', 'Dr / Cr', 'Transaction Type'], 'type');
  role(['Closing Balance', 'Balance', 'Balance (INR )', 'BAL', 'Available Balance'], 'balance');
  role(['S No.', 'Sl. No.', 'SRL NO', 'SOL', 'Time', 'Order ID', 'Tag', 'Your Account', 'Status', ''], '');
});

/* ---------------------------------------------------------------- statements from different banks */

const HDFC = `Date,Narration,Chq./Ref.No.,Value Dt,Withdrawal Amt.,Deposit Amt.,Closing Balance
01/12/26,UPI-RAHUL SHARMA-RAHUL.S@OKHDFCBANK-HDFC0000001-634512345678-PAYMENT FROM PHONE,0000634512345678,01/12/26,0.00,2500.00,45210.55
02/12/26,UPI-ELECTRICITY BOARD-MSEDCL@ICICI-ICIC0000001-634512345999-BILL,0000634512345999,02/12/26,3200.00,0.00,42010.55
03/12/26,IMPS-634512346000-PRIYA DESHMUKH-HDFC-XXXXXXXX1234-FEE,0000634512346000,03/12/26,0.00,"1,200.00","43,210.55"
05/12/26,NEFT CR-SBIN0000123-SURESH PATIL-SAAVLI STUDY ROOM-SBIN52612057891234,SBIN52612057891234,05/12/26,0.00,"3,000.00","46,210.55"
07/12/26,CHQ DEP - MULTI CITY,000123,07/12/26,0.00,500.00,"46,710.55"
`;
test('HDFC: credits with references and payers, a debit skipped, a cheque deposit kept without a reference', () => {
  const r = read(HDFC);
  assert.equal(r.kind, 'table');
  assert.deepEqual(brief(r), [['2026-12-01', 2500, '634512345678', 'RAHUL SHARMA'], ['2026-12-03', 1200, '634512346000', 'PRIYA DESHMUKH'], ['2026-12-05', 3000, 'SBIN52612057891234', 'SURESH PATIL'], ['2026-12-07', 500, '', '']]);
  assert.deepEqual(r.seen, { rows: 5, debits: 1, other: 0, repeats: 0 });
  assert.deepEqual(r.range, { from: '2026-12-01', to: '2026-12-07' });
  assert.equal(r.credits[0].key, '634512345678'); assert.match(r.credits[3].key, /^h[a-z0-9]+$/);
  assert.equal(r.table.certain, true); assert.deepEqual(r.notes, []);
  assert.deepEqual(r.table.names.slice(0, 2), ['Date', 'Narration']);
});

const SBI = `Account Name :,SAAVLI STUDY ROOM,,,,,
Account Number :,00000012345678901,,,,,
Statement From : 01-12-2026 To : 22-12-2026,,,,,,
Txn Date,Value Date,Description,Ref No./Cheque No.,Debit,Credit,Balance
1 Dec 2026,1 Dec 2026,"UPI/CR/634512347001/ANITA JOSHI/HDFC/anita.j@okhdfcba/Payment from PhonePe",TRANSFER FROM 4897692162094,,"1,500.00","45,210.55"
2 Dec 2026,2 Dec 2026,"UPI/DR/634512347002/MSEB/ICIC/msedcl@icici/Bill",TRANSFER TO 4897692162095,"3,200.00",,"42,010.55"
5 Dec 2026,5 Dec 2026,"CASH DEPOSIT SELF",CDM 7890,,"10,000.00","52,010.55"
,,Closing Balance,,,,"52,010.55"
`;
test('SBI: lines above the header and a footer line are ignored; the bank\'s own reference is used, not "TRANSFER FROM …"', () => {
  const r = read(SBI);
  assert.deepEqual(brief(r), [['2026-12-01', 1500, '634512347001', 'ANITA JOSHI'], ['2026-12-05', 10000, '', '']]);
  assert.deepEqual(r.seen, { rows: 3, debits: 1, other: 1, repeats: 0 }); // the footer has no date
  assert.deepEqual(r.range, { from: '2026-12-01', to: '2026-12-05' });
});

const ICICI = `S No.,Value Date,Transaction Date,Cheque Number,Transaction Remarks,Withdrawal Amount (INR ),Deposit Amount (INR ),Balance (INR )
1,01/12/2026,01/12/2026,,UPI/634512348001/Payment from Ph/vikas.k@ybl/Yes Bank/YBL1234,0.00,800.00,"1,23,456.00"
2,02/12/2026,02/12/2026,,UPI/634512348002/Payment to Ph/shop@ybl/Yes Bank/YBL1235,150.00,0.00,"1,23,306.00"
`;
test('ICICI: the transaction date is preferred to the value date, and a payer without a name is shown by the UPI id', () => {
  const r = read(ICICI);
  assert.deepEqual(brief(r), [['2026-12-01', 800, '634512348001', 'VIKAS K']]);
  assert.equal(r.seen.debits, 1);
  assert.equal(r.table.map.date, 2);
});

test('Kotak and Axis: separate credit and debit columns, with or without a Dr/Cr column', () => {
  const kotak = read(`Sl. No.,Transaction Date,Value Date,Description,Chq / Ref No.,Debit,Credit,Balance,Dr / Cr
1,03-12-2026,03-12-2026,UPI/MEERA IYER/634512349001/Payment from Ph,UPI-634512349001,,2000.00,"50,000.00",CR
2,03-12-2026,03-12-2026,UPI/CANTEEN/634512349002/Payment,UPI-634512349002,80.00,,"49,920.00",DR
`);
  assert.deepEqual(brief(kotak), [['2026-12-03', 2000, '634512349001', 'MEERA IYER']]); assert.equal(kotak.seen.debits, 1);
  const axis = read(`SRL NO,Tran Date,CHQNO,PARTICULARS,DR,CR,BAL,SOL
1,04-12-2026,,UPI/P2A/634512350001/ROHAN PAWAR/HDFC BANK/UPI,,1000.00,20000.00,123
`);
  assert.deepEqual(brief(axis), [['2026-12-04', 1000, '634512350001', 'ROHAN PAWAR']]);
});

test('PhonePe style: an amount column with a Type column says which lines are money in', () => {
  const r = read(`Date,Transaction Details,Type,Amount
"Dec 05, 2026",Received from Sneha Kulkarni,CREDIT,"₹1,500"
"Dec 05, 2026",Paid to Canteen,DEBIT,₹120
"Dec 06, 2026",Something odd,PENDING,₹77
`);
  assert.deepEqual(brief(r), [['2026-12-05', 1500, '', 'Sneha Kulkarni']]);
  assert.deepEqual(r.seen, { rows: 3, debits: 1, other: 1, repeats: 0 }); // a type that says neither way is not guessed at
  assert.match(r.credits[0].key, /^h/);
});

test('Paytm style: + and - in front of the amount, several detail columns, the UPI reference column', () => {
  const r = read(`Date,Time,Transaction Details,Other Transaction Details,Your Account,Amount,UPI Ref No.,Order ID,Remarks,Tag,Comment
06/12/2026,10:42:05,Money received from NIKHIL JADHAV,nikhil.j@okaxis,Axis Bank - 1234,+ Rs.2500,634512351001,2026120612345,Study room fee,#Fee,
06/12/2026,11:00:00,Paid to Tea Stall,tea@paytm,Axis Bank - 1234,- Rs.40,634512351002,2026120612346,,,
`);
  assert.deepEqual(brief(r), [['2026-12-06', 2500, '634512351001', 'NIKHIL JADHAV']]);
  assert.match(r.credits[0].text, /NIKHIL JADHAV \| nikhil\.j@okaxis/);
});

test('a plain list with only date, name and amount: every line is money received unless its words say otherwise; the owner is told to check', () => {
  const r = read(`Date,Name,Amount
05/12/2026,Rahul Sharma,2500
06/12/2026,Priya Deshmukh,1200
06/12/2026,Paid to Tea Stall,40
`);
  assert.deepEqual(r.credits.map((c) => [c.date, c.amount]), [['2026-12-05', 2500], ['2026-12-06', 1200]]);
  assert.equal(r.seen.debits, 1); assert.equal(r.table.certain, false); assert.equal(r.notes.length, 1);
});

test('rows copied from a sheet (tab separated), with amounts that contain commas', () => {
  const r = read('Date\tDescription\tCredit\tDebit\n2026-12-01\tUPI/CR/634512352001/ANIL KUMBHAR/SBIN/anil@sbi/NA\t1,800.00\t\n2026-12-02\tATM WDL\t\t2,000.00\n');
  assert.deepEqual(brief(r), [['2026-12-01', 1800, '634512352001', 'ANIL KUMBHAR']]); assert.equal(r.seen.debits, 1);
});

test('semicolon files and month-first dates are recognised from the data', () => {
  const semi = read('Date;Narration;Credit\n01/12/2026;Fee Rahul;2500\n');
  assert.deepEqual(brief(semi), [['2026-12-01', 2500, '', '']]);
  const us = read('Date,Narration,Credit\n12/25/2026,Fee A,1000\n12/01/2026,Fee B,2000\n');
  assert.deepEqual(us.credits.map((c) => c.date), ['2026-12-01', '2026-12-25']);
  const ind = read('Date,Narration,Credit\n25/12/2026,Fee A,1000\n01/12/2026,Fee B,2000\n');
  assert.deepEqual(ind.credits.map((c) => c.date), ['2026-12-01', '2026-12-25']);
});

test('paise are rounded to the rupee and the difference is kept', () => {
  const r = read('Date,Narration,Credit\n01/12/2026,Fee A,"2,499.40"\n');
  assert.deepEqual([r.credits[0].amount, r.credits[0].paise], [2499, 0.4]);
});

/* ---------------------------------------------------------------- alert messages */

const SMS = `Rs. 2,500.00 credited to HDFC Bank A/c XX1234 on 01-12-26 from VPA rahul.s@okhdfcbank (UPI 634512345678)

Dear UPI user A/C X1234 credited by Rs2500 on 05Dec26 transfer from SURESH PATIL Ref No 634512360001 -SBI

Received Rs.1,200.00 in your Kotak Bank AC X1234 from priya.d@okaxis on 06-12-26.UPI Ref:634512360002.

ICICI Bank Acct XX123 debited with Rs. 600.00 on 07-Dec-26 & credited to shop@ybl. UPI:634512360003.

Rs.1,500.00 credited to A/c XX1234 on 03-12-26 by UPI Ref 634512361111. Avl Bal Rs.45,210.55`;
test('alert messages: credits are read, debit alerts skipped, the balance is never taken for the amount', () => {
  const r = read(SMS);
  assert.equal(r.kind, 'messages');
  assert.deepEqual(brief(r), [['2026-12-01', 2500, '634512345678', 'RAHUL S'], ['2026-12-03', 1500, '634512361111', ''], ['2026-12-05', 2500, '634512360001', 'SURESH PATIL'], ['2026-12-06', 1200, '634512360002', 'PRIYA D']]);
  assert.deepEqual(r.seen, { rows: 5, debits: 1, other: 0, repeats: 0 });
  assert.deepEqual(r.range, { from: '2026-12-01', to: '2026-12-06' });
  assert.deepEqual(r.notes, []);
});

test('alert messages: one per line works too, and a message without a date gets today\'s date with a note', () => {
  const r = read('PhonePe: Received ₹2,500 from Rahul Sharma\nRs. 600.00 credited to A/c XX1234 on 03-12-26 UPI Ref 634512362222');
  assert.deepEqual(r.credits.map((c) => [c.date, c.amount, c.payer]), [['2026-12-03', 600, ''], [TODAY, 2500, 'Rahul Sharma']]);
  assert.equal(r.notes.length, 1); assert.match(r.notes[0], /no date/);
});

test('nothing readable: the owner is told, nothing is invented', () => {
  for (const text of ['', '   \n  ', 'hello there\nthis is not a statement', 'Rs 500 spent at a shop on 01-12-26']) {
    const r = read(text); assert.equal(r.kind, 'none', text); assert.equal(r.credits.length, 0);
  }
  assert.match(read('hello there').notes[0], /could not find any money received/);
  assert.deepEqual(read('').notes, []);
});

/* ---------------------------------------------------------------- safety: repeats, stable keys, choosing columns, size */

test('the same statement read twice gives the same keys; a line that appears twice with its reference is counted once', () => {
  const a = read(HDFC), b = read(HDFC);
  assert.deepEqual(a.credits.map((c) => c.key), b.credits.map((c) => c.key));
  const rows = HDFC.split('\n').slice(1).join('\n'), twice = read(`${HDFC}\n${HDFC}`); // pasted twice, header and all
  assert.deepEqual(brief({ credits: twice.credits.filter((c) => c.ref) }), brief({ credits: a.credits.filter((c) => c.ref) })); assert.equal(twice.seen.repeats, 3);
  assert.equal(twice.credits.length, 5, 'only the cheque deposit, which has no reference to prove it is a repeat, comes twice');
  assert.deepEqual(twice.credits.filter((c) => c.again).map((c) => [c.amount, c.again]), [[500, 2]], 'and it is marked as a possible repeat');
  assert.equal(read(`${HDFC}${rows}`).credits.length, 5);
  assert.ok(a.credits.every((c) => c.again === undefined));
});

test('identical lines without a reference are two payments, kept apart by their keys', () => {
  const r = read('Date,Narration,Credit\n07/12/2026,CASH DEPOSIT,500\n07/12/2026,CASH DEPOSIT,500\n08/12/2026,CASH DEPOSIT,500\n');
  assert.equal(r.credits.length, 3); assert.equal(new Set(r.credits.map((c) => c.key)).size, 3);
  assert.match(r.credits[1].key, /#2$/); assert.deepEqual(r.credits.map((c) => c.again), [undefined, 2, undefined]);
  const again = read('Date,Narration,Credit\n07/12/2026,CASH DEPOSIT,500\n07/12/2026,CASH DEPOSIT,500\n08/12/2026,CASH DEPOSIT,500\n');
  assert.deepEqual(again.credits.map((c) => c.key), r.credits.map((c) => c.key));
});

test('a file whose headings are not recognised: the columns are offered for choosing, then read as chosen', () => {
  const text = 'Dt of txn;Particulars of payment;Money in\n01.12.2026;Rahul S fee;" 2,500"\n02.12.2026;Priya fee;1200\n';
  const first = read(text);
  assert.equal(first.kind, 'none'); assert.equal(first.credits.length, 0);
  assert.deepEqual(first.table.names, ['Dt of txn', 'Particulars of payment', 'Money in']); assert.equal(first.table.rows.length, 3); assert.match(first.notes[0], /Choose them/);
  const chosen = read(text, { map: { header: 0, date: 0, text: [1], credit: 2 } });
  assert.deepEqual(chosen.credits.map((c) => [c.date, c.amount, c.text]), [['2026-12-01', 2500, 'Rahul S fee'], ['2026-12-02', 1200, 'Priya fee']]);
  assert.equal(chosen.notes.length, 0, 'the owner chose, so no doubt is voiced');
});

test('a table whose dates cannot be read says so instead of returning nothing silently', () => {
  const r = read('Date,Narration,Credit\nyesterday,Fee A,1000\nlast week,Fee B,2000\n');
  assert.equal(r.kind, 'none'); assert.match(r.notes[0], /date I can read/); assert.ok(r.table);
});

test(`very long statements are cut at ${MAX_CREDITS} credits with a note`, () => {
  const lines = ['Date,Narration,Credit']; for (let i = 0; i < MAX_CREDITS + 100; i++) lines.push(`01/12/2026,UPI/CR/${String(600000000000 + i)}/PAYER ${i}/HDFC,100`);
  const r = read(lines.join('\n'));
  assert.equal(r.credits.length, MAX_CREDITS); assert.match(r.notes.join(' '), new RegExp(`first ${MAX_CREDITS}`));
});

test('a statement of 5000 lines is read in well under a second', () => {
  const lines = ['Date,Narration,Chq./Ref.No.,Value Dt,Withdrawal Amt.,Deposit Amt.,Closing Balance']; for (let i = 0; i < 5000; i++) lines.push(`${String(1 + (i % 28)).padStart(2, '0')}/12/26,UPI-PAYER ${i}-P${i}@OKHDFCBANK-HDFC0000001-${String(634500000000 + i)}-PAYMENT FROM PHONE,000${634500000000 + i},01/12/26,0.00,"1,200.00","45,210.55"`);
  const t0 = Date.now(), r = read(lines.join('\n')), ms = Date.now() - t0;
  assert.equal(r.credits.length, 5000); assert.ok(ms < 1500, `took ${ms} ms`);
});
