// pdf.js - a small PDF writer for receipts. Pure: numbers and bytes in, bytes out. No libraries.
//
// One page. The page shows a picture (the receipt exactly as the screen draws it, lossless) and, laid over it, the receipt's words as
// INVISIBLE text. So the file looks the same everywhere, and still can be searched, selected, copied (a bank reference, say), read aloud
// by a screen reader, and found by a PDF indexer. The properties (title, author, date) are filled in too.
//
//   buildPdf({ page, space, box, image, text, info }) -> Uint8Array
//     page   { w, h }                    page size in points (1/72 inch), see PAGES
//     space  { w, h }                    the drawing the picture and the text positions are measured in (the receipt's own pixels)
//     box    { x, y, w, h }              where the picture goes on the page, in points from the bottom left, see placeOnPage
//     image  { w, h, data, filter }      the picture's pixels: filter 'flate' (RGB rows from pngRows, deflated) or 'dct' (a JPEG file)
//     text   [{ s, x, y, size, width }]  words in `space` pixels: x, y = left end of the baseline, width = how wide it is drawn
//     info   { title, author, subject, keywords, creator, created }   created = 'YYYY-MM-DD'
//
// Text uses one simple font (Helvetica, never drawn). Letters beyond plain ASCII (the rupee sign, Devanagari names) get codes of their
// own plus a ToUnicode table, so copying them out gives the real letters. Every glyph is given the same width and each run is stretched
// to the width it really has, so a selection follows the words on the picture.

const enc = new TextEncoder();
const bytes = (s) => enc.encode(s);
const num = (x) => String(Math.round(x * 1000) / 1000);
const hex2 = (n) => n.toString(16).toUpperCase().padStart(2, '0');
const hex4 = (n) => n.toString(16).toUpperCase().padStart(4, '0');

/** Page sizes in points. */
export const PAGES = { A5: { w: 419.53, h: 595.28 }, A4: { w: 595.28, h: 841.89 } };

/** The largest box of the drawing's shape that fits the page inside a margin: centred across, at the top. */
export function placeOnPage(page, space, margin = 18) {
  const k = Math.min((page.w - 2 * margin) / space.w, (page.h - 2 * margin) / space.h), w = space.w * k, h = space.h * k;
  return { x: (page.w - w) / 2, y: page.h - margin - h, w, h };
}

/**
 * RGB pixels (3 bytes each, row after row) as PNG-style rows: each row starts with a filter byte and is stored as the difference from
 * its left neighbour or from the row above, whichever is smaller. Flat colours and smooth gradients (a receipt is mostly both) then
 * deflate to a fraction of their size. The PDF is told to undo it with Predictor 15.
 */
export function pngRows(rgb, w, h) {
  const stride = w * 3, out = new Uint8Array((stride + 1) * h), sub = new Uint8Array(stride), up = new Uint8Array(stride);
  for (let y = 0; y < h; y++) {
    const row = y * stride, prev = row - stride; let sSub = 0, sUp = 0, sRaw = 0;
    for (let i = 0; i < stride; i++) {
      const v = rgb[row + i], a = (v - (i >= 3 ? rgb[row + i - 3] : 0)) & 255, b = (v - (y ? rgb[prev + i] : 0)) & 255;
      sub[i] = a; up[i] = b; sRaw += v < 128 ? v : 256 - v; sSub += a < 128 ? a : 256 - a; sUp += b < 128 ? b : 256 - b;
    }
    const o = y * (stride + 1);
    if (sSub <= sUp && sSub <= sRaw) { out[o] = 1; out.set(sub, o + 1); } else if (sUp <= sRaw) { out[o] = 2; out.set(up, o + 1); } else { out[o] = 0; out.set(rgb.subarray(row, row + stride), o + 1); }
  }
  return out;
}

/** A text string for the document properties: plain ASCII as it is, anything else as UTF-16 with a byte-order mark, in hex. */
export function pdfString(s) {
  const t = String(s ?? '').replace(/[\r\n\t]+/g, ' ');
  if (/^[\x20-\x7e]*$/.test(t)) return `(${t.replace(/[\\()]/g, '\\$&')})`;
  let h = 'FEFF'; for (let i = 0; i < t.length; i++) h += hex4(t.charCodeAt(i)); return `<${h}>`;
}
// a day, not a moment: noon UTC, so a viewer in any time zone from UTC-11 to UTC+11 shows the same date
const pdfDate = (d) => { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(d || '')); return m ? `(D:${m[1]}${m[2]}${m[3]}120000Z)` : ''; };

/** Letters used by the invisible text: ASCII keeps its own code, every other letter gets the next free code from 128 up (at most 128 of them; beyond that a "?"). */
function fontFor(runs) {
  const own = new Map(); // code point -> code
  const code = (cp) => {
    if (cp >= 32 && cp < 127) return cp;
    let c = own.get(cp); if (c !== undefined) return c;
    if (own.size >= 128) return 63;
    c = 128 + own.size; own.set(cp, c); return c;
  };
  const coded = runs.map((r) => [...r.s].map((ch) => code(ch.codePointAt(0))));
  const toUni = new Map(); for (let c = 32; c < 127; c++) toUni.set(c, c); for (const [cp, c] of own) toUni.set(c, cp);
  const utf16 = (cp) => (cp < 0x10000 ? hex4(cp) : hex4(0xd800 + ((cp - 0x10000) >> 10)) + hex4(0xdc00 + ((cp - 0x10000) & 0x3ff)));
  const entries = [...toUni.entries()].sort((a, b) => a[0] - b[0]);
  let cmap = '/CIDInit /ProcSet findresource begin\n12 dict begin\nbegincmap\n/CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def\n/CMapName /Adobe-Identity-UCS def\n/CMapType 2 def\n1 begincodespacerange\n<00> <FF>\nendcodespacerange\n';
  for (let i = 0; i < entries.length; i += 100) { const part = entries.slice(i, i + 100); cmap += `${part.length} beginbfchar\n${part.map(([c, cp]) => `<${hex2(c)}> <${utf16(cp)}>`).join('\n')}\nendbfchar\n`; }
  cmap += 'endcmap\nCMapName currentdict /CMap defineresource pop\nend\nend\n';
  const names = [...own.keys()].map((cp) => (cp < 0x10000 ? `uni${hex4(cp)}` : `u${cp.toString(16).toUpperCase()}`));
  return { coded, differences: names.length ? `/Differences [128 ${names.map((n) => `/${n}`).join(' ')}]` : '', cmap, last: own.size ? 127 + own.size : 126 };
}

/** The whole file. */
export function buildPdf({ page, space, box, image, text = [], info = {} }) {
  const runs = text.filter((r) => r && String(r.s).trim() && r.size > 0).map((r) => ({ ...r, s: String(r.s).replace(/[\u0000-\u001f\u007f]/g, ' ') }));
  const font = fontFor(runs), k = box.w / space.w;

  let content = `q\n${num(box.w)} 0 0 ${num(box.h)} ${num(box.x)} ${num(box.y)} cm\n/Im0 Do\nQ\n`;
  if (runs.length) {
    content += 'BT\n3 Tr\n'; // 3 = invisible
    runs.forEach((r, i) => {
      const codes = font.coded[i], size = r.size * k, natural = codes.length * 0.5 * size; // every glyph is 500 units wide
      const tz = r.width > 0 && natural > 0 ? Math.max(5, Math.min(500, ((r.width * k) / natural) * 100)) : 100;
      content += `/F1 ${num(size)} Tf ${num(tz)} Tz 1 0 0 1 ${num(box.x + r.x * k)} ${num(box.y + box.h - r.y * k)} Tm <${codes.map(hex2).join('')}> Tj\n`;
    });
    content += 'ET\n';
  }

  const filters = image.filter === 'dct' ? '/Filter /DCTDecode' : `/Filter /FlateDecode /DecodeParms << /Predictor 15 /Colors 3 /BitsPerComponent 8 /Columns ${image.w} >>`;
  const created = pdfDate(info.created);
  const meta = [['Title', info.title], ['Author', info.author], ['Subject', info.subject], ['Keywords', info.keywords], ['Creator', info.creator || 'Saavli'], ['Producer', 'Saavli']]
    .filter(([, v]) => v).map(([n, v]) => `/${n} ${pdfString(v)}`).join(' ') + (created ? ` /CreationDate ${created} /ModDate ${created}` : '');
  const widths = Array.from({ length: font.last - 31 }, () => 500).join(' ');
  const encoding = `<< /Type /Encoding /BaseEncoding /WinAnsiEncoding${font.differences ? ` ${font.differences}` : ''} >>`;
  const cmap = bytes(font.cmap), contents = bytes(content);

  // objects, in order; a stream object carries its bytes
  const objects = [
    { d: '<< /Type /Catalog /Pages 2 0 R /Lang (en-IN) /ViewerPreferences << /DisplayDocTitle true >> /PageLayout /SinglePage >>' },
    { d: '<< /Type /Pages /Kids [3 0 R] /Count 1 >>' },
    { d: `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${num(page.w)} ${num(page.h)}] /Resources << /XObject << /Im0 5 0 R >> /Font << /F1 6 0 R >> /ProcSet [/PDF /Text /ImageC] >> /Contents 4 0 R >>` },
    { d: `<< /Length ${contents.length} >>`, s: contents },
    { d: `<< /Type /XObject /Subtype /Image /Width ${image.w} /Height ${image.h} /ColorSpace /DeviceRGB /BitsPerComponent 8 ${filters} /Length ${image.data.length} >>`, s: image.data },
    { d: `<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding ${encoding} /FirstChar 32 /LastChar ${font.last} /Widths [${widths}] /FontDescriptor 9 0 R /ToUnicode 7 0 R >>` },
    { d: `<< /Length ${cmap.length} >>`, s: cmap },
    { d: `<< ${meta} >>` },
    { d: '<< /Type /FontDescriptor /FontName /Helvetica /Flags 32 /FontBBox [-166 -225 1000 931] /ItalicAngle 0 /Ascent 718 /Descent -207 /CapHeight 718 /StemV 88 >>' },
  ];

  const chunks = [bytes('%PDF-1.4\n%'), Uint8Array.of(0xe2, 0xe3, 0xcf, 0xd3, 0x0a)], offsets = []; let at = chunks[0].length + chunks[1].length;
  const add = (b) => { chunks.push(b); at += b.length; };
  objects.forEach((o, i) => {
    offsets.push(at); add(bytes(`${i + 1} 0 obj\n${o.d}\n`));
    if (o.s) { add(bytes('stream\n')); add(o.s); add(bytes('\nendstream\n')); }
    add(bytes('endobj\n'));
  });
  const xref = at, n = objects.length + 1;
  add(bytes(`xref\n0 ${n}\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<< /Size ${n} /Root 1 0 R /Info 8 0 R >>\nstartxref\n${xref}\n%%EOF\n`));
  const out = new Uint8Array(at); let p = 0; for (const c of chunks) { out.set(c, p); p += c.length; }
  return out;
}
