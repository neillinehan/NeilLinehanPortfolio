// PDF files: opens one and gets the text of each page.
//
// That text can come from two places. Most files hold it. But a scan is made of
// pictures, and then either there is no text in the file, or there is what some
// machine once read off the pictures, which can be good or full of mistakes. So
// this looks at the text of every page, and where it's missing or bad, the page
// is left to be read off its picture (see scan.js).
//
// How the text becomes paragraphs and headings is in pdftext.js.

import { tidy } from './text.js';
import { toLines } from './pdftext.js';
import { Scan } from './scan.js';

const vendor = (name) => new URL(`../vendor/${name}`, import.meta.url).href;

/** Goes into the names of the texts made from PDFs. Raise it when this or pdftext.js gets better, and a file that's opened again is read again. */
export const EDITION = 1;

/** Opens a PDF. `askPassword(wrong)` is called if it's locked. Returns { pdf, ops, password, close }. */
export async function openPdf(file, { password, askPassword } = {}) {
  const pdfjs = await import('../vendor/pdfjs-6.5.438.js');
  Object.assign(pdfjs.GlobalWorkerOptions, { workerSrc: vendor('pdfjs-6.5.438.worker.js'), rendererSrc: vendor('pdfjs-6.5.438.renderer.js') });
  const task = pdfjs.getDocument({
    data: new Uint8Array(await file.arrayBuffer()), password, wasmUrl: vendor('pdfjs-6.5.438/'), verbosity: 0, isEvalSupported: false,
    fontExtraProperties: true, // their names, which tell bold from plain
  });
  try {
    return { pdf: await task.promise, ops: pdfjs.OPS, password, close: () => task.destroy() };
  } catch (e) {
    if (e?.name !== 'PasswordException') throw new Error('This PDF is damaged and can’t be opened.');
    const answer = await askPassword?.(e.code === pdfjs.PasswordResponses.INCORRECT_PASSWORD);
    if (!answer) throw new DOMException('This PDF is locked with a password.', 'AbortError');
    return openPdf(file, { password: answer, askPassword });
  }
}

// ---- One page ---------------------------------------------------------------

/** Two changes of position, one after the other. In a PDF each is six numbers: [a, b, c, d, x, y]. */
const times = ([a, b, c, d, x, y], m) => [
  a * m[0] + c * m[1], b * m[0] + d * m[1], a * m[2] + c * m[3], b * m[2] + d * m[3], a * m[4] + c * m[5] + x, b * m[4] + d * m[5] + y,
];

/** The scraps of text on a page, and where they stand when it's the right way up. Heights are counted from the bottom edge. */
async function scrapsOf(page) {
  const { width, height, transform } = page.getViewport({ scale: 1 });
  const { items } = await page.getTextContent(), scraps = items.filter((i) => i.str !== undefined);
  let place = times([1, 0, 0, -1, 0, height], transform), tall = height;
  // A wide table is often printed sideways on an upright page. If that's how most of the text stands, turn the page.
  const runs = [0, 0, 0, 0]; // how many letters run to the right, up, to the left, and down
  for (const { str, transform } of scraps) {
    const [a, b] = times(place, transform);
    runs[Math.abs(a) >= Math.abs(b) ? (a < 0 ? 2 : 0) : (b > 0 ? 1 : 3)] += str.trim().length;
  }
  const way = runs.findIndex((n) => n > runs.reduce((a, b) => a + b) * 0.8);
  if (way === 1) place = times([0, -1, 1, 0, 0, width], place);
  if (way === 2) place = times([-1, 0, 0, -1, width, height], place);
  if (way === 3) place = times([0, 1, -1, 0, height, 0], place);
  if (way % 2 === 1) tall = width;
  return { height: tall, scraps: scraps.map(({ str, transform, width, fontName }) => ({ str, width, fontName, transform: times(place, transform) })) };
}

/** The name of a font, which is known once the page has been looked at. */
function fontName(page, font) {
  try { return page.commonObjs.get(font).name ?? ''; } catch { return ''; }
}
const BOLD = /bold|black|heavy|demi|medi\b|-dm\b/i;
const TRACED = /^Fd\d+/; // Adobe's ClearScan copies every letter on a picture into fonts with such names

/**
 * Looks at what is drawn on a page: how much of it is covered by pictures, and how much of its text a machine has read
 * off a picture, both from 0 to 1. Such text is put there so that it can't be seen, or it's drawn with traced letters.
 */
async function look(page, ops) {
  const { fnArray, argsArray } = await page.getOperatorList(), { width, height } = page.getViewport({ scale: 1 });
  const pictures = new Set([ops.paintImageXObject, ops.paintInlineImageXObject, ops.paintImageMaskXObject]), before = [];
  let now = [1, 0, 0, 1, 0, 0], covered = 0, guessed = 0, text = 0, mode = 0, traced = false;
  fnArray.forEach((op, i) => {
    const args = argsArray[i];
    if (op === ops.save || op === ops.paintFormXObjectBegin) before.push(now);
    if (op === ops.restore || op === ops.paintFormXObjectEnd) now = before.pop() ?? now;
    if (op === ops.transform) now = times(now, args);
    if (op === ops.paintFormXObjectBegin && args?.[0]) now = times(now, args[0]);
    if (pictures.has(op)) covered += Math.abs(now[0] * now[3] - now[1] * now[2]); // a picture fills a square of 1 by 1, which has been stretched
    if (op === ops.setTextRenderingMode) [mode] = args;
    if (op === ops.setFont) traced = TRACED.test(fontName(page, args[0]));
    if (op === ops.showText) { text++; if (mode === 3 || traced) guessed++; }
  });
  return { covered: Math.min(1, covered / (width * height)), guessed: text ? guessed / text : 0, drawn: fnArray.length };
}

// ---- The whole file ---------------------------------------------------------

const textOf = (lines) => lines.map((l) => l.text).join('\n');
const spread = (list, n) => [...new Set(Array.from({ length: n }, (_, k) => list[Math.floor((k + 0.5) / n * list.length)]))].filter((x) => x !== undefined);

// Words that any text in the commonest languages with Latin letters is full of.
const COMMON = new Set(('a the of and to in is that for it as with de la el los las que en y un una del se les des et le du est pour der die das und den von zu mit ' +
  'ist nicht ein eine di il che per non con do da os não uma em het een van dat och att det som på av er og nie się na w i z o ve bir és az').split(' '));

/** Some files hold letters that only look right when they're drawn. Taken as text they are nonsense, such as "Uif rvjdl cspxo gpy". */
function isNonsense(text) {
  if ((text.match(/[\uE000-\uF8FF\uFFFD]/g)?.length ?? 0) > text.length * 0.05) return true;
  const words = text.toLowerCase().match(/\p{Script=Latin}+/gu) ?? [];
  return words.length > 200 && words.filter((w) => COMMON.has(w)).length < words.length * 0.04;
}

const BAD = 0.06;   // the share of words that aren't words, from which on the text of a scanned page isn't good enough
const MANY = 0.3;   // the share of pages with bad text, from which on all pages are read again, so that they're all alike
const FIRST = 2;    // pages that have to be read before the document opens

/** How much good there is in a text: the words, less those that aren't words, which also take away from the others. */
const worth = ({ all, bad }) => all - 2 * bad;

/** What a page comes to once it has been read off its picture: that, or the text from the file if it was clearly better, or if it couldn't be read. */
export function settle({ height, own, extra }, read) {
  if (own && !(read && worth(own) < worth(read) * 1.1 + 5)) return { height, lines: own.lines, rough: true };
  if (!read) return { height, lines: [], failed: true };
  return { height: read.height, rough: true, lines: extra && read.all - read.bad < 25 ? [] : read.lines }; // an extra page is one without text in a file that has some: it may be just a picture
}

/**
 * Reads a PDF. Returns { title, by, outline, password, pages, scan }. Each page is { height, lines }, with `rough` if a machine
 * read it off a picture, or { height, waiting: true, … } if that still has to be done. Then `scan` is there to do it, and
 * settle() makes a page of what it finds. `onProgress(how)` is called with how far it is, from 0 to 1, or in a few words.
 */
export async function readPdf(file, { onProgress = () => {}, askPassword } = {}) {
  const opened = await openPdf(file, { askPassword }), { pdf, ops, close } = opened, all = pdf.numPages;
  let scan;
  const quit = () => { if (scan) scan.stop(); else close(); };
  try {
    const info = (await pdf.getMetadata().catch(() => null))?.info ?? {}, pages = [], fonts = new Map();
    const lookAt = async (k) => {
      const page = await pdf.getPage(k + 1), seen = await look(page, ops);
      page.cleanup();
      return seen;
    };
    // Is it a scan? Then the recognizer will be needed, and can get ready in the meantime.
    const some = await Promise.all(spread([...Array(all).keys()], 5).map(lookAt));
    const scanned = some.filter((s) => s.covered > 0.8 || s.guessed > 0.5).length > some.length / 2;
    if (scanned) { scan = new Scan(opened); scan.ready.catch(() => {}); }

    for (let k = 0; k < all; k++) {
      const page = await pdf.getPage(k + 1), { height, scraps } = await scrapsOf(page), used = new Set(scraps.map((s) => s.fontName));
      if ([...used].some((f) => !fonts.has(f))) {
        await page.getOperatorList();
        for (const f of used) fonts.set(f, BOLD.test(fontName(page, f)));
      }
      pages.push({ height, lines: toLines(scraps.map((s) => ({ ...s, bold: fonts.get(s.fontName) }))) });
      page.cleanup();
      onProgress((k + 1) / all);
    }
    const result = { title: tidy(info.Title ?? ''), by: tidy(info.Author ?? ''), outline: await outlineOf(pdf), password: opened.password, pages };

    const long = (k) => textOf(pages[k].lines).length > 20, written = [...pages.keys()].filter(long);
    const unread = await pictured([...pages.keys()].filter((k) => !long(k)), lookAt);
    const nonsense = !scanned && isNonsense(spread(written, 6).map((k) => textOf(pages[k].lines)).join('\n'));
    const leave = (k) => {
      const { height, lines, own } = pages[k];
      pages[k] = { height, waiting: true, extra: !scanned && !nonsense, own, words: lines.length ? lines.reduce((n, l) => n + l.text.match(/\S+/g).length, 0) : undefined };
    };
    unread.forEach(leave);
    if (!scanned && !nonsense) {
      if (unread.length && written.length) result.scan = scan = new Scan(opened); // a few pages that can be read later
      if (written.length) { if (!scan) close(); return result; }
      if (!unread.length) throw new Error('There are no words in this PDF.');
    }

    onProgress('This PDF is made of pictures of pages. Getting ready to read those…');
    scan ??= new Scan(opened);
    try { await scan.ready; } catch (e) {
      console.warn(e);
      if (!written.length || nonsense) throw new Error('This PDF is made of pictures of pages, not text. The part of this app that reads those (about 5 MB) couldn’t be downloaded. Open the PDF again when you’re online.');
      for (const k of written) pages[k].rough = true; // the text in the file will have to do
      for (const k of unread) pages[k] = { height: pages[k].height, lines: [] };
      quit();
      return result;
    }
    onProgress('This PDF is made of pictures of pages. Reading the first ones…');
    if (written.length) await choose(pages, written, leave, scan);
    for (const p of pages) if (!p.waiting) { p.rough = true; delete p.own; }
    const first = [...pages.keys()].filter((k) => pages[k].waiting).slice(0, FIRST);
    await scan.run(() => first.shift(), (k, read) => { pages[k] = settle(pages[k], read); });
    if (pages.some((p) => p.waiting)) result.scan = scan; else quit();
    return result;
  } catch (e) {
    quit();
    throw e;
  }
}

/** Chooses between the text that a scan holds and the recognizer, which tries a few pages. Pages that are to be read again are left. */
async function choose(pages, written, leave, scan) {
  const bad = [];
  for (const k of written) {
    const own = await scan.judge(textOf(pages[k].lines));
    pages[k].own = { ...own, lines: pages[k].lines };
    if (own.bad > own.all * BAD) bad.push(k);
  }
  if (!bad.length) return;
  const full = bad.filter((k) => pages[k].own.all > 60), tries = [...new Set([...full.slice(0, 2), ...spread(full, 2)])], found = new Map(), queue = [...tries];
  await scan.run(() => queue.shift(), (k, read) => { if (read) found.set(k, read); });
  const sum = (of) => [...found.keys()].reduce((n, k) => n + worth(of(k)), 0);
  if (tries.length && sum((k) => found.get(k)) <= sum((k) => pages[k].own) * 1.02) return;
  (bad.length > written.length * MANY ? written : bad).forEach(leave);
  for (const [k, read] of found) pages[k] = settle(pages[k], read);
}

/** Of the pages without text, finds those that hold something: a picture, or letters that were turned into shapes. The others are blank. */
async function pictured(empty, lookAt) {
  const some = empty.length > 30 ? spread(empty, 8) : empty, found = []; // with that many, they'll be all alike
  for (const k of some) {
    const { covered, drawn } = await lookAt(k);
    if (covered > 0.4 || drawn > 300) found.push(k);
  }
  return some !== empty && found.length > some.length / 2 ? empty : found;
}

/** The PDF's own list of chapters, if it has one: [{ title, page, x, y, depth }]. */
async function outlineOf(pdf) {
  const list = [];
  const visit = async (items, depth) => {
    for (const item of items ?? []) {
      try {
        const to = typeof item.dest === 'string' ? await pdf.getDestination(item.dest) : item.dest;
        const page = Number.isInteger(to[0]) ? to[0] : await pdf.getPageIndex(to[0]);
        const view = (await pdf.getPage(page + 1)).getViewport({ scale: 1 });
        const at = to[1]?.name === 'XYZ' ? [to[2] ?? 0, to[3]] : /^FitB?H$/.test(to[1]?.name) ? [0, to[2]] : [0, null];
        const [x, y] = at[1] === null ? [0, null] : view.convertToViewportPoint(...at);
        list.push({ title: tidy(item.title).replace(/\n/g, ' '), page, x, y: y === null ? null : view.height - y, depth });
      } catch { /* a chapter that points nowhere is left out */ }
      if (depth < 3) await visit(item.items, depth + 1);
    }
  };
  await visit(await pdf.getOutline().catch(() => null), 0);
  return list.filter((e) => e.title);
}
