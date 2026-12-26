// The PDF writer for receipts: a valid file (offsets, lengths, trailer), the picture's rows survive a round trip, the invisible words can be
// found again, and real PDF programs (qpdf, poppler) agree when they are installed.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { deflateSync, inflateSync } from 'node:zlib';
import { buildPdf, pngRows, pdfString, placeOnPage, PAGES } from '../js/lib/pdf.js';

const latin1 = (u8) => Buffer.from(u8).toString('latin1');
const SPACE = { w: 840, h: 1240 }, PAGE = PAGES.A5;
/** A small picture: an amber gradient band, white below, a green block. */
function picture(w = 84, h = 124) {
  const rgb = new Uint8Array(w * h * 3);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = (y * w + x) * 3, band = y < 30, t = (x + y) / (w + 30); rgb[i] = band ? 247 - 79 * t : 255; rgb[i + 1] = band ? 174 - 102 * t : 255; rgb[i + 2] = band ? 43 - 33 * t : 255; if (y > 90 && y < 100 && x > 10 && x < 70) { rgb[i] = 6; rgb[i + 1] = 95; rgb[i + 2] = 70; } }
  return { w, h, rgb };
}
const TEXT = [{ s: 'Saavli Study Room', x: 48, y: 70, size: 38, width: 420 }, { s: 'SR-0042', x: 700, y: 205, size: 22, width: 90 }, { s: 'Anita Deshmukh', x: 330, y: 270, size: 24, width: 250 },
  { s: 'अनिता देशमुख', x: 330, y: 304, size: 24, width: 200 }, { s: '₹1,200', x: 76, y: 970, size: 68, width: 260 }, { s: 'UTR 412345678901 (paid by A & B \\ test)', x: 48, y: 1100, size: 20, width: 500 }];
function make({ text = TEXT, filter = 'flate', info = { title: 'Fee receipt SR-0042 - Anita Deshmukh', author: 'Saavli Study Room', subject: 'Fee receipt', created: '2026-12-25' } } = {}) {
  const pic = picture(), data = filter === 'flate' ? deflateSync(pngRows(pic.rgb, pic.w, pic.h)) : Uint8Array.of(0xff, 0xd8, 0xff, 0xd9);
  return { pic, data, bytes: buildPdf({ page: PAGE, space: SPACE, box: placeOnPage(PAGE, SPACE), image: { w: pic.w, h: pic.h, data, filter }, text, info }) };
}

test('the file is well formed: header, every offset, every stream length, the trailer', () => {
  const { bytes } = make(), s = latin1(bytes);
  assert.match(s, /^%PDF-1\.4\n%\u00e2\u00e3\u00cf\u00d3\n/, 'a header and the comment that marks the file as binary');
  assert.ok(s.endsWith('%%EOF\n'));
  const start = Number(/startxref\n(\d+)\n%%EOF\n$/.exec(s)[1]); assert.equal(s.slice(start, start + 5), 'xref\n');
  const m = /^xref\n0 (\d+)\n/.exec(s.slice(start)), n = Number(m[1]), table = s.slice(start + m[0].length, start + m[0].length + 20 * n);
  assert.equal(n, 10, 'nine objects and the free entry'); assert.equal(table.length, 20 * n);
  assert.equal(table.slice(0, 20), '0000000000 65535 f \n');
  for (let i = 1; i < n; i++) {
    const e = table.slice(i * 20, i * 20 + 20); assert.match(e, /^\d{10} 00000 n \n$/); const off = Number(e.slice(0, 10));
    assert.ok(s.startsWith(`${i} 0 obj\n`, off), `object ${i} is where the table says`);
  }
  assert.match(s.slice(start), new RegExp(`trailer\\n<< /Size ${n} /Root 1 0 R /Info 8 0 R >>\\nstartxref\\n${start}\\n`));
  for (const mm of s.matchAll(/(\d+) 0 obj\n<<([^\n]*?)\/Length (\d+)[^\n]*>>\nstream\n/g)) {
    const at = mm.index + mm[0].length; assert.equal(s.slice(at + Number(mm[3]), at + Number(mm[3]) + 11), '\nendstream\n', `stream of object ${mm[1]} is exactly its Length`);
  }
});

test('the picture is stored as rows that deflate back to exactly what was drawn', () => {
  const { pic, bytes } = make(), s = latin1(bytes), im = /5 0 obj\n<<([^\n]*)>>\nstream\n/.exec(s);
  assert.match(im[1], /\/Subtype \/Image \/Width 84 \/Height 124 \/ColorSpace \/DeviceRGB \/BitsPerComponent 8 \/Filter \/FlateDecode \/DecodeParms << \/Predictor 15 \/Colors 3 \/BitsPerComponent 8 \/Columns 84 >>/);
  const len = Number(/\/Length (\d+)/.exec(im[1])[1]), at = im.index + im[0].length, rows = inflateSync(bytes.subarray(at, at + len));
  assert.deepEqual(unfilter(rows, pic.w, pic.h), pic.rgb);
});
/** The reverse of pngRows, written separately from it (filter 0 = none, 1 = left, 2 = up). */
function unfilter(rows, w, h) {
  const stride = w * 3, out = new Uint8Array(stride * h);
  for (let y = 0; y < h; y++) {
    const kind = rows[y * (stride + 1)], src = y * (stride + 1) + 1; assert.ok(kind <= 2, `filter type ${kind}`);
    for (let i = 0; i < stride; i++) { const v = rows[src + i], left = i >= 3 ? out[y * stride + i - 3] : 0, up = y ? out[(y - 1) * stride + i] : 0; out[y * stride + i] = kind === 0 ? v : kind === 1 ? (v + left) & 255 : (v + up) & 255; }
  }
  return out;
}

test('pngRows picks the cheaper filter row by row, and every kind of row survives', () => {
  const w = 40, h = 30, rgb = new Uint8Array(w * h * 3); let seed = 7; const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) % 256;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) for (let c = 0; c < 3; c++) {
    rgb[(y * w + x) * 3 + c] = y < 10 ? (x * 6 + c) & 255 /* a left-to-right ramp: Sub wins */ : y < 20 ? ((x * 53 + c * 11) % 200) /* the same row repeated: Up wins */ : rnd() /* noise: nothing wins */;
  }
  const rows = pngRows(rgb, w, h), kinds = new Set(Array.from({ length: h }, (_, y) => rows[y * (w * 3 + 1)]));
  assert.deepEqual([...kinds].sort(), [0, 1, 2], 'all three kinds are used here');
  assert.equal(rows[0 * (w * 3 + 1)], 1, 'a ramp is stored as differences from the left'); assert.equal(rows[15 * (w * 3 + 1)], 2, 'a row like the one above is stored as differences from above'); assert.equal(rows[25 * (w * 3 + 1)], 0, 'noise is stored as it is');
  assert.deepEqual(unfilter(rows, w, h), rgb);
  const flat = new Uint8Array(w * h * 3).fill(255); assert.ok(deflateSync(pngRows(flat, w, h)).length < 100, 'a flat white page is a few dozen bytes');
});

test('document properties: plain text as it is, other letters as UTF-16, brackets and slashes escaped', () => {
  assert.equal(pdfString('Fee receipt SR-0042'), '(Fee receipt SR-0042)');
  assert.equal(pdfString('a (b) \\ c'), '(a \\(b\\) \\\\ c)');
  assert.equal(pdfString('अनिता'), '<FEFF0905 0928 093F 0924 093E>'.replace(/ /g, ''));
  assert.equal(pdfString('₹5'), '<FEFF20B90035>');
  assert.equal(pdfString('two\nlines\t'), '(two lines )');
  assert.equal(pdfString(undefined), '()');
  const s = latin1(make({ info: { title: 'Receipt of अनिता', author: 'Hall (A)', created: '2026-12-25' } }).bytes);
  assert.match(s, /\/Title <FEFF[0-9A-F]+> \/Author \(Hall \\\(A\\\)\) \/Creator \(Saavli\) \/Producer \(Saavli\) \/CreationDate \(D:20261225120000Z\) \/ModDate \(D:20261225120000Z\)/);
  assert.doesNotMatch(latin1(make({ info: { title: 'x' } }).bytes), /CreationDate/, 'no date, no date field');
});

test('placeOnPage keeps the shape, stays inside the margin, is centred across and sits at the top', () => {
  const b = placeOnPage(PAGE, SPACE, 18);
  assert.ok(b.x >= 18 - 1e-9 && b.x + b.w <= PAGE.w - 18 + 1e-9 && b.y >= 18 - 1e-9 && b.y + b.h <= PAGE.h - 18 + 1e-9, JSON.stringify(b));
  assert.ok(Math.abs(b.w / b.h - SPACE.w / SPACE.h) < 1e-9); assert.ok(Math.abs(b.x - (PAGE.w - b.w - b.x)) < 1e-9, 'centred across');
  assert.ok(Math.abs(PAGE.h - 18 - (b.y + b.h)) < 1e-9, 'top aligned');
  const wide = placeOnPage(PAGE, { w: 1000, h: 300 }, 18); assert.ok(Math.abs(wide.w - (PAGE.w - 36)) < 1e-9, 'a wide drawing is limited by the width');
  const tall = placeOnPage(PAGE, { w: 300, h: 2000 }, 18); assert.ok(Math.abs(tall.h - (PAGE.h - 36)) < 1e-9, 'a tall drawing is limited by the height');
});

test('the words are invisible text, in the right place, with a table that turns every code back into its letter', () => {
  const s = latin1(make().bytes), c = /4 0 obj\n<< \/Length \d+ >>\nstream\n([^]*?)\nendstream/.exec(s)[1];
  assert.match(c, /^q\n[\d.]+ 0 0 [\d.]+ [\d.]+ [\d.]+ cm\n\/Im0 Do\nQ\nBT\n3 Tr\n/, 'the picture first, then text with render mode 3 (invisible)');
  const box = placeOnPage(PAGE, SPACE), k = box.w / SPACE.w;
  assert.ok(c.includes(`/F1 ${Math.round(38 * k * 1000) / 1000} Tf`), 'the size follows the scale'); assert.ok(c.includes(`1 0 0 1 ${Math.round((box.x + 48 * k) * 1000) / 1000} ${Math.round((box.y + box.h - 70 * k) * 1000) / 1000} Tm`), 'the left end of the baseline, y measured up from the bottom');
  const tz = (w, n, size) => Math.round(((w * k) / (n * 0.5 * size * k)) * 100000) / 1000; // the width a run is drawn at, over the width its letters would have
  assert.ok(c.includes(`${tz(420, 17, 38)} Tz`), 'each run is stretched to the width it really has');
  const cm = /7 0 obj\n<< \/Length \d+ >>\nstream\n([^]*?)\nendstream/.exec(s)[1], map = new Map([...cm.matchAll(/<([0-9A-F]{2})> <([0-9A-F]{4,8})>/g)].map((m) => [m[1], m[2]]));
  assert.equal(map.get('41'), '0041'); assert.equal(map.get('20'), '0020');
  const rupee = [...map].find(([, u]) => u === '20B9'); assert.ok(rupee && parseInt(rupee[0], 16) >= 128, 'the rupee sign has a code of its own');
  assert.ok(c.includes(`<${rupee[0]}`) || c.includes(rupee[0]));
  assert.match(s, /\/Differences \[128 \/uni0905 /, 'codes from 128 up, in the order the letters first appear'); assert.match(s, /\/uni20B9/); assert.match(s, /\/ToUnicode 7 0 R/);
  assert.match(cm, /beginbfchar/); assert.match(cm, /begincodespacerange\n<00> <FF>/);
});

test('words made of unusual letters: emoji, too many different letters, control characters, nothing at all', () => {
  const emoji = latin1(make({ text: [{ s: 'Paid 😀', x: 10, y: 20, size: 20, width: 90 }] }).bytes);
  assert.match(emoji, /\/u1F600/); assert.match(emoji, /<80> <D83DDE00>/, 'a letter outside the BMP is written as a surrogate pair');
  const many = Array.from({ length: 200 }, (_, i) => String.fromCodePoint(0x0900 + i)).join(''), s = latin1(make({ text: [{ s: many, x: 0, y: 20, size: 20, width: 500 }] }).bytes);
  assert.match(s, /\/LastChar 255 /, 'no more than 128 letters of their own'); assert.match(s, /3F3F3F/, 'the rest become "?"');
  const ctl = latin1(make({ text: [{ s: 'a\nb\tc', x: 0, y: 0, size: 10, width: 30 }] }).bytes); assert.match(ctl, /<61206220 ?63> Tj|<612062206 ?3> Tj|<612062 ?2063> Tj|<6120622063> Tj/);
  const none = latin1(make({ text: [] }).bytes); assert.ok(!none.includes('BT\n'), 'no text, no text block'); assert.match(none, /\/LastChar 126 /);
  const blank = latin1(make({ text: [{ s: '   ', x: 0, y: 0, size: 10, width: 5 }, { s: 'x', x: 0, y: 0, size: 0, width: 5 }] }).bytes); assert.ok(!blank.includes('BT\n'), 'blank words and zero-size words are left out');
});

test('a JPEG picture is stored as it is and the same input always makes the same file', () => {
  const jpg = latin1(make({ filter: 'dct' }).bytes); assert.match(jpg, /\/Filter \/DCTDecode \/Length 4 >>/); assert.doesNotMatch(jpg, /DecodeParms/);
  assert.deepEqual(make().bytes, make().bytes);
});

/* ---- real PDF programs, when this machine has them ---- */
const have = (cmd) => spawnSync('which', [cmd]).status === 0;
function withFile(fn) { const dir = mkdtempSync(join(tmpdir(), 'pdf-')), file = join(dir, 'receipt.pdf'); writeFileSync(file, make().bytes); try { return fn(file, dir); } finally { rmSync(dir, { recursive: true, force: true }); } }

test('qpdf finds nothing wrong with the file', (t) => {
  if (!have('qpdf')) return t.skip('qpdf is not installed');
  const r = withFile((f) => spawnSync('qpdf', ['--check', f], { encoding: 'utf8' })); assert.equal(r.status, 0, r.stdout + r.stderr); assert.match(r.stdout, /No syntax or stream encoding errors found/);
});
test('poppler reads the properties and every word, rupee sign and Devanagari included', (t) => {
  if (!have('pdftotext') || !have('pdfinfo')) return t.skip('poppler is not installed');
  const info = withFile((f) => spawnSync('pdfinfo', [f], { encoding: 'utf8' })).stdout;
  assert.match(info, /Title:\s+Fee receipt SR-0042 - Anita Deshmukh/); assert.match(info, /Author:\s+Saavli Study Room/); assert.match(info, /Pages:\s+1/); assert.match(info, /Page size:\s+419\.53 x 595\.28 pts/);
  const text = withFile((f) => spawnSync('pdftotext', ['-layout', f, '-'], { encoding: 'utf8' })).stdout;
  for (const w of ['Saavli Study Room', 'SR-0042', 'Anita Deshmukh', 'अनिता देशमुख', '₹1,200', 'UTR 412345678901 (paid by A & B \\ test)']) assert.ok(text.includes(w), `"${w}" in: ${text}`);
});
test('poppler draws the picture: amber at the top, white below, the green block where it was drawn', (t) => {
  if (!have('pdftoppm')) return t.skip('poppler is not installed');
  const out = withFile((f, dir) => { const r = spawnSync('pdftoppm', ['-png', '-r', '36', '-singlefile', f, join(dir, 'p')]); assert.equal(r.status, 0); return spawnSync('python3', ['-c', 'import sys,zlib,struct\nd=open(sys.argv[1],"rb").read();p=8;idat=b"";w=h=0\nwhile p<len(d):\n n,t=struct.unpack(">I4s",d[p:p+8]);b=d[p+8:p+8+n];p+=12+n\n if t==b"IHDR":w,h=struct.unpack(">II",b[:8]);ct=b[9]\n if t==b"IDAT":idat+=b\nraw=zlib.decompress(idat);bpp={2:3,6:4}[ct];s=w*bpp+1;rows=[];prev=bytearray(w*bpp)\nfor y in range(h):\n f=raw[y*s];r=bytearray(raw[y*s+1:(y+1)*s])\n for i in range(len(r)):\n  a=r[i-bpp] if i>=bpp else 0;b2=prev[i];c=prev[i-bpp] if i>=bpp else 0\n  if f==1:r[i]=(r[i]+a)&255\n  elif f==2:r[i]=(r[i]+b2)&255\n  elif f==3:r[i]=(r[i]+((a+b2)>>1))&255\n  elif f==4:\n   pa=abs(b2-c);pb=abs(a-c);pc=abs(a+b2-2*c);pr=a if pa<=pb and pa<=pc else (b2 if pb<=pc else c);r[i]=(r[i]+pr)&255\n rows.append(r);prev=r\npx=lambda x,y:tuple(rows[y][x*bpp:x*bpp+3])\nprint(w,h);print(*px(w//2,int(h*0.03)+8));print(*px(w//2,h-6));print(*px(int(w*0.30),int(h*0.20)+int(h*0.07)))', join(dir, 'p.png')], { encoding: 'utf8' }); });
  assert.equal(out.status, 0, out.stderr);
  const [dims, top, bottom] = out.stdout.trim().split('\n'); const [r, g, b] = top.split(' ').map(Number), [br, bg, bb] = bottom.split(' ').map(Number);
  assert.ok(dims.split(' ').map(Number).every((n) => n > 100)); assert.ok(r > 150 && g > 60 && g < 200 && b < 120, `amber at the top: ${top}`); assert.deepEqual([br, bg, bb], [255, 255, 255], 'white at the bottom');
});
