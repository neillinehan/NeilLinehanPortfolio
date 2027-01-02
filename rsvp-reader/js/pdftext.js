// PDF files.
//
// A PDF does not contain paragraphs. It contains scraps of text and the spot on
// the page where each one is printed. Everything else, such as lines, columns,
// paragraphs, headings and words split across two lines, has to be worked out
// from those positions. That is what this file does.

import { tidy } from './text.js';
import { raise, lower } from './html.js';

const median = (list) => [...list].sort((a, b) => a - b)[Math.floor(list.length / 2)];

/** The most common value, counting each by its weight. */
function commonest(pairs) {
  const sums = new Map();
  for (const [value, weight] of pairs) sums.set(value, (sums.get(value) ?? 0) + weight);
  let best, most = -1;
  for (const [value, sum] of sums) if (sum > most) [best, most] = [value, sum];
  return best;
}

const half = (n) => Math.round(n * 2) / 2;
const CELL = '\uE000'; // stands for a wide gap, as between the cells of a table, until the end
const ENDS_SENTENCE = /[.!?:;…]["'”’)\]]*$/;
const NUMBERED = /^(?:\d{1,2}(?:\.\d{1,2})*|[A-Z](?:\.\d{1,2})+)\.?\s+\p{Lu}/u; // "3.2 Results"
const CAPTION = /^(?:fig(?:ure)?|table|algorithm|listing|scheme|chart|box)\b/i;
const BULLET = /^(?:[•◦▪‣●○■□–—*·]|\(?(?:\d{1,2}|[a-z]|[ivx]{1,4})[.)])\s/;

// Some files print "ü" as two marks, dots first and then the letter.
const ACCENTS = { '´': '\u0301', '`': '\u0300', '¨': '\u0308', 'ˆ': '\u0302', '˜': '\u0303', 'ˇ': '\u030C', '˘': '\u0306', '˚': '\u030A', '¯': '\u0304', '¸': '\u0327' };
const joinAccents = (s) => s.replace(/ ?([´¨ˆ˜ˇ˘˚¯¸]|(?<=\p{L})`(?=\p{L})) ?(\p{L})/gu,
  (all, accent, letter, at) => (at > 0 && all[0] === ' ' && !/\p{L}/u.test(s[at - 1]) ? ' ' : '') + ((letter === 'ı' ? 'i' : letter) + ACCENTS[accent]).normalize('NFC'));

// ---- Scraps to lines --------------------------------------------------------

/**
 * Joins the scraps of a page into lines, in the order the file lists them. That
 * order nearly always follows the reading order, down one column and then the
 * next, which a simple top-to-bottom sort would scramble.
 */
function toLines(items, page) {
  const lines = [];
  let line = null, spaced = false;
  for (const { str, transform: [a, b, c, d, x, y], width } of items) {
    if (!str.trim()) { if (str) spaced = true; continue; }
    if (Math.abs(b) > Math.abs(a) * 0.1) continue; // sideways text, such as a stamp in the margin
    const size = Math.hypot(c, d);
    if (!size) continue;
    const gap = line ? x - line.right : 0;
    const same = line && Math.abs(y - line.y) < Math.max(size, line.size) * 0.55 && gap > -size * 0.6;
    if (!same) {
      line = { page, y, left: x, right: x + width, size, text: '', letters: new Map(), parts: 0 };
      lines.push(line);
      spaced = false;
    }
    let text = str;
    const small = size < line.size * 0.8;
    if (small && line.parts) {
      const before = line.text.at(-1) ?? '';
      const up = y - line.y > size * 0.2;
      if (up && /^[\s\d,*†‡§¶∗]+$/.test(str) && /[\p{L}\p{P}]/u.test(before) && !/(?:^|[\s(])\p{L}$/u.test(line.text)) continue; // a footnote marker
      text = up ? raise(str.trim()) : y < line.y ? lower(str.trim()) : str;
    }
    if (line.parts) {
      if (gap > size * 1.8) line.text = `${line.text.trimEnd()}${CELL}`; // cells of a table, names in a row
      else if ((spaced || gap > size * 0.17) && !/\s$/.test(line.text) && !/^\s/.test(text)) line.text += ' ';
    }
    line.text += text;
    line.parts++;
    line.right = Math.max(line.right, x + width);
    line.letters.set(half(size), (line.letters.get(half(size)) ?? 0) + str.length);
    if (!small && size > line.size * 1.25) { line.size = size; line.y = y; } // began with something small
    spaced = /\s$/.test(str);
  }
  for (const l of lines) {
    l.size = commonest(l.letters);
    l.text = joinAccents(tidy(l.text));
  }
  return lines.filter((l) => l.text);
}

/** Drops running titles and page numbers: text that sits in the same margin page after page. */
function dropMargins(pages) {
  const seen = new Map();
  const key = (l) => `${l.text.toLowerCase().replace(/\d+|\b[ivxlc]+\b/g, '#')}@${Math.round(l.y / 4)}`;
  const inMargin = (l, height) => l.y > height * 0.9 || l.y < height * 0.1;
  for (const { lines, height } of pages) {
    for (const k of new Set(lines.filter((l) => inMargin(l, height)).map(key))) seen.set(k, (seen.get(k) ?? 0) + 1);
  }
  for (const page of pages) {
    page.lines = page.lines.filter((l) => {
      if (!inMargin(l, page.height)) return true;
      if (/^(?:page\s*)?[-–—\s]*(?:\d{1,4}|[ivxlc]{1,7})[-–—\s]*(?:(?:of|\/)\s*\d{1,4})?$/i.test(l.text)) return false;
      return seen.get(key(l)) < 3;
    });
  }
}

// ---- Lines to paragraphs ----------------------------------------------------

/**
 * Measures the left and right edges of the column each line belongs to. Only
 * lines that start near the same place count, so a wide title above two columns
 * does not make either of them look wider than it is.
 */
function measureColumns(lines) {
  const known = new Map();
  for (const line of lines) {
    const spot = `${line.size} ${Math.round(line.left)}`;
    if (!known.has(spot)) {
      const near = lines.filter((l) => l.size === line.size && Math.abs(l.left - line.left) < line.size * 5);
      const rights = near.map((l) => l.right).sort((a, b) => a - b);
      known.set(spot, {
        left: commonest(near.filter((l) => l.left < line.left + 1).map((l) => [Math.round(l.left), 1])),
        right: rights[Math.floor((rights.length - 1) * 0.9)],
      });
    }
    line.column = known.get(spot);
  }
}

function startsParagraph(line, last, first, pitch) {
  const { size, column } = line;
  if (Math.abs(size - last.size) > Math.max(size, last.size) * 0.07) return true;
  if (line.text.includes(CELL) || last.text.includes(CELL)) return true; // rows of a table
  if (BULLET.test(line.text)) return true;
  const moved = line.page !== last.page || line.y > last.y + size; // top of the next column or page
  const fall = last.y - line.y;
  if (!moved && fall > (pitch.get(size) ?? size * 1.25) * 1.3) return true;

  // Lines are broken where the next word would not fit. If it would have, the
  // paragraph ended there.
  const wordWidth = (line.right - line.left) * (line.text.match(/^\S+/)[0].length + 1) / line.text.length;
  if (last.right + wordWidth + size * 0.5 < last.column.right) return true;

  const indent = line.left - column.left, lastIndent = last.left - last.column.left;
  const step = size * 0.7;
  if (indent > step && lastIndent < step && ENDS_SENTENCE.test(last.text)) return true; // an indented first line
  if (indent < step && lastIndent > step && last !== first) return true;               // out of a hanging indent
  return moved && ENDS_SENTENCE.test(last.text) && indent > step;
}

/** Words that appear whole somewhere in the text, to judge words split by a line end. */
function vocabulary(lines) {
  const words = new Set();
  for (const { text } of lines) for (const w of text.toLowerCase().split(/[^\p{L}\p{N}-]+/u).slice(1, -1)) words.add(w);
  return words;
}

const FIRST_HALF = new Set(('self non high low well long short large small fine cross real full half two three four five one ' +
  'first second third state end left right single double multi all ill ever hard soft old new best top open close deep wide').split(' '));
const ONLY_AN_ENDING = /^(?:ish|ly|er|ers|est|ness|ing|ings|ed|less|en|ened|ment|ments|tion|tions|ful|ty|al|able|ance|ence)$/;

/**
 * Joins two lines. A hyphen at the end of the first may only be there because
 * the word did not fit ("readmis-" + "sion"), or it may belong to the word
 * ("high-" + "level"). The rest of the document usually settles which.
 */
function joinLines(text, next, words) {
  const m = text.match(/([\p{L}\p{N}]+)([-‐])$/u);
  const n = next.match(/^([\p{L}\p{N}]+)(-\p{L})?/u);
  if (!m || !n) return `${text}${/[—–/]$/.test(text) ? '' : ' '}${next}`;
  const a = m[1].toLowerCase(), b = n[1].toLowerCase();
  const isPart = () => {
    if (!/^\p{Ll}/u.test(next)) return false;                         // "Anglo-" + "Saxon", "CIFAR-" + "10"
    if (words.has(a + b)) return true;
    if (words.has(`${a}-${b}`) || n[2]) return false;                 // "English-" + "to-German"
    if (/\p{L}-\p{L}+[-‐]$/u.test(text)) return false;                 // "end-to-" + "end"
    if (ONLY_AN_ENDING.test(b)) return true;
    if (FIRST_HALF.has(a)) return false;
    return !(a.length > 3 && words.has(a) && b.length > 3 && (words.has(b) || /^\p{L}{4,}(?:ed|ing|en)$/u.test(b)));
  };
  return isPart() ? text.slice(0, -1) + next : text + next;
}

/**
 * `pages` is a list of { items, height }, straight from pdf.js.
 * Returns blocks; each also carries the page and height it came from.
 */
export function pagesToBlocks(pages) {
  const layout = pages.map(({ items, height }, i) => ({ height, lines: toLines(items, i) }));
  dropMargins(layout);
  const lines = layout.flatMap((p) => p.lines);
  if (!lines.length) return [];

  const body = commonest(lines.map((l) => [l.size, l.text.length]));
  const falls = new Map();
  for (let i = 1; i < lines.length; i++) {
    const fall = lines[i - 1].y - lines[i].y, { size } = lines[i];
    if (lines[i].size === lines[i - 1].size && fall > size * 0.8 && fall < size * 2.2) falls.set(size, [...(falls.get(size) ?? []), fall]);
  }
  const pitch = new Map([...falls].filter(([, list]) => list.length > 3).map(([size, list]) => [size, median(list)]));
  const words = vocabulary(lines);

  let paragraphs = [];
  for (const { lines: list } of layout) {
    measureColumns(list);
    for (const line of list) {
      const p = paragraphs.at(-1);
      if (!p || startsParagraph(line, p.last, p.first, pitch)) {
        paragraphs.push({ text: line.text, size: line.size, page: line.page, y: line.y, first: line, last: line });
      } else {
        p.text = joinLines(p.text, line.text, words);
        p.last = line;
      }
    }
  }
  paragraphs = setAside(rejoin(paragraphs, body, words), body);

  const sizes = [...new Set(paragraphs.filter((p) => p.size > body * 1.06).map((p) => p.size))].sort((a, b) => b - a);
  return paragraphs.map((p) => {
    const { size, page, y } = p, text = p.text.replaceAll(CELL, ' · ');
    if (p.aside) return { t: 'x', label: p.aside, text, page, y };
    const short = text.length < 160 && /\p{L}{2}/u.test(text) && !/[.,;]$/.test(text);
    if (short && size > body * 1.06) return { t: 'h', l: Math.min(5, sizes.indexOf(size) + 1), text, page, y };
    if (short && text.length < 90 && NUMBERED.test(text)) return { t: 'h', l: Math.min(6, sizes.length + 1), text, page, y };
    return { t: /^[•◦▪‣●○■□]\s/.test(text) ? 'li' : 'p', text: text.replace(/^[•◦▪‣●○■□]\s+/, ''), page, y };
  });
}

/**
 * A figure, a caption or a footnote can sit in the middle of a sentence that
 * runs on to the next column or page. Put the sentence back together and move
 * whatever interrupted it to after the paragraph.
 */
function rejoin(paragraphs, body, words) {
  const isText = (p) => p.size === body && !p.text.includes(CELL);
  for (let i = 0; i < paragraphs.length; i++) {
    const p = paragraphs[i];
    while (isText(p) && p.text.length > 60 && !ENDS_SENTENCE.test(p.text)) {
      let found = -1;
      for (let k = i + 1; k < paragraphs.length && k <= i + 40; k++) {
        const q = paragraphs[k];
        if (q.page > p.last.page + 1) break;
        if (!isText(q) || q.text.length < 12) continue;
        const elsewhere = q.page !== p.last.page || q.y > p.last.y;          // the next column or page
        const justBelow = !elsewhere && p.last.y - q.y < p.size * 3.5;        // a tall formula pushed it down
        if (/^\p{Ll}/u.test(q.text) && (elsewhere || justBelow)) { found = k; break; }
        if (q.text.length > 60 && !CAPTION.test(q.text)) break;              // a paragraph of its own: stop looking
      }
      if (found < 0) break;
      const [q] = paragraphs.splice(found, 1);
      p.text = joinLines(p.text, q.text, words);
      p.last = q.last;
    }
  }
  return paragraphs;
}

/**
 * The labels of a chart and the cells of a table make no sense one word at a
 * time. They stay in the full text, but as one block that the one-word view
 * shows as a single "[figure]", "[table]" or "[formula]".
 */
function setAside(paragraphs, body) {
  const isText = (p) => p.size > body * 1.06 || CAPTION.test(p.text) || NUMBERED.test(p.text);
  const isRow = (p) => p.size <= body * 1.06 && p.text.includes(CELL);
  const isScrap = (p) => isRow(p) || (!isText(p) && (!/\p{L}{2}/u.test(p.text) ||
    (p.size < body * 0.97 && p.text.length < 45 && !ENDS_SENTENCE.test(p.text))));
  const out = [];
  for (let i = 0; i < paragraphs.length; i++) {
    if (!isScrap(paragraphs[i])) { out.push(paragraphs[i]); continue; }
    // Gather a run of scraps, along with up to three short lines at a time between them.
    let to = i + 1, table = isRow(paragraphs[i]);
    for (let k = to, between = 0; k < paragraphs.length; k++) {
      const p = paragraphs[k];
      if (isScrap(p)) { to = k + 1; between = 0; table ||= isRow(p); continue; }
      const short = !isText(p) && (ENDS_SENTENCE.test(p.text) ? table && p.text.length < 60 : p.text.length < 70);
      if (!short || ++between > 3) break;
    }
    const run = paragraphs.slice(i, to), text = run.map((p) => p.text).join('\n');
    if (/^\d{1,3}$/.test(text)) out.push(run[0]); // a chapter with only a number
    else if (/\p{L}{2}|\d{2}/u.test(text)) {
      const formula = run.length === 1 && /\(\d+(?:\.\d+)?\)$/.test(text);
      out.push({ ...run[0], text, aside: formula ? '[formula]' : table ? '[table]' : '[figure]' });
    }
    i = to - 1;
  }
  return out;
}

// ---- Reading the file -------------------------------------------------------

export async function readPdf(file, onProgress = () => {}) {
  const pdfjs = await import('../vendor/pdfjs-6.5.438.js');
  pdfjs.GlobalWorkerOptions.workerSrc = new URL('../vendor/pdfjs-6.5.438.worker.js', import.meta.url).href;
  const task = pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()), verbosity: 0, isEvalSupported: false });
  let pdf;
  try {
    pdf = await task.promise;
  } catch (e) {
    if (e?.name === 'PasswordException') throw new Error('This PDF is locked with a password. Save an unlocked copy and open that.');
    throw new Error('This PDF is damaged and can’t be opened.');
  }
  try {
    const pages = [];
    for (let n = 1; n <= pdf.numPages; n++) {
      const page = await pdf.getPage(n);
      const { items } = await page.getTextContent();
      pages.push({ items: items.filter((i) => 'str' in i), height: page.view[3] - page.view[1] });
      page.cleanup();
      onProgress(n / pdf.numPages);
    }
    const blocks = pagesToBlocks(pages);
    if (blocks.reduce((n, b) => n + b.text.length, 0) < pdf.numPages * 5) {
      throw new Error('This PDF holds pictures of pages, not text, so there are no words in it to read.');
    }
    const info = await pdf.getMetadata().catch(() => null);
    return { title: tidy(info?.info?.Title ?? ''), by: tidy(info?.info?.Author ?? ''), toc: await outline(pdf, blocks), blocks: blocks.map(({ page, y, ...b }) => b) };
  } finally {
    task.destroy();
  }
}

/** The PDF's own chapter list, if it has one, matched to the blocks it points at. */
async function outline(pdf, blocks) {
  const list = [];
  const visit = async (items, depth) => {
    for (const item of items ?? []) {
      try {
        const to = typeof item.dest === 'string' ? await pdf.getDestination(item.dest) : item.dest;
        const page = await pdf.getPageIndex(to[0]);
        const y = to[1]?.name === 'XYZ' ? to[3] : to[1]?.name === 'FitH' ? to[2] : null;
        const block = blocks.findIndex((b) => b.page > page || (b.page === page && (y === null || b.y <= y + 2)));
        if (block >= 0) list.push({ title: tidy(item.title).replace(/\n/g, ' '), block, depth });
      } catch { /* a chapter that points nowhere is left out */ }
      if (depth < 2) await visit(item.items, depth + 1);
    }
  };
  await visit(await pdf.getOutline().catch(() => null), 0);
  return list;
}
