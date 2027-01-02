// Reads the words off the picture of a page. This runs in the background, apart
// from the page, because one picture can take several seconds.
//
// The reading itself is done by Tesseract, a text recognizer made by other people
// (see ../vendor). Around it, this file cuts a page into its columns, throws out
// what isn't text, and works out where each line stands and how large it is.

import { cutPage, threshold } from './columns.js';
import { toLine } from './pdftext.js';

const vendor = (name) => new URL(`../vendor/${name}`, import.meta.url).href;

// There are two versions of Tesseract here, and newer browsers can run the faster one.
// They are told apart by whether they accept this program of one instruction.
const FASTER = Uint8Array.of(0, 97, 115, 109, 1, 0, 0, 0, 1, 5, 1, 96, 0, 1, 123, 3, 2, 1, 0, 10, 15, 1, 13, 0, 65, 1, 253, 15, 65, 2, 253, 15, 253, 128, 2, 11);

let program, api;

async function start() {
  const engine = vendor(`tesseract-7.0.0-${WebAssembly.validate(FASTER) ? 'relaxedsimd' : 'simd'}`);
  const [{ default: load }, language] = await Promise.all([import(`${engine}.js`), fetch(vendor('tesseract-eng-4.1.0.traineddata.gz'))]);
  if (!language.ok) throw new Error('The text recognizer could not be downloaded');
  program = await load({ locateFile: () => `${engine}.wasm`, printErr: (text) => console.debug(text) }); // it has a lot to say
  const words = language.body.pipeThrough(new DecompressionStream('gzip'));
  program.FS.writeFile('eng.traineddata', new Uint8Array(await new Response(words).arrayBuffer()));
  api = new program.TessBaseAPI();
  if (api.Init(null, 'eng', 1)) throw new Error('The text recognizer didn’t start');
  api.SetVariable('user_defined_dpi', '300'); // what the pictures are drawn at, or about that
}

/** Brightness, one byte for each dot. */
function toGray(bitmap) {
  const { width, height } = bitmap, canvas = new OffscreenCanvas(width, height), pen = canvas.getContext('2d', { willReadFrequently: true });
  pen.drawImage(bitmap, 0, 0);
  bitmap.close();
  const { data } = pen.getImageData(0, 0, width, height), gray = new Uint8Array(width * height);
  for (let i = 0, k = 0; i < gray.length; i++, k += 4) gray[i] = (data[k] * 77 + data[k + 1] * 150 + data[k + 2] * 29) >> 8;
  return { pixels: gray, width, height };
}

// How far a word reaches above a small "x" and below the line depends on the letters in it. These are in heights of an "x".
const above = (word) => (/[A-Zbdfhklt0-9!?"'“”‘’()[\]{}|/]/.test(word) ? 0.47 : 0);
const below = (word) => (/[gjpqyQ()[\]{}|/]/.test(word) ? 0.45 : /[,;]/.test(word) ? 0.25 : 0);
const middle = (list) => list.sort((a, b) => a - b)[Math.floor(list.length / 2)];
const letters = (s) => s.match(/[\p{L}\p{N}]/gu)?.length ?? 0;

const isWord = (word) => word.length > 2 && Boolean(api.IsValidWord(word));

/** How sure it is that a word is right, from 0 to 100. The recognizer's own number can be low for no good reason; then being a real word counts. */
function surely({ text, trust }) {
  const parts = text.match(/[\p{L}\p{N}]+/gu) ?? [];
  return parts.some((p) => p.length > 2) && parts.every((p) => p.length < 3 || isWord(p)) ? Math.max(trust, 75) : trust;
}

/** Specks and the insides of photographs come out as "words" too, but the recognizer isn't sure of those. */
function isRubbish(words) {
  let sure = 0, all = 0;
  for (const { text, trust } of words) {
    for (const part of text.match(/[\p{L}\p{N}]+/gu) ?? []) { // "innocent”—but" is one "word" here, and a hard one
      all += part.length;
      if (trust > 75 || trust > 50 && part.length > 2 || isWord(part)) sure += part.length;
    }
  }
  return all ? sure < all / 2 : words.every((w) => w.trust < 75);
}

/** The recognizer sometimes gives every word in a line the height of the whole line. This moves the top and bottom of a word to where its ink is. */
function tighten({ pixels, width }, ink, word) {
  const dark = (y) => { let n = 0; for (let x = word.left; x < word.right; x++) if (pixels[y * width + x] <= ink) n++; return n > 1; };
  while (word.bottom - word.top > 2 && !dark(word.top)) word.top++;
  while (word.bottom - word.top > 2 && !dark(word.bottom - 1)) word.bottom--;
}

/** How thick the strokes of these words are, in pixels: the average width of the dark spots in them. Bold letters have thicker ones. */
function thickness({ pixels, width }, ink, words, small) {
  let sum = 0, n = 0;
  for (const w of words) {
    for (let y = w.top; y < w.bottom; y += 2) {
      for (let x = w.left, run = 0; x <= w.right; x++) {
        if (x < w.right && pixels[y * width + x] <= ink) { run++; continue; }
        if (run && run < small * 0.6) { sum += run; n++; } // a longer one is a level stroke
        run = 0;
      }
    }
  }
  return n ? sum / n : 0;
}

/**
 * Lists the lines in one picture: { left, right, y, size, thick, words }, in points (72 to an inch). y is where the
 * letters stand, counted from the top of the page. `thick` is how thick the strokes are for letters of that size.
 */
function linesIn(picture, scale, alone) {
  const { left: x0, top: y0, width, height, pixels } = picture;
  const head = new TextEncoder().encode(`P5\n${width} ${height}\n255\n`), file = new Uint8Array(head.length + pixels.length);
  file.set(head);
  file.set(pixels, head.length);
  program.FS.writeFile('/input', file); // the one place it looks
  if (api.SetImageFile(1, 0) === 1) throw new Error('The picture can’t be read');
  api.SetPageSegMode(alone ? 3 : 4); // 3 looks for columns, 4 takes it to be one
  api.Recognize(null);
  const found = new Map();
  for (const row of api.GetTSVText(0).split('\n')) {
    const [level, , block, paragraph, line, , left, top, w, h, trust, text] = row.split('\t');
    if (level !== '5' || !text?.trim()) continue;
    const key = `${block} ${paragraph} ${line}`;
    if (!found.has(key)) found.set(key, []);
    found.get(key).push({ text: text.trim(), trust: +trust, left: +left, right: +left + +w, top: +top, bottom: +top + +h });
  }
  api.Clear();
  const ink = threshold(pixels);
  for (const words of found.values()) for (const word of words) tighten(picture, ink, word);
  return [...found.values()].flatMap((words) => {
    while (words.length && !letters(words[0].text) && words[0].trust < 60) words.shift();
    while (words.length && !letters(words.at(-1).text) && words.at(-1).trust < 60) {
      const { text, left, right } = words.pop(), last = words.at(-1);
      if (/^[-—]$/.test(text) && last && left - last.right < right - left + 9) Object.assign(last, { text: last.text + text, right }); // a word that goes on in the next line
    }
    if (!words.length || isRubbish(words)) return [];
    const real = words.filter((w) => letters(w.text)), some = real.length ? real : words;
    const small = middle(some.map((w) => (w.bottom - w.top) / (1 + above(w.text) + below(w.text)))); // the height of a small "x"
    const y = (y0 + middle(some.map((w) => w.bottom - small * below(w.text)))) / scale, size = small * 2 / scale;
    // Where a line runs into a picture, there are words, a wide gap, and then rubbish.
    const parts = [[words[0]]];
    for (const w of words.slice(1)) if (w.left - parts.at(-1).at(-1).right > small * 3.6) parts.push([w]); else parts.at(-1).push(w);
    const kept = parts.filter((part) => parts.length === 1 || !isRubbish(part)).flat();
    if (!kept.length) return [];
    const sum = kept.reduce((n, w) => n + surely(w) * w.text.length, 0), trust = Math.round(sum / kept.reduce((n, w) => n + w.text.length, 0));
    return [{
      y, size, trust, thick: thickness(picture, ink, some, small) / small, left: (x0 + kept[0].left) / scale, right: (x0 + kept.at(-1).right) / scale,
      words: kept.map(({ text, left, right }) => ({ text, left: (x0 + left) / scale, right: (x0 + right) / scale })),
    }];
  });
}

/** Of two columns side by side, finds the one that is a box beside the text, if either is: it has smaller type, or it's much narrower, or there's little in it. */
function findBox(left, right) {
  const measure = (lines, of) => middle(lines.map(of)) ?? 0;
  const [a, b] = [left, right].map((lines) => ({
    lines, size: measure(lines, (l) => l.size), wide: measure(lines, (l) => l.right - l.left), letters: lines.reduce((n, l) => n + l.words.reduce((m, w) => m + w.text.length, 0), 0),
  }));
  if (!left.length || !right.length) return [];
  const less = (what, much) => (a[what] < b[what] * much ? a.lines : b[what] < a[what] * much ? b.lines : null);
  return less('letters', 0.15) ?? less('size', 0.88) ?? less('wide', 0.5) ?? [];
}

function read({ bitmap, scale }) {
  const { pixels, width, height } = toGray(bitmap), { pictures, beside } = cutPage({ left: 0, top: 0, width, height, pixels });
  const lines = new Map(pictures.map((p) => [p, linesIn(p, scale, pictures.length === 1)]));
  beside.forEach(([left, right], k) => {
    for (const line of findBox(...[left, right].map((side) => side.flatMap((p) => lines.get(p))))) line.box = k + 1;
  });
  const all = [...lines.values()].flatMap((list, part) => list.map((l) => toLine({ ...l, part }, height / scale)));
  return { height: height / scale, lines: all, ...judge(all.map((l) => l.text).join('\n')) };
}

/** How many of the words in a text are not English words, and how many there are. Numbers don't count as either. */
function judge(text) {
  let bad = 0, all = 0;
  for (const word of text.match(/\p{L}[\p{L}\p{N}]*/gu) ?? []) {
    if (word.length < 3 ? !SHORT.test(word) : !isWord(word)) bad++;
    all++;
  }
  return { bad, all };
}
const SHORT = /^(?:[aistdm]|ah|am|an|as|at|be|by|do|eh|go|ha|he|hi|ho|if|in|is|it|ll|me|mr|ms|my|no|of|oh|ok|on|or|pp|re|so|st|to|tv|uk|up|us|ve|vs|we)$/i; // some are what's left of "isn't" and "we'll"

onmessage = async ({ data }) => {
  try { postMessage(data === 'start' ? await start() : 'text' in data ? judge(data.text) : read(data)); } catch (e) { postMessage({ failed: String(e?.message ?? e) }); }
};
