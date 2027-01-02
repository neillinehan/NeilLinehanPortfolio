// The text of a PDF.
//
// A PDF does not contain paragraphs. It contains scraps of text and the spot on
// the page where each one is printed. Everything else, such as lines, columns,
// paragraphs, headings and words split across two lines, has to be worked out
// from those positions. That is what this file does. (See pdffile.js for how the
// file itself is read.)
//
// Nothing here touches the screen, so all of it can be tested with Node.

import { tidy, capitals, NO_SPACES } from './text.js';
import { raise, lower } from './html.js';
import { placeChapters, findPrinted } from './chapters.js';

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
const SPLIT = '\u00AD'; // a hyphen that is only there because the line ends ("soft hyphen")
const ENDS_SENTENCE = /[.!?:;…]["'”’)\]]*$/;
const wideGap = (text) => (/[.!?:;]["'”’]?\s*$/.test(text) ? 3.2 : 1.8); // the gap between two cells, in sizes of the letters: old books leave a lot of room after a sentence
const NUMBERED = /^(?:\d{1,2}(?:\.\d{1,2})*|[A-Z](?:\.\d{1,2})+)\.?\s+\p{Lu}/u; // "3.2 Results"
const SECTION = /^(?:[IVXLC]{1,7}|[A-Z]|\d{1,2})\.?$/; // "IV" on a line of its own
const CAPTION = /^(?:fig(?:ure)?|table|algorithm|listing|scheme|chart|box)\b/i;
const BULLET = /^(?:[•◦▪‣●○■□–—*·]|\(?(?:\d{1,2}|[a-z]|[ivx]{1,4})[.)])\s/;
const PAGE_NUMBER = /^(?:page\s*)?[-–—\s]*(\d{1,4}|[ivxlc]{1,7})[-–—\s]*(?:(?:of|\/)\s*\d{1,4})?$/i;

// Some files print "ü" as two marks, dots first and then the letter.
const ACCENTS = { '´': '\u0301', '`': '\u0300', '¨': '\u0308', 'ˆ': '\u0302', '˜': '\u0303', 'ˇ': '\u030C', '˘': '\u0306', '˚': '\u030A', '¯': '\u0304', '¸': '\u0327' };
const joinAccents = (s) => s.replace(/ ?([´¨ˆ˜ˇ˘˚¯¸]|(?<=\p{L})`(?=\p{L})) ?(\p{L})/gu,
  (all, accent, letter, at) => (at > 0 && all[0] === ' ' && !/\p{L}/u.test(s[at - 1]) ? ' ' : '') + ((letter === 'ı' ? 'i' : letter) + ACCENTS[accent]).normalize('NFC'));

const RIGHT_TO_LEFT = /[\u0590-\u08FF\uFB1D-\uFDFF\uFE70-\uFEFC]/g; // Hebrew and Arabic
const SHAPED = /[\uFB1D-\uFDFF\uFE70-\uFEFC]+/g; // the same letters, in the shape they have at one spot in a word

// ---- Scraps to lines --------------------------------------------------------

/**
 * Joins the scraps of a page into lines, in the order the file lists them. That
 * order nearly always follows the reading order, down one column and then the
 * next, which a simple top-to-bottom sort would scramble.
 */
export function toLines(items) {
  const count = (letters) => items.reduce((n, { str }) => n + (str.match(letters)?.length ?? 0), 0);
  const mirrored = count(RIGHT_TO_LEFT) > count(/\p{L}/gu) / 2; // seen in a mirror, a page that runs from right to left is like any other
  if (mirrored) items = items.map((i) => ({ ...i, transform: [...i.transform.slice(0, 4), -i.transform[4] - i.width, i.transform[5]] }));
  const lines = [];
  let line = null, spaced = false;
  for (const { str, transform: [a, b, c, d, x, y], width, bold } of items) {
    if (!str.trim()) { if (str) spaced = true; continue; }
    if (Math.abs(b) > Math.abs(a) * 0.1) continue; // sideways text, such as a stamp in the margin
    const size = Math.hypot(c, d);
    if (!size) continue;
    const scrap = { str, x, y, right: x + width, size, bold, spaced: spaced && !mirrored };
    spaced = false;
    const same = line && Math.abs(y - line.y) < Math.max(size, line.size) * 0.55 &&
      (x - line.right > -size * 0.6 || mirrored && Math.min(...line.parts.map((p) => p.x)) - scrap.right > -size * 0.6); // files list such a line from either end
    if (!same && fillGap(lines, scrap)) continue;
    if (!same) {
      line = { y, size, right: -Infinity, parts: [] };
      lines.push(line);
      scrap.spaced = false;
    }
    line.parts.push(scrap);
    line.right = Math.max(line.right, scrap.right);
    if (size > line.size * 1.25) { line.size = size; line.y = y; } // began with something small
  }
  if (mirrored) for (const { parts } of lines) parts.sort((a, b) => a.x - b.x);
  return lines.map(compose).filter((l) => l.text && l.text !== SPLIT);
}

/** Some files list the links and the bold words of a page after all the other text. Such a scrap belongs in the gap that was left for it in a line. */
function fillGap(lines, scrap) {
  const room = scrap.size * 0.35;
  for (const line of lines.slice(-90)) {
    if (Math.abs(scrap.y - line.y) > scrap.size * 0.12 || scrap.size > line.size * 1.25 || scrap.size < line.size * 0.8) continue;
    const { parts } = line, next = parts.findIndex((p) => p.x > scrap.x), before = parts.at(next < 0 ? -1 : next - 1), after = parts[next];
    const fits = next === 0 ? after.x - scrap.right > -room && after.x - scrap.right < scrap.size * 0.6
      : scrap.x - before.right > -room && (after ? after.x - scrap.right > -room : scrap.x - before.right < scrap.size * 0.6);
    if (!fits) continue;
    parts.splice(next < 0 ? parts.length : next, 0, scrap);
    line.right = Math.max(line.right, scrap.right);
    return true;
  }
  return false;
}

/** Writes out the scraps of a line as text. */
function compose({ parts, y, size: main }) {
  const letters = new Map(), [first] = parts;
  let text = '', right = first.x, heavy = 0;
  parts.forEach(({ str, x, y: at, right: end, size, bold, spaced }, k) => {
    let piece = str;
    if (k && size < main * 0.8) {
      const up = at - y > size * 0.2;
      if (up && /^[\s\d,*†‡§¶∗]+$/.test(str) && /[\p{L}\p{P}]$/u.test(text) && !/(?:^|[\s(])\p{L}$/u.test(text)) return; // a footnote marker
      piece = up ? raise(str.trim()) : at < y ? lower(str.trim()) : str;
    }
    const gap = x - right;
    if (k && gap > size * wideGap(text)) text = `${text.trimEnd()}${CELL}`; // cells of a table, names in a row
    else if (k && (spaced || gap > size * 0.17) && !/\s$/.test(text) && !/^\s/.test(piece)) text += ' ';
    text += piece;
    right = Math.max(right, end);
    letters.set(half(size), (letters.get(half(size)) ?? 0) + str.length);
    if (bold) heavy += str.length;
  });
  return { y, left: first.x, right, size: commonest(letters), bold: heavy > text.length * 0.8, text: joinAccents(tidy(text)).replace(SHAPED, (s) => s.normalize('NFKC')) + (/\u00AD\s*$/.test(text) ? SPLIT : '') };
}

/**
 * Does the same for a line read off a picture (see scan-worker.js), which comes as words. Returns a line like the ones above,
 * with what else is known about it: how sure the recognizer was, which part of the page it's in, and whether that is a box.
 */
export function toLine({ words, y, left, right, size, thick, trust, part, box }, height) {
  const gaps = words.slice(1).map((w, k) => w.left - words[k].right);
  const usual = median([...gaps, 0]); // in a narrow column, all the gaps in a line can be wide
  const text = words.map((w, k) => (k ? (gaps[k - 1] > Math.max(size * wideGap(words[k - 1].text), 3 * usual) ? CELL : ' ') : '') + w.text).join('');
  const round = (n) => Math.round(n * 10) / 10;
  return { y: round(height - y), left: round(left), right: round(right), size: round(size), thick: Math.round(thick * 100) / 100, trust, part, box, text: tidy(text) };
}

/**
 * The text that another machine put behind a picture stands in the right places, but its sizes are often guesses, which
 * change from line to line. But the lines of a text are all equally far apart. Those get the same size.
 */
function evenGuesses(pages) {
  for (const { lines } of pages) {
    const falls = lines.slice(1).map((l, k) => lines[k].y - l.y), pitch = commonest(falls.filter((f) => f > 0).map((f) => [half(f), 1]));
    for (let i = 0, to; i < lines.length; i = to) {
      for (to = i + 1; Math.abs(falls[to - 1] - pitch) < pitch * 0.1 && Math.abs(lines[to].left - lines[to - 1].left) < pitch * 2; to++);
      const run = lines.slice(i, to), size = median(run.flatMap((l) => Array(l.text.length).fill(l.size)));
      for (const l of run) Object.assign(l, { size, guess: run.length < 3 });
    }
  }
}

/**
 * Sizes that were measured on a picture are never quite the same twice. This
 * makes those the same that are close, and finds the bold lines by how thick
 * their strokes are.
 */
function evenOut(lines) {
  for (let rest = lines; rest.length;) {
    const size = commonest(rest.map((l) => [half(l.size), l.text.length])), near = [], others = [];
    for (const l of rest) (Math.abs(l.size - size) <= size * 0.1 ? near : others).push(l);
    const exact = median(near.map((l) => l.size));
    for (const l of near) l.size = exact;
    rest = others;
  }
  // A line that fills its column and goes on in the next one is as large as that one, even if it was measured otherwise.
  const letters = new Map();
  for (const l of lines) letters.set(l.size, (letters.get(l.size) ?? 0) + l.text.length);
  for (let i = 1; i < lines.length; i++) {
    const a = lines[i - 1], b = lines[i], low = Math.min(a.size, b.size);
    if (a.size === b.size || !follows(b, a) || Math.max(a.size, b.size) > low * 1.4 || ENDS_SENTENCE.test(a.text) || a.right < b.right - low * 2) continue;
    a.size = b.size = letters.get(a.size) > letters.get(b.size) ? a.size : b.size;
  }
  const body = commonest(lines.map((l) => [l.size, l.text.length]));
  const usual = median(lines.filter((l) => l.size === body).map((l) => l.thick ?? 0));
  for (const l of lines) if (l.thick) l.bold = l.thick > usual * (l.size < body ? 1.35 : 1.2);
}

/** Whether a line stands right below another, in the same column. */
const follows = (b, a) => a && a.page === b.page && a.box === b.box && a.y > b.y && a.y - b.y < Math.max(a.size, b.size) * 1.6 && Math.abs(a.left - b.left) < b.size * 3;

/** Pictures are full of things that look like text to a recognizer. Most can be told by letters that are far too wide or too narrow, or by how unsure it was. */
function isNoise(line, last) {
  if (line.trust === undefined) return false;
  const wide = (line.right - line.left) / line.size / line.text.length;
  if (line.text.length > 2 && (wide > 0.95 || wide < 0.15)) return !STARS.test(line.text);
  return line.trust < 60 && !follows(line, last);
}
const STARS = /^[k*x+]{2,5}$/; // the recognizer doesn't know the three stars that stand between two parts of a text

// ---- Running titles and page numbers ----------------------------------------

/** The heights at which a page has text, from the top down: [{ y, lines }]. Lines side by side count as one. */
function rowsOf(lines) {
  const rows = [];
  for (const line of [...lines].sort((a, b) => b.y - a.y)) {
    if (rows.length && rows.at(-1).y - line.y < line.size * 0.5) rows.at(-1).lines.push(line);
    else rows.push({ y: line.y, lines: [line] });
  }
  return rows;
}

/** Drops what stands in the margins: running titles and page numbers. */
function dropMargins(pages, body) {
  const found = new Set();
  // Anything in the margin that says the same, apart from a number, on three pages or more.
  const seen = new Map();
  const key = (l, rough, top) => (rough ? `${l.text.split(CELL).sort((a, b) => b.length - a.length)[0].toLowerCase().replace(/[^\p{L}]+/gu, '')}@${top}` // the number beside it is often misread
    : `${l.text.toLowerCase().replace(/\d+|\b[ivxlc]+\b/g, '#')}@${Math.round(l.y / 4)}`);
  const inMargin = (l, height) => l.y > height * 0.9 || l.y < height * 0.1;
  const keys = pages.map(({ lines, height, rough }) => new Map(lines.filter((l) => inMargin(l, height)).map((l) => [l, key(l, rough, l.y > height / 2)])));
  for (const page of keys) for (const k of new Set(page.values())) seen.set(k, (seen.get(k) ?? 0) + 1);
  for (const page of keys) for (const [l, k] of page) if (PAGE_NUMBER.test(l.text) || seen.get(k) > 2 && k.indexOf('@') > 4) found.add(l);
  // Many titles change from page to page, and on a scan they are often cut off or misread. But they stand by themselves,
  // in the same place on many pages.
  const all = pages.filter((p) => p.lines.length).map((page) => ({ page, rows: rowsOf(page.lines) }));
  const pitch = commonest(all.flatMap(({ rows }) => rows.slice(1).map((r, i) => [half(rows[i].y - r.y), 1]))) ?? body * 1.25;
  const apart = [];
  for (const { page, rows } of all) {
    for (const list of [rows, rows.toReversed()]) {
      for (let i = 0, from = 0; i < 3 && i < list.length - 1; i++) {
        if (Math.abs(list[i].y - list[i + 1].y) < pitch * 1.35) continue;
        apart.push({ page, top: list === rows, full: rows.length > 7, at: list === rows ? page.height - list[i].y : list[i].y, lines: list.slice(from, i + 1).flatMap((r) => r.lines) });
        from = i + 1;
      }
    }
  }
  const full = all.filter(({ rows }) => rows.length > 7).length;
  for (const a of apart) {
    const near = a.page.rough ? pitch * 0.6 : 3, like = apart.filter((b) => b.full && b.top === a.top && Math.abs(a.at - b.at) < near).length;
    const title = like > 2 && like > full * 0.3 && a.lines.every((l) => l.text.length < 90 && l.size < body * 1.15);
    const atEdge = a.page.rough && a.top && a.at < a.page.height * 0.06 && a.lines.every((l) => l.size < body * 0.85); // small print along the top of a scan
    if (title || atEdge) for (const l of a.lines) found.add(l);
  }
  for (const page of pages) {
    const gone = page.lines.filter((l) => found.has(l)), ends = gone.flatMap((l) => l.text.split(CELL)).flatMap((s) => [s.match(/^\d{1,4}(?=\s|$)/), s.match(/(?<=^|\s)\d{1,4}$/)]);
    page.number = ends.find(Boolean)?.[0];
    page.lines = page.lines.filter((l) => !found.has(l));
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
    const spot = `${line.part} ${line.size} ${Math.round(line.left)}`;
    if (!known.has(spot)) {
      const near = lines.filter((l) => l.part === line.part && l.size === line.size && Math.abs(l.left - line.left) < line.size * 5);
      const rights = near.map((l) => l.right).sort((a, b) => a - b);
      known.set(spot, {
        left: commonest(near.filter((l) => l.left < line.left + 1).map((l) => [Math.round(l.left), 1])),
        right: rights[Math.floor((rights.length - 1) * 0.9)],
      });
    }
    line.column = known.get(spot);
  }
  // A quotation can have margins of its own. Then a few lines in a row start at the same place, and end at about the same place.
  for (let i = 0, to; i < lines.length; i = to) {
    const { left, size } = lines[i], run = [lines[i]];
    for (to = i + 1; to < lines.length && lines[to].size === size && Math.abs(lines[to].left - left) < size * 0.35 && lines[to].y < lines[to - 1].y; to++) run.push(lines[to]);
    if (run.length < 3) continue;
    const right = Math.max(...run.map((l) => l.right)), full = run.filter((l) => right - l.right < (right - left) * 0.2);
    const verse = run.filter((l) => /^["“‘'(]?[\p{Lu}\d]/u.test(l.text)).length > run.length * 0.6; // every line of a poem or an address begins with a capital
    if (full.length >= run.length * 0.6 && !verse) for (const l of run) l.column = { left: commonest(run.map((l) => [Math.round(l.left), 1])), right, own: left - l.column.left > size * 0.7 };
  }
}

function startsParagraph(line, last, first, pitch, body) {
  const { size, column } = line;
  if (Math.abs(size - last.size) > Math.max(size, last.size) * 0.07) return true;
  if (line.text.includes(CELL) || last.text.includes(CELL)) return true; // rows of a table
  const ends = ENDS_SENTENCE.test(last.text);
  if (SECTION.test(last.text) && last.left - line.left > size * 3) return true;
  if (BULLET.test(line.text) && (ends || !/^\(?[a-z]/.test(line.text))) return true; // ("i think" can begin any line)
  const moved = line.page !== last.page || line.y > last.y + size; // top of the next column or page
  const fall = last.y - line.y;
  if (!moved && fall > (pitch.get(`${size} ${line.page}`) ?? pitch.get(size) ?? size * (size > body * 1.25 ? 1.6 : 1.25)) * 1.3) return true;
  if (NUMBERED.test(line.text) && (line.bold || NUMBERED.test(last.text))) return true;
  if (line.bold !== last.bold && (ends || moved)) return true;
  if (size > body * 1.25 && line.bold === last.bold && !moved && !ends) return false; // a title on two lines

  // Lines are broken where the next word would not fit. If it would have, the
  // paragraph ended there.
  const wordWidth = (line.right - line.left) * (line.text.match(/^\S+/)[0].length + 1) / line.text.length;
  const spare = size * (line.trust === undefined || ends ? 0.5 : 1.5); // on a picture, edges are only measured
  if (last.right + wordWidth + spare < last.column.right) return true;

  const indent = line.left - column.left, lastIndent = last.left - last.column.left;
  const step = size * 0.7;
  if (column.own !== last.column.own && ends) return true;                             // into or out of a quotation with its own margins
  if (indent > step && lastIndent < step && ends) return true;                         // an indented first line
  if (indent < step && lastIndent > step && last !== first) return true;               // out of a hanging indent
  return moved && ends && indent > step;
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
  const end = text.slice(-50); // (a paragraph can be long)
  if (end.endsWith(SPLIT)) return text.slice(0, -1).replace(/[-‐]$/, '') + next;
  const m = end.match(/([\p{L}\p{N}]+)([-‐])$/u);
  const n = m && next.match(/^([\p{L}\p{N}]+)(-\p{L})?/u);
  if (!n) return `${text}${/[—–/]$/.test(end) || NO_SPACES.test(next[0]) && NO_SPACES.test(end.slice(-2)) ? '' : ' '}${next}`; // (in Chinese, a comma can be last)
  const a = m[1].toLowerCase(), b = n[1].toLowerCase();
  const isPart = () => {
    if (!/^\p{Ll}/u.test(next)) return false;                         // "Anglo-" + "Saxon", "CIFAR-" + "10"
    if (words.has(a + b)) return true;
    if (words.has(`${a}-${b}`) || n[2]) return false;                 // "English-" + "to-German"
    if (/\p{L}-\p{L}+[-‐]$/u.test(end)) return false;                  // "end-to-" + "end"
    if (ONLY_AN_ENDING.test(b)) return true;
    if (FIRST_HALF.has(a)) return false;
    return !(a.length > 3 && words.has(a) && b.length > 3 && (words.has(b) || /^\p{L}{4,}(?:ed|ing|en)$/u.test(b)));
  };
  return isPart() ? text.slice(0, -1) + next : text + next;
}

/** Gathers lines into paragraphs: { text, size, page, y, bold, first, last, boxes }, the first and last being lines. */
function gather(lines, { pitch, words, body }) {
  const paragraphs = [];
  for (const line of lines) {
    const p = paragraphs.at(-1);
    if (!p || p.last.turn < line.turn - 1 || startsParagraph(line, p.last, p.first, pitch, body)) {
      paragraphs.push({ text: line.text, size: line.size, page: line.page, y: line.y, bold: line.bold, first: line, last: line, boxes: [] });
    } else {
      p.text = joinLines(p.text, line.text, words);
      p.bold &&= line.bold;
      p.last = line;
    }
    line.paragraph = paragraphs.at(-1);
  }
  return paragraphs;
}

/**
 * Turns pages into blocks. A page is { height, lines } (see toLines), with `rough` if a machine read its text
 * off a picture, or { height, waiting: true, words, extra } if that still has to be done, or { height, lines: [],
 * failed: true } if it can't be. `words` is how many it is thought to have, if that's known. An `extra` page is a
 * picture in a file that otherwise has its own text.
 * Each block also carries the page where it begins, and the height on it.
 */
export function pagesToBlocks(pages) {
  const layout = pages.map(({ height, lines = [], rough }, page) => ({
    height, rough, lines: lines.map((l) => ({ ...l, page })).filter((l, i, all) => !isNoise(l, all[i - 1])),
  }));
  const bodyOf = (lines) => commonest(lines.map((l) => [l.size, l.text.length]));
  // In a scan, some text can come from the file and some from our own recognizer (that has a `trust`). They don't measure alike.
  const rough = layout.filter((p) => p.rough).flatMap((p) => p.lines), ours = rough.filter((l) => l.trust !== undefined), theirs = rough.filter((l) => l.trust === undefined);
  for (const l of ours) if (STARS.test(l.text)) l.text = '* * *';
  evenGuesses(layout.filter((p) => p.rough && !p.lines.some((l) => l.trust !== undefined)));
  evenOut(ours);
  evenOut(theirs);
  if (ours.length && theirs.length) {
    const from = bodyOf(ours), to = bodyOf(theirs);
    if (Math.abs(from - to) < to * 0.3) for (const l of ours) l.size = l.size === from ? to : l.size * to / from;
  }
  dropMargins(layout, bodyOf(layout.flatMap((p) => p.lines)));
  const lines = layout.flatMap((p) => p.lines), body = bodyOf(lines);
  layout.reduce((turn, p, i) => { // counts the pages, without those that have no text at all
    for (const l of p.lines) l.turn = turn;
    return turn + (p.lines.length || pages[i].waiting && !pages[i].extra ? 1 : 0);
  }, 0);
  const typical = median(layout.filter((p) => p.lines.length > 5).map((p) => p.lines.reduce((n, l) => n + l.text.split(' ').length, 0))) ?? 250;

  const falls = new Map(); // from each line to the next, by their size. The pages of a scan can also have different scales
  for (let i = 1; i < lines.length; i++) {
    const fall = lines[i - 1].y - lines[i].y, { size, page } = lines[i];
    if (lines[i].size !== lines[i - 1].size || fall < size * 0.8 || fall > size * 2.2) continue;
    for (const key of layout[page].rough ? [size, `${size} ${page}`] : [size]) falls.set(key, [...falls.get(key) ?? [], fall]);
  }
  const how = { body, words: vocabulary(lines), pitch: new Map([...falls].filter(([key, list]) => list.length > (key === +key ? 3 : 7)).map(([key, list]) => [key, median(list)])) };

  // Boxes beside the text are gathered apart from it, and each goes after the paragraph that it stands next to.
  const inBox = (l) => l.box !== undefined;
  for (const { lines } of layout) for (const part of [lines.filter((l) => !inBox(l)), lines.filter(inBox)]) measureColumns(part);
  const main = gather(lines.filter((l) => !inBox(l)), how);
  const boxes = gather(lines.filter(inBox), how);
  for (const box of boxes) {
    const at = lines.indexOf(box.first), beside = lines.slice(0, at).findLast((l) => !inBox(l)) ?? lines.slice(at).find((l) => !inBox(l));
    if (beside) beside.paragraph.boxes.push(box); else main.push(box);
    box.quote = true;
  }
  const paragraphs = setAside(rejoin(withWaiting(main, pages, typical), how), body).flatMap((p) => [p, ...p.boxes]);

  // A heading is larger than the text on its page, which in some chapters is larger than in the others. Sizes on a picture are only measured, so there it has to be clearly larger.
  const usual = layout.map((p) => { const size = bodyOf(p.lines); return p.lines.filter((l) => l.size === size).length > 7 ? Math.max(size, body) : body; });
  const isLarge = (p) => p.size > usual[p.page] * (p.first?.guess ? 1.3 : layout[p.page].rough ? 1.14 : 1.06);
  const alone = (p) => p.first === p.last && p.first.left - p.first.column.left > p.size * 3; // one line, and not at the margin
  const large = [...new Set(paragraphs.filter(isLarge).map((p) => p.size))].sort((a, b) => b - a);
  return paragraphs.map((p) => {
    const { size, page, y } = p, x = p.first?.left, text = p.text.replaceAll(CELL, ' · ').replaceAll(SPLIT, '').replace(/^[•◦▪‣●○■□]\s+/, '');
    if (p.unread) return { t: 'x', label: p.waiting ? `Page ${page + 1}` : '[picture]', text, page, y, waiting: p.waiting };
    if (p.aside) return { t: 'x', label: p.aside, text, page, y, x };
    if (p.quote) return { t: 'q', text, page, y, x };
    const loud = capitals(text.replace(/\.$/, '')) && size >= body; // old books end a heading with a period
    const short = text.length < 160 && /\p{L}{2}/u.test(text) && (loud || !/[.,;-]["'”’]?$/.test(text)) && !(p.first.trust < 75);
    if (short && isLarge(p)) return { t: 'h', l: Math.min(5, large.indexOf(size) + 1), text, page, y, x };
    if (short && text.length < 90 && (NUMBERED.test(text) && (p.bold || !/\p{Ll}$/u.test(text) || text.length < 50) || p.bold && !CAPTION.test(text) && !/:$/.test(text) || loud) || SECTION.test(text) && alone(p)) {
      return { t: 'h', l: Math.min(6, large.length + 1), text, page, y, x };
    }
    return { t: text.length < p.text.length ? 'li' : 'p', text, page, y, x };
  }).filter((b) => b.text);
}

/** Puts something in the place of each page that still has to be read, or can't be. */
function withWaiting(paragraphs, pages, typical) {
  const out = [];
  let k = 0;
  pages.forEach(({ height, waiting, failed, extra, words = typical }, page) => {
    while (k < paragraphs.length && paragraphs[k].page <= page) out.push(paragraphs[k++]);
    if (waiting || failed) {
      const text = `Page ${page + 1} is a picture. ${failed ? 'It couldn’t be read.' : 'It hasn’t been read yet.'}`;
      out.push({ text, unread: true, waiting: failed || extra ? undefined : Math.max(1, words), size: 0, page, y: height, boxes: [] });
    }
  });
  return out;
}

/**
 * A figure, a caption or a footnote can sit in the middle of a sentence that
 * runs on to the next column or page. Put the sentence back together and move
 * whatever interrupted it to after the paragraph.
 */
function rejoin(paragraphs, { body, words }) {
  const isText = (p) => (p.size === body || p.size > body && p.text.length > 160) && !p.unread && !p.text.includes(CELL);
  for (let i = 0; i < paragraphs.length; i++) {
    const p = paragraphs[i];
    while (isText(p) && p.text.length > 60 && !ENDS_SENTENCE.test(p.text)) {
      let found = -1;
      for (let k = i + 1; k < paragraphs.length && k <= i + 40; k++) {
        const q = paragraphs[k];
        if (q.waiting) break;
        if (q.unread) continue;
        if (q.first.turn > p.last.turn + 1) break;
        if (!isText(q) || q.text.length < 12) continue;
        const elsewhere = q.page !== p.last.page || q.y > p.last.y;          // the next column or page
        const justBelow = !elsewhere && p.last.y - q.y < p.size * 3.5;        // a tall formula pushed it down
        if (/^\p{Ll}/u.test(q.text) && (elsewhere || justBelow)) { found = k; break; }
        if (q.text.length > 60 && !CAPTION.test(q.text)) break;              // a paragraph of its own: stop looking
      }
      if (found < 0) break;
      const [q] = paragraphs.splice(found, 1);
      p.text = joinLines(p.text, q.text, words);
      p.boxes.push(...q.boxes);
      p.last = q.last;
    }
  }
  return paragraphs;
}

/**
 * The labels of a chart and the cells of a table make no sense one word at a
 * time. They stay in the full text, but as one block that the RSVP view
 * shows as a single "[figure]", "[table]" or "[formula]".
 */
function setAside(paragraphs, body) {
  const isText = (p) => p.unread || p.size > body * 1.06 || CAPTION.test(p.text) || NUMBERED.test(p.text);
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
    const run = paragraphs.slice(i, to), text = run.map((p) => p.text).join('\n'), boxes = run.flatMap((p) => p.boxes);
    if (/^\d{1,3}$/.test(text)) out.push(run[0]); // a chapter with only a number
    else if (/\p{L}{2}|\d{2}/u.test(text)) {
      const formula = run.length === 1 && /\(\d+(?:\.\d+)?\)$/.test(text);
      out.push({ ...run[0], text, boxes, aside: formula ? '[formula]' : table ? '[table]' : '[figure]' });
    } else if (boxes.length) out.push(...boxes);
    i = to - 1;
  }
  return out;
}

// ---- Both at once ------------------------------------------------------------

/** What readPdf found (see pdffile.js) becomes { blocks, toc }, with the chapters in toc if there's a list of them in the file or in the text. */
export function pagesToText({ pages, outline }) {
  const blocks = pagesToBlocks(pages), given = placeChapters(outline, blocks);
  return { blocks, toc: given.length > 1 ? given : findPrinted(pages, blocks) };
}
