// Turns blocks of text into the words that are shown one at a time, and works
// out how long each one stays up and where "back" and "ahead" should land.
//
// Nothing here touches the screen, so all of it can be tested with Node.

const LETTER = /[\p{L}\p{N}]/u;
const NO_SPACES = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}\p{Script=Lao}\p{Script=Khmer}\p{Script=Myanmar}]/u;
const SOURCES = /^\S*\[\d{1,3}(?:[,–-]\s?\d{1,3})+\]\S*$/;
const ADDRESS = /^\P{L}*(?:https?:\/\/|www\.)\S|^\S+@\S+\.\p{L}/iu;

// A dash or an ellipsis with no space after it joins two words: "wait—what".
// A dash between digits is a range ("1914–1918") and stays whole.
const JOINT = /(?:—+|--+|…|\.{3,}|(?<!\d)–|–(?!\d))(?=[\p{L}\p{N}"“‘'([])/gu;

// Nine words in ten look like this, and need none of the closer looks below. Asking this first makes opening a novel several times faster.
const PLAIN = /^["“‘'(]?[a-z][a-z’']*[,;:!?.]?["”’)]?$/i;

const LONG = 16; // letters; a hyphenated word longer than this is shown in parts

// A run of non-space characters. A list of sources, "[22, 21]", counts as one.
const CHUNK = /[^\s[]*\[\d{1,3}(?:,\s?\d{1,3}|[–-]\d{1,3})+\]\S*|\S+/g;

/** Where to cut a run of non-space characters. Returns the end of each piece. */
function cuts(chunk) {
  if (NO_SPACES.test(chunk)) return cutUnspaced(chunk);
  if (chunk.length < 4 || ADDRESS.test(chunk) || SOURCES.test(chunk)) return [chunk.length];
  const ends = [];
  for (const m of chunk.matchAll(JOINT)) if (m.index > 0) ends.push(m.index + m[0].length);
  ends.push(chunk.length);
  let from = 0;
  return ends.flatMap((to) => {
    const parts = cutLong(chunk.slice(from, to), from);
    from = to;
    return parts;
  });
}

/** Cuts a long compound ("government-sponsored") at the joint nearest its middle. */
function cutLong(piece, offset) {
  if (piece.length > LONG) {
    let best = -1;
    for (const m of piece.matchAll(/[-/_](?=[\p{L}\p{N}])/gu)) {
      const at = m.index + 1;
      if (at >= 4 && piece.length - at >= 3 &&
          (best < 0 || Math.abs(at - piece.length / 2) < Math.abs(best - piece.length / 2))) best = at;
    }
    if (best > 0) return [...cutLong(piece.slice(0, best), offset), ...cutLong(piece.slice(best), offset + best)];
  }
  return [offset + piece.length];
}

/** Chinese, Japanese and Thai are written without spaces; the browser knows their words. */
let segmenter;
function cutUnspaced(chunk) {
  segmenter ??= new Intl.Segmenter(undefined, { granularity: 'word' });
  const ends = [];
  for (const { segment, index } of segmenter.segment(chunk)) ends.push(index + segment.length);
  return ends;
}

// ---- Pauses -----------------------------------------------------------------

const NONE = 0, COMMA = 1, CLAUSE = 2, SENTENCE = 3, PARAGRAPH = 4;

// Extra time after a word, in units of one average word.
const PAUSE = [0, 0.35, 0.55, 0.9, 1.4];

// A period after these does not end a sentence.
const NEVER_ENDS = new Set(('mr mrs ms mx dr prof st mt gen col sgt capt lt cmdr rev hon gov sen rep pres ' +
  'vs e.g i.e cf viz fig figs eq no nos vol vols pp p ch sec ed eds trans approx ca c').split(' '));
// After these it depends on whether the next word starts with a capital.
const MAY_END = new Set(('etc al inc ltd co corp jr sr dept est ave blvd jan feb mar apr jun jul aug sep sept oct nov dec ' +
  'a.m p.m ph.d m.d b.a m.a u.s u.k u.n').split(' '));

function pauseAfter(word, next, opensBlock) {
  if (/[a-z]$/i.test(word)) return NONE;
  const core = word.replace(/["'”’)\]»›*_]+$/u, '');
  const last = core.at(-1);
  const nextIsLower = next !== undefined && /^\P{L}*\p{Ll}/u.test(next);
  if (last === '.') {
    if (nextIsLower) return NONE;
    if (opensBlock && /^\P{L}*\d{1,3}\.$/u.test(core)) return NONE; // "1." in a list
    const bare = core.slice(0, -1).replace(/^\P{L}+/u, '').toLowerCase();
    if (NEVER_ENDS.has(bare)) return NONE;
    if (MAY_END.has(bare)) return next !== undefined && /^\P{L}*\p{Lu}/u.test(next) && !/^\d/.test(next) ? SENTENCE : NONE;
    if (/^(?:\p{L}\.)*\p{L}$/u.test(bare)) return NONE; // initials: "J. R. R. Tolkien"
    return SENTENCE;
  }
  if (last === '!' || last === '?' || last === '…') return nextIsLower ? CLAUSE : SENTENCE;
  if (last === '。' || last === '！' || last === '？') return SENTENCE;
  if (last === ',' || last === '，' || last === '、') return COMMA;
  if (last === ';' || last === ':' || last === '—' || last === '–' || /\)$|--$/.test(word)) return CLAUSE;
  return NONE;
}

// ---- The word list ----------------------------------------------------------

/**
 * Lists every word of a document.
 *
 * Words are kept as positions in the text rather than as separate strings, so
 * a whole novel stays small in memory.
 *
 * `weight` is how long a word stays up compared with the average word. Longer
 * words and ends of sentences get more. The weights are then scaled so that
 * they average exactly 1, which is what makes the speed on screen true: at 300
 * words a minute, 300 words really do go by in a minute, pauses included.
 *
 * A page that still has to be read off its picture (see unfinished.js) is a
 * single stop, which weighs as much as all the words it is thought to hold.
 */
export function buildWords(blocks) {
  const block = [], start = [], end = [];
  const first = new Uint32Array(blocks.length + 1);

  blocks.forEach(({ t, text }, b) => {
    first[b] = start.length;
    const add = (from, to) => { block.push(b); start.push(from); end.push(to); };
    if (t === 'x') { add(0, text.length); return; } // a table or a chart: one stop, not hundreds
    let waiting = -1; // punctuation that has no word before it to lean on
    for (const m of text.matchAll(CHUNK)) {
      let from = m.index;
      if (PLAIN.test(m[0])) { add(waiting < 0 ? from : waiting, from + m[0].length); waiting = -1; continue; }
      for (const cut of cuts(m[0])) {
        const to = m.index + cut;
        if (LETTER.test(text.slice(from, to))) {
          add(waiting < 0 ? from : waiting, to);
          waiting = -1;
        } else if (waiting < 0) {
          if (start.length > first[b]) end[end.length - 1] = to; // a lone dash joins the word before it
          else waiting = from;
        }
        from = to;
      }
    }
    if (waiting >= 0) add(waiting, text.trimEnd().length); // only symbols, such as "* * *"
  });

  const n = start.length;
  first[blocks.length] = n;
  const doc = {
    blocks, n, first,
    block: Uint32Array.from(block), start: Uint32Array.from(start), end: Uint32Array.from(end),
    weight: new Float32Array(n), before: new Float64Array(n + 1), stops: null,
  };

  const pause = new Uint8Array(n);
  let total = 0, unread = 0;
  for (let i = 0, word = n ? wordText(doc, 0) : ''; i < n; i++) {
    const next = i + 1 < n ? wordText(doc, i + 1) : undefined;
    const closesBlock = i + 1 === n || doc.block[i + 1] !== doc.block[i];
    const opensBlock = i === first[doc.block[i]];
    pause[i] = closesBlock ? PARAGRAPH : pauseAfter(word, next, opensBlock);
    if (blocks[doc.block[i]].waiting) { unread++; word = next; continue; }
    const plain = /^[a-z]+$/i.test(word);
    const letters = plain ? word.length : shownText(word).replace(/^\P{L}+|\P{L}+$/gu, '').length || 1;
    doc.weight[i] = 0.7 + 0.055 * Math.min(letters, 16) + (!plain && /\d/.test(word) ? 0.15 : 0) + PAUSE[pause[i]];
    total += doc.weight[i];
    word = next;
  }
  const scale = total ? (n - unread) / total : 1;
  for (let i = 0; i < n; i++) {
    doc.weight[i] = blocks[doc.block[i]].waiting ?? doc.weight[i] * scale;
    doc.before[i + 1] = doc.before[i] + doc.weight[i];
  }
  doc.stops = findStops(pause);
  return doc;
}

export function wordText(doc, i) {
  const b = doc.blocks[doc.block[i]];
  return b.t === 'x' ? b.label : b.text.slice(doc.start[i], doc.end[i]);
}

/** The word at (or nearest to) a character position in a block. */
export function wordAt(doc, block, offset) {
  let lo = doc.first[block], hi = doc.first[block + 1] - 1;
  if (hi < lo) return Math.min(lo, doc.n - 1);
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (doc.end[mid] < offset) lo = mid + 1; else hi = mid;
  }
  // In the space between two words, take the closer one.
  if (lo > doc.first[block] && offset < doc.start[lo] && offset - doc.end[lo - 1] < doc.start[lo] - offset) lo--;
  return lo;
}

/** How long the text is from word `i` up to word `to`, in average words, counting those on pages that haven't been read yet. Divided by the speed, that's the minutes it takes. */
export const lengthOf = (doc, i = 0, to = doc.n) => doc.before[to] - doc.before[i];

/** How far along word `i` is, by time: 0 at the first word, 1 at the last. */
export const progress = (doc, i, from = 0, to = doc.n) => {
  const all = doc.before[to - 1] - doc.before[from];
  return all > 0 ? (doc.before[i] - doc.before[from]) / all : i >= to - 1 ? 1 : 0;
};

/** The word that is up when that many average words have gone by. */
export function wordAfter(doc, length) {
  let lo = 0, hi = doc.n - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (doc.before[mid] <= length) lo = mid; else hi = mid - 1;
  }
  return lo;
}

// ---- Sections ---------------------------------------------------------------

/** Turns a list of contents, [{ title, block, depth }], into [{ title, depth, from, to }], in words. A section ends where the next one of its own level or above begins. */
export function sectionsOf(doc, toc) {
  const starts = toc.map(({ block }) => doc.first[block]);
  return toc.map(({ title, depth }, k) => {
    const next = toc.findIndex((e, m) => m > k && e.depth <= depth && starts[m] >= starts[k]);
    return { title, depth, from: starts[k], to: next < 0 ? doc.n : starts[next] };
  });
}

/** The sections that word `i` is in, from the widest to the narrowest. */
export const sectionsAt = (sections, i) => sections.filter(({ from, to }) => from <= i && i < to);

// ---- Finding a place again --------------------------------------------------
//
// While the pages of a scan are still being read, the text grows, and its blocks
// get other numbers. So a place is kept with a bit of the text that stands there.

const SNIPPET = 60; // characters

/** Word `i` as something that can be kept: { block, offset }, and for a PDF also { page, text }, or { page, after } on a page that hasn't been read yet. */
export function placeOf(doc, i) {
  const block = doc.block[i], offset = doc.start[i], { page, text, waiting } = doc.blocks[block];
  if (page === undefined) return { block, offset };
  if (!waiting) return { block, offset, page, text: text.slice(offset, offset + SNIPPET) };
  const last = doc.blocks.slice(0, block).findLast((b) => b.t === 'p' || b.t === 'li' || b.waiting);
  const before = last && !last.waiting && last.page >= page - 2 ? last.text.replace(/\S*[-‐]$/, '').trimEnd() : ''; // (without half a word)
  return { block, offset, page, after: before.slice(-SNIPPET) };
}

/** The word at such a place, in this or a newer version of the document. */
export function findPlace(doc, { block, offset, page, text, after }) {
  const { blocks } = doc;
  if (page === undefined || text && blocks[block]?.text.startsWith(text, offset)) {
    return Math.min(doc.n - 1, wordAt(doc, Math.min(Math.max(block, 0), blocks.length - 1), offset));
  }
  const unread = text ? -1 : blocks.findIndex((b) => b.waiting && b.page === page);
  if (unread >= 0) return doc.first[unread];
  // It can only be on that page, or in a paragraph that began on one before it.
  const far = (k) => Math.abs(blocks[k].page - page);
  const near = blocks.flatMap((b, k) => (!b.waiting && b.page <= page + 1 && b.page >= page - 3 ? [k] : [])).sort((a, b) => far(a) - far(b));
  for (const length of [SNIPPET, 30, 15]) { // the end of it may have been joined or cut differently
    const words = text ? text.slice(0, length) : after?.slice(-length);
    const k = words ? near.find((k) => blocks[k].text.includes(words)) : undefined;
    if (k === undefined) continue;
    const at = blocks[k].text.indexOf(words);
    if (text) return wordAt(doc, k, at);
    let i = doc.first[k]; // the first word that begins after that
    while (i < doc.n - 1 && doc.block[i] === k && doc.start[i] < at + words.length) i++;
    return i;
  }
  const next = blocks.findIndex((b) => b.page >= page);
  return next < 0 ? doc.n - 1 : doc.first[next];
}

// ---- Jumping back and ahead -------------------------------------------------

const NEAR = 4;       // a jump always moves at least this many words
const LONG_RUN = 24;  // a longer sentence gets stopping points inside it

/**
 * The places a jump can land: the start of every sentence and, inside long
 * sentences, the start of a clause. Landing there means the first word you see
 * after a jump begins a thought, instead of dropping you mid-phrase.
 */
function findStops(pause) {
  const stops = [];
  let from = 0;
  for (let i = 0; i < pause.length; i++) {
    if (pause[i] < SENTENCE) continue;
    const to = i + 1;
    stops.push(from);
    if (to - from > LONG_RUN) {
      let last = from;
      for (let k = from + 1; k < to; k++) {
        const here = pause[k - 1] === COMMA || pause[k - 1] === CLAUSE;
        const run = k - last;
        if (to - k >= 6 && ((here && run >= 8) || run >= LONG_RUN)) { stops.push(k); last = k; }
      }
    }
    from = to;
  }
  return Uint32Array.from(stops);
}

/** Where one tap back (dir -1) or ahead (dir +1) from word `i` lands. */
export function jump(doc, i, dir) {
  const { stops, n } = doc;
  let lo = 0, hi = stops.length; // first stop at or after the target
  const target = dir < 0 ? i - NEAR + 1 : i + NEAR;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (stops[mid] < target) lo = mid + 1; else hi = mid;
  }
  if (dir < 0) return lo > 0 ? stops[lo - 1] : 0;
  return lo < stops.length ? stops[lo] : Math.max(0, n - 1);
}

// ---- Showing one word -------------------------------------------------------

/** A web address is too long to flash up, so only the site's name is shown. */
export function shownText(word) {
  const m = word.match(/^(\P{L}*)https?:\/\/(?:www\.)?([^/?#\s]+)([/?#]\S*)?$/iu) ??
            word.match(/^(\P{L}*)www\.([^/?#\s]+)([/?#]\S*)?$/iu);
  return m ? m[1] + m[2] + (m[3]?.length > 1 ? '/…' : '') : word;
}

/**
 * Splits a word around the letter the eye should rest on: a little left of the
 * middle, which is where readers' eyes land on a word when they recognize it
 * fastest. Every word is lined up on that letter, so the eye can stay still.
 */
export function splitAtFocus(word) {
  const letters = word.match(/\P{M}\p{M}*/gu) ?? [];
  let from = letters.findIndex((c) => LETTER.test(c));
  if (from < 0) from = 0;
  let to = letters.length;
  while (to > from + 1 && !LETTER.test(letters[to - 1])) to--;
  const len = to - from;
  let at = from + (len < 2 ? 0 : len < 6 ? 1 : len < 10 ? 2 : len < 14 ? 3 : 4);
  while (at < to - 1 && !LETTER.test(letters[at])) at++; // never the hyphen in "neo-colonial" or the apostrophe in "I've"
  return [letters.slice(0, at).join(''), letters[at] ?? '', letters.slice(at + 1).join('')];
}
