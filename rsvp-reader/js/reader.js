// The reading screen: one word at a time (the RSVP view), the full text, and the
// touches that drive both.
//
// The same rules hold in both views. Play reads on from the word you are on, and
// so does holding your thumb down, for as long as you hold it. A tap on any
// other word makes that the word you are on. While the words play on their own,
// a tap pauses them and a slide to the side changes the speed.

import { buildWords, wordText, wordAt, wordAfter, lengthOf, progress, sectionsOf, sectionsAt, placeOf, findPlace, jump, shownText, splitAtFocus } from './words.js';
import { Clock, SpeedSlide, SLOWEST, FASTEST } from './pace.js';
import { settings, keep } from './store.js';

const $ = (id) => document.getElementById(id);
const root = $('reader'), page = $('page'), stage = $('stage'), scrub = $('scrub'), chip = $('chip'), readout = $('readout');
const RIGHT_TO_LEFT = /[\p{Script=Arabic}\p{Script=Hebrew}\p{Script=Syriac}\p{Script=Thaana}]/u;
const ACROSS = 0.36, DOWN = 0.37; // where the red letter sits; --x and --y in style.css
const EDGE = 14;                  // px kept free on either side of a long word

let doc;             // the words, from buildWords
let sections;        // its chapters and so on, from sectionsOf
let at = 0;          // the word you are on
let view = 'text';   // or 'word'
let playing = false;
let free = false;    // whether the words play on their own, without a thumb on the screen
let app;             // what to call when you move or change view: { moved(place), go(view) }

const clamp = (n, low, high) => Math.min(high, Math.max(low, n));

// ---- Opening ----------------------------------------------------------------

export function start(callbacks) { app = callbacks; }

/** Puts a document on the screen, at its saved place. `built` is what buildWords makes of its blocks, if that's done already. Returns what your list shows about it. */
export function open({ title, by, blocks, toc, built = buildWords(blocks), place }) {
  stop();
  doc = built;
  sections = sectionsOf(doc, toc);
  at = findPlace(doc, place);
  around = undefined;
  undo = null;
  newer = undefined;
  unreadable = false;
  $('title').textContent = title;
  $('chapters').hidden = !toc.length;
  startPage(title, by);
  resize();
  return { words: Math.round(lengthOf(doc)), word: shownText(wordText(doc, at)) };
}

export function show(next) {
  if (next === 'text') stop(); // Android's back gesture leads here too, while the words play
  view = root.dataset.view = next;
  $('switch').textContent = view === 'word' ? 'Full text' : 'RSVP';
  if (view === 'text') { mark(); reveal(); } else draw();
  panel();
  refreshChip();
}

export function close() {
  stop();
  clearTimeout(trying);
  page.replaceChildren();
  doc = undefined;
  CSS.highlights?.clear();
}

/** Measures the screen again: after opening, turning the phone, or changing a size. */
export function resize() {
  document.documentElement.style.setProperty('--word', `${settings.wordSize}px`);
  document.documentElement.style.setProperty('--text', `${settings.textSize}px`);
  pen.font = `500 ${settings.wordSize}px Reader, system-ui, sans-serif`;
  root.dataset.around = settings.around;
  if (!doc) return;
  width = stage.clientWidth;
  draw();
  if (view === 'text') { mark(); reveal(); }
  panel();
}
new ResizeObserver(() => resize()).observe(stage);
document.fonts?.ready.then(() => resize()); // widths change when the real font arrives

// ---- The RSVP view ----------------------------------------------------------

const pen = document.createElement('canvas').getContext('2d'); // only used to measure
let width = 0;

/** Shows a word with its red letter on the spot. Also used for the card in your list. */
export function drawWord(stage, word, width) {
  const box = stage.querySelector('.word');
  const whole = RIGHT_TO_LEFT.test(word); // these scripts join their letters, so no letter is picked out
  const parts = whole ? ['', word, ''] : splitAtFocus(word);
  parts.forEach((s, k) => { box.children[k].textContent = s; });
  stage.classList.toggle('whole', whole);
  // A word too long for the screen is made smaller. The red letter still doesn't move.
  const [before, letter, after] = parts.map((s) => pen.measureText(s).width);
  const fit = whole ? (width - 2 * EDGE) / letter
    : Math.min((width * ACROSS - EDGE) / (before + letter / 2), (width * (1 - ACROSS) - EDGE) / (after + letter / 2));
  box.style.fontSize = fit < 1 ? `${Math.floor(settings.wordSize * fit)}px` : '';
}

function draw() {
  drawWord(stage, shownText(wordText(doc, at)), width);
  if (view === 'word' && (!playing || settings.around === 'on')) drawAround();
}

// ---- The text around the word -----------------------------------------------
//
// The same paragraphs stand above the word and below it, broken into the same
// lines. Above, the line you are on comes last and shows only what you have
// read. Below, it comes first and shows only what is still to come. So a word
// leaves its place below as it's played and then takes its place above. No line
// ever breaks differently, and the text only moves when a line is finished.

const LINE = 27;       // px from one line to the next; see .around in style.css
const PLENTY = 250;    // characters that fill the space above the word, or below it
const above = stage.querySelector('.before .lines'), below = stage.querySelector('.after .lines');
const unread = document.createRange(), read = document.createRange(); // what is hidden above, and below
let around;            // the paragraphs that stand there: { block, from, top }

function fillAround(block) {
  const size = ({ t, text }) => Math.max(40, t === 'x' ? 0 : text.length);
  let from = block, to = block + 1;
  for (let n = 0; from > 0 && n < PLENTY; n += size(doc.blocks[from])) from--;
  for (let n = 0; to < doc.blocks.length && n < PLENTY; n += size(doc.blocks[to - 1])) to++;
  for (const part of [above, below]) {
    part.replaceChildren(...doc.blocks.slice(from, to).map(({ t, label, text }, k) => {
      const el = make('p', t === 'x' ? label : from + k > block ? text.slice(0, 3 * PLENTY) : text);
      el.index = from + k;
      el.dir = 'auto';
      return el;
    }));
  }
  around = { block, from };
}

function drawAround() {
  const block = doc.block[at], filled = around?.block !== block;
  if (filled) fillAround(block);
  const paragraph = above.children[block - around.from], text = paragraph.firstChild, twin = below.children[block - around.from].firstChild;
  const whole = doc.blocks[block].t === 'x'; // a table, which is shown by its label
  const start = whole ? 0 : doc.start[at], end = whole ? text.length : doc.end[at];
  unread.setStart(text, start); unread.setEnd(text, end);
  const word = unread.getClientRects()[0];
  if (!word) return; // the screen isn't showing
  const line = Math.floor(((word.top + word.bottom) / 2 - paragraph.getBoundingClientRect().top) / LINE);
  const top = paragraph.offsetTop + line * LINE;
  // To the next line it glides. Anything else is a jump.
  const glides = playing && !filled && top - around.top === LINE;
  for (const [part, y] of [[above, -top - LINE], [below, -top]]) {
    part.style.transition = glides ? '' : 'none';
    part.style.translate = `0 ${y}px`;
  }
  around.top = top;
  unread.setEnd(text, text.length);
  read.setStart(twin, 0); read.setEnd(twin, end);
  CSS.highlights?.set('gone', new Highlight(unread, read));
}

/** The word around the big one that a finger touched, or -1. Close is good enough: a finger is wider than a line. */
function wordAround(x, y) {
  for (const dy of [0, -12, 12]) {
    const { el, word, node } = under(x, y + dy);
    const shown = el?.parentElement === above ? word < at : el?.parentElement === below && word > at;
    if (!shown) continue;
    const spot = document.createRange();
    spot.selectNodeContents(node);
    if (doc.blocks[el.index].t !== 'x') { spot.setStart(node, doc.start[word]); spot.setEnd(node, Math.min(node.length, doc.end[word])); }
    if ([...spot.getClientRects()].some((r) => x > r.left - 20 && x < r.right + 20 && y > r.top - 20 && y < r.bottom + 20)) return word;
  }
  return -1;
}

// ---- The full text ----------------------------------------------------------
//
// Only the part of the text around you is on the page. More is added as you
// scroll toward either end of it. With a whole novel there at once, every
// change of view would take a second or more on a phone.

const STRETCH = 14000; // how much text to add at a time, in characters
const AHEAD = 2500;    // px from an end of the page at which to add more
const TAGS = { p: 'p', li: 'p', n: 'p', q: 'blockquote', x: 'pre' };

let intro, fin;        // what stands above the first block and below the last
let elements = [];     // elements[k] shows doc.blocks[k], if it's on the page
let from = 0, to = 0;  // the blocks on the page: from this one up to, but not including, that one

const make = (tag, text, name = '') => Object.assign(document.createElement(tag), { textContent: text, className: name });

function startPage(title, by) {
  intro = make('header', '', 'intro');
  if (doc.blocks[0].text !== title) intro.append(make('h1', title));
  if (by) intro.append(make('p', by));
  intro.append(make('p', '', 'facts'), make('p', '', 'facts'));
  fillIntro();
  fin = make('p', 'The end', 'fin facts');
  elements = [];
}

function fillIntro() {
  const [long, unread] = intro.querySelectorAll('.facts'), pages = doc.blocks.filter((b) => b.waiting).length;
  long.textContent = `${pages ? 'About ' : ''}${Math.round(lengthOf(doc)).toLocaleString()} words · ${duration(lengthOf(doc) / settings.speed)} at ${settings.speed} words/min`;
  unread.textContent = pages ? `The pages of this PDF are pictures. ${pages === 1 ? 'One of them still has' : `${pages} of them still have`} to be read. That goes on while this is open, and you can start already.` : '';
}

function extend(direction) {
  const added = [];
  for (let size = 0; size < STRETCH && (direction < 0 ? from > 0 : to < doc.blocks.length);) {
    const k = direction < 0 ? --from : to++, { t, l = 2, text } = doc.blocks[k];
    const el = make(t === 'h' ? `h${Math.min(6, l + 1)}` : TAGS[t], text, t === 'li' || t === 'n' ? t : '');
    el.index = k;
    el.dir = 'auto'; // Arabic and Hebrew start on the right
    elements[k] = el;
    added.push(el);
    size += text.length + 60;
  }
  if (direction > 0) return page.append(...added, ...(to === doc.blocks.length ? [fin] : []));
  const top = page.scrollTop, height = page.scrollHeight;
  page.prepend(...(from === 0 ? [intro] : []), ...added.reverse());
  if (top < 1) page.scrollTop = page.scrollHeight - height; // the browser keeps the text in place by itself, except at the very top
}

/** Makes sure that the word you are on is on the page, with text on either side. */
function surround() {
  const b = doc.block[at], some = 12;
  if (!elements[b]) {
    page.replaceChildren();
    elements = [];
    from = to = b;
  }
  if (from > 0 && b - some < from || !intro.isConnected && from === 0) extend(-1);
  if (to < doc.blocks.length && b + some >= to || !fin.isConnected && to === doc.blocks.length) extend(1);
}

/** A newer version of the document has taken the place of `old`. Shows the same part of it, without anything moving. */
function renew(old) {
  fillIntro();
  if (!elements.length) return;
  // Mostly that part is the same, and only its numbers have changed.
  const same = (k, by) => doc.blocks[k + by]?.text === old.blocks[k].text && doc.blocks[k + by].t === old.blocks[k].t;
  const shift = doc.blocks.findIndex(({ page, text }) => page === old.blocks[from].page && text === old.blocks[from].text) - from;
  let k = from;
  while (k < to && from + shift >= 0 && same(k, shift)) k++;
  if (k === to && (to < old.blocks.length || to + shift === doc.blocks.length) && (from > 0 || shift === 0)) {
    elements = [];
    for (const el of page.children) if (el.index !== undefined) elements[el.index += shift] = el;
    from += shift;
    to += shift;
    return;
  }
  if (view === 'word') { page.replaceChildren(); elements = []; return; } // mark() fills it again
  const { top, height } = page.getBoundingClientRect(), line = top + height * DOWN;
  const seen = [...page.children].find((el) => el.index !== undefined && el.getBoundingClientRect().bottom > line);
  const b = seen ? doc.block[findPlace(doc, placeOf(old, Math.min(old.first[seen.index], old.n - 1)))] : doc.block[at], before = seen && seen.getBoundingClientRect().top;
  page.replaceChildren();
  elements = [];
  from = to = b;
  extend(-1);
  extend(1);
  while (!elements[doc.block[at]]) extend(doc.block[at] < from ? -1 : 1);
  if (seen) page.scrollTop += elements[b].getBoundingClientRect().top - before;
  ownScroll = true;
}

const range = document.createRange(); // the characters of the word you are on

function mark() {
  surround();
  const text = elements[doc.block[at]].firstChild;
  range.setStart(text, doc.start[at]);
  range.setEnd(text, doc.end[at]);
  CSS.highlights?.set('here', new Highlight(range));
}

/** Where the marked word is, compared with the visible part of the page: < 0 above it, > 1 below it. */
function height() {
  const word = range.getClientRects()[0] ?? range.getBoundingClientRect();
  const frame = page.getBoundingClientRect();
  return (word.top + word.height / 2 - frame.top) / frame.height;
}

/** Scrolls the marked word to the height where the RSVP view shows it, so your eyes can stay put. */
function reveal() {
  page.scrollTop += (height() - DOWN) * page.clientHeight;
  ownScroll = true;
}

/** The text at a point on the screen: the element that shows a block, and the nearest word in it. */
function under(x, y) {
  let node, offset;
  if (document.caretPositionFromPoint) ({ offsetNode: node, offset } = document.caretPositionFromPoint(x, y) ?? {});
  else ({ startContainer: node, startOffset: offset } = document.caretRangeFromPoint(x, y) ?? {});
  const el = (node?.nodeType === Node.TEXT_NODE ? node.parentElement : node)?.closest('#page > *, .lines > *');
  if (el?.index === undefined) return {};
  return { el, node: el.firstChild, word: wordAt(doc, el.index, node.nodeType === Node.TEXT_NODE ? offset : 0) };
}

let scrolledAt = 0, ownScroll = false;
page.addEventListener('scroll', () => {
  if (ownScroll) ownScroll = false; else scrolledAt = performance.now();
  if (!doc) return;
  if (from > 0 && page.scrollTop < AHEAD) extend(-1);
  if (to < doc.blocks.length && page.scrollHeight - page.clientHeight - page.scrollTop < AHEAD) extend(1);
  refreshChip();
}, { passive: true });

// ---- Moving around ----------------------------------------------------------

let undo = null, undoTimer; // where you were before a long move

function moveTo(i, { offerUndo = false } = {}) {
  const from = at;
  at = clamp(i, 0, doc.n - 1);
  draw();
  mark();
  panel();
  if (offerUndo && Math.abs(at - from) > 60) {
    undo ??= from;
    clearTimeout(undoTimer);
    undoTimer = setTimeout(forget, 9000);
  }
  refreshChip();
  save();
}

function forget() { undo = null; if (doc) refreshChip(); }

/** One step back (-1) or ahead (1), to the start of a sentence or clause. Words that play on their own go on from there. */
function step(direction) {
  if (!free) stop();
  moveTo(jump(doc, at, direction));
  if (free) clock.start(settings.speed, doc.weight[at], -FIND);
  else if (view === 'text' && (height() < 0.08 || height() > 0.85)) reveal();
}

function save() {
  app.moved({ place: placeOf(doc, at), done: progress(doc, at), left: lengthOf(doc, at), words: Math.round(lengthOf(doc)), word: shownText(wordText(doc, at)) });
}

export function duration(minutes) {
  const m = Math.round(minutes);
  if (m < 1) return 'under a minute';
  return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${m % 60} min`;
}

/** How far you are, from word `from` up to word `to`, and how long the rest takes. */
const howFar = (from = 0, to = doc.n) => `${Math.floor(progress(doc, at, from, to) * 100)}% · ${duration(lengthOf(doc, at, to) / settings.speed)} left`;

function panel() {
  const done = progress(doc, at), where = at === doc.n - 1 ? 'The end' : howFar(), section = sectionsAt(sections, at).at(-1);
  const [name, far] = $('section').children;
  scrub.style.setProperty('--done', `${done * 100}%`);
  $('section').hidden = !sections.length;
  name.textContent = section?.title ?? '';
  far.textContent = section ? howFar(section.from, section.to) : '';
  $('where').textContent = sections.length && at < doc.n - 1 ? `In all: ${where}` : where;
  $('speed').textContent = `${settings.speed} words/min`;
  scrub.setAttribute('aria-valuenow', Math.floor(done * 100));
  scrub.setAttribute('aria-valuetext', section ? `${section.title}, ${far.textContent}. In all, ${where}` : where);
}

// ---- The note at the bottom: a way back, or a hint --------------------------

const HINTS = {
  text: [['place', 'Tap any word to start from it'], ['play', 'Tap Play to read. Tap anywhere to pause']],
  word: [['play', 'Tap Play to read. Tap anywhere to pause'], ['slide', 'While it plays, slide right to go faster, left to slow down'],
    ['place', 'Tap any word to go to it'], ['zoom', 'Swipe up to see the full text'], ['hold', 'You can also hold your thumb down to read, and lift it to pause']],
};

// A hint goes away once you've done what it says twice, or once it has been there for ten pauses.
const nextHint = () => HINTS[view].find(([name]) => (settings.hints[name] ?? 0) < 10);
function learned(name, points = 5) {
  const count = settings.hints[name] ?? 0;
  if (count < 10) keep({ hints: { ...settings.hints, [name]: count + points } });
}
function hint() {
  const [name, text] = nextHint() ?? [];
  return name === 'slide' && settings.faster === 'left' ? 'While it plays, slide left to go faster, right to slow down' : text;
}

let shown = '';
function refreshChip() {
  if (playing) return; // it's hidden, and may be under the thumb: leave it alone until the thumb lifts
  const where = view === 'text' && undo === null ? height() : 0.5, lost = unreadable && isUnread() && 'This page is a picture, and it can’t be read right now. Try again when you’re online';
  const label = undo !== null ? 'Go back to where you were' : where < 0 ? '↑ Your place' : where > 1 ? '↓ Your place' : '';
  const text = label || lost || hint() || '';
  if (text === shown) return;
  shown = text;
  chip.hidden = !text;
  chip.replaceChildren(Object.assign(document.createElement(label ? 'button' : 'p'), { textContent: text }));
}
chip.addEventListener('click', (e) => {
  if (!e.target.closest('button')) return;
  if (undo !== null) { const back = undo; forget(); moveTo(back); }
  if (view === 'text') reveal();
  refreshChip();
});

// ---- Playing ----------------------------------------------------------------

const FIND = 400; // ms longer that the first word stays, when your eyes have to travel to it
const clock = new Clock();
let nextFrame;    // the screen refresh that is being waited for

/** `rested` is how long you have already been looking at the first word, in ms. Below zero gives you longer to find it. */
function play(rested, { alone = false } = {}) {
  playing = true;
  setFree(alone);
  if (view !== 'word') { view = root.dataset.view = 'word'; draw(); }
  undo = null;
  root.classList.add('playing');
  stayOn();
  clock.start(settings.speed, doc.weight[at], rested);
  let last = performance.now();
  nextFrame = requestAnimationFrame(function frame(now) {
    if (isUnread()) {
      if (unreadable) return stop();
      note('Reading this page…');
    } else if (clock.tick(Math.max(0, now - last), settings.speed, doc.weight[at])) {
      if (at === doc.n - 1) return stop();
      at++;
      if (newer && doc.stops.includes(at)) takeNewer(); // a sentence begins
      draw();
    }
    last = now;
    nextFrame = requestAnimationFrame(frame);
  });
}

function setFree(on) {
  free = on;
  root.classList.toggle('free', on);
  $('play').querySelector('.name').textContent = on ? 'Pause' : 'Play';
}

function stop() {
  if (!playing) return;
  playing = false;
  setFree(false);
  cancelAnimationFrame(nextFrame);
  letOff();
  root.classList.remove('playing');
  readout.classList.remove('on');
  if (nextHint()) learned(nextHint()[0], 1);
  draw();
  mark();
  panel();
  refreshChip();
  save();
}

/** The Play button. */
function playOrPause() {
  if (free) { stop(); app.go(settings.lift); return; }
  stop();
  if (at === doc.n - 1) moveTo(0); // after the end, it starts over
  app.go('word');
  play(-FIND, { alone: true });
  learned('play');
}

// While words play, the phone must not switch its screen off. But nobody may be looking any more: the phone was
// put down, or its owner fell asleep. So after half an hour without a touch it may, and that pauses the words.
const UNATTENDED = 30 * 60000;
let lock, unattended;
function stayOn() {
  lock ??= navigator.wakeLock?.request('screen').catch(() => null);
  clearTimeout(unattended);
  unattended = setTimeout(letOff, UNATTENDED);
}
function letOff() {
  clearTimeout(unattended);
  lock?.then((l) => l?.release());
  lock = undefined;
}

/** Says something at the bottom of the screen while words play. */
let noteTimer;
function note(text, ms = 900) {
  readout.textContent = text;
  readout.classList.add('on');
  clearTimeout(noteTimer);
  noteTimer = setTimeout(() => readout.classList.remove('on'), ms);
}

function setSpeed(wpm) {
  if (wpm === settings.speed) return;
  // A short buzz every 25 words a minute tells you how far you've gone without looking away from the word.
  if (settings.buzz === 'on' && Math.round(wpm / 25) !== Math.round(settings.speed / 25)) navigator.vibrate?.(10);
  settings.speed = wpm;
  note(`${wpm} words/min`);
}

// ---- A text that grows ------------------------------------------------------
//
// The pages of a scan are read off their pictures while you read (see unfinished.js). Now and then that gives a newer
// version of the whole text, in which more pages are filled in. It takes the place of the old one when nothing on the
// screen moves, or, while words play, where a sentence begins. You stay on the same word.

let newer;              // such a version, until the moment is there
let unreadable = false; // whether the other pages can't be read now
let trying;

/** Whether the word you are on stands for a page that hasn't been read yet. */
const isUnread = () => Boolean(doc.blocks[doc.block[at]].waiting);

export function refresh(text) {
  newer = text;
  if (!playing || isUnread()) takeNewer();
}
export function cannotRead() { unreadable = true; refreshChip(); }

function takeNewer() {
  clearTimeout(trying);
  if (!newer) return;
  if (drag || !playing && (touch || document.querySelector('dialog[open]') || view === 'text' && performance.now() - scrolledAt < 1000)) {
    trying = setTimeout(takeNewer, 300);
    return;
  }
  const old = doc, back = undo !== null && placeOf(old, undo), here = placeOf(old, at), waited = isUnread();
  doc = newer.built;
  sections = sectionsOf(doc, newer.toc);
  $('chapters').hidden = !sections.length;
  newer = undefined;
  at = findPlace(doc, here);
  if (back) undo = findPlace(doc, back);
  around = undefined;
  renew(old);
  draw();
  if (playing) { if (waited && !isUnread()) { readout.classList.remove('on'); clock.start(settings.speed, doc.weight[at], -FIND); } return; }
  mark();
  panel();
  refreshChip();
  save();
}

/** The page that you are looking at, counted from 0. Only a PDF has pages. */
export function pageInView() {
  const { left, top, width, height } = page.getBoundingClientRect();
  const seen = view === 'text' ? document.elementFromPoint(left + width / 2, top + height * DOWN)?.closest('#page > *')?.index : undefined;
  return doc?.blocks[seen ?? doc.block[at]].page ?? 0;
}

// ---- Touch ------------------------------------------------------------------

const HOLD = { word: 180, text: 300 }; // ms before a touch counts as a hold; longer on text, where it could be a tap on a word or the start of a scroll
const SLOW_TAP = 100;   // ms after that in which lifting still makes it a tap, even though the words had begun
const WOBBLE = 14;      // px a finger may move and still be a tap or a hold; from 15 on, Chrome scrolls
const TWICE = 350;      // ms after a pause in which another tap is ignored, so that tapping twice doesn't also move you

const slide = new SpeedSlide();
let touch = null;       // the finger that is down
let late;               // see pointerup
let pausedAt = 0;

const startSlide = (time, kind) => slide.start(time, touch.x, settings.speed, settings.faster === 'left' ? -1 : 1, kind);

root.addEventListener('pointerdown', (e) => {
  if (touch || !e.isPrimary || e.button || e.target.closest('#scrub')) return;
  touch = { id: e.pointerId, target: e.target, since: e.timeStamp, x0: e.clientX, y0: e.clientY, x: e.clientX, y: e.clientY, speed: settings.speed, alone: free };
  if (view === 'word') startSlide(e.timeStamp, 'swipe');
  if (free) return stayOn();
  // Touching the page while it's still gliding is meant to stop it, nothing more.
  touch.moved = page.contains(e.target) && performance.now() - scrolledAt < 120;
  touch.wait = view === 'text' || e.target.closest('.around') ? HOLD.text : HOLD.word;
  if (!touch.moved && !e.target.closest('.top, #play')) touch.timer = setTimeout(hold, touch.wait);
});

function hold() {
  touch.held = view;
  touch.from = at;
  try { root.setPointerCapture(touch.id); } catch { /* the finger has just gone */ }
  startSlide(performance.now(), 'hold');
  play(touch.held === 'word' ? touch.wait : -200);
}

root.addEventListener('pointermove', (e) => {
  if (e.pointerId !== touch?.id) return;
  touch.x = e.clientX;
  touch.y = e.clientY;
  if (touch.held) { if (playing) setSpeed(slide.move(e.timeStamp, e.clientX)); return; }
  const across = Math.abs(touch.x - touch.x0), up = Math.abs(touch.y - touch.y0);
  if (!touch.moved && Math.hypot(across, up) > WOBBLE) {
    touch.moved = true;
    touch.sideways = view === 'word' && across >= up;
    clearTimeout(touch.timer);
  }
  if (!touch.sideways || touch.alone && !playing) return; // (the last word may have gone by under the thumb)
  setSpeed(slide.move(e.timeStamp, e.clientX));
  if (!playing) panel();
});

root.addEventListener('pointerup', (e) => {
  if (e.pointerId !== touch?.id) return;
  const { held, moved, sideways, alone, target, timer, wait, since, speed, x, y, x0, y0, from } = touch;
  clearTimeout(timer);
  const across = Math.abs(x - x0), up = Math.abs(y - y0);
  if (sideways) setSpeed(slide.end(e.timeStamp));
  if (held) settings.speed = slide.end(e.timeStamp);
  if (settings.speed !== speed) { keep({}); learned('slide'); }
  if (held) {
    stop();
    const slowTap = held === 'word' && e.timeStamp - since < wait + SLOW_TAP && at === from && across < WOBBLE;
    if (!slowTap) { touch = null; learned('hold'); app.go(settings.lift); return; }
  }
  touch = null;
  if (alone && !playing) return; // the last word went by under the thumb
  if (sideways) { if (!playing) panel(); return; } // if the words were playing, they go on
  const zoom = view === 'word' && up > 50 && up > across * 1.5;
  const button = !moved && target.closest('button');
  if (alone && !button) {
    pausedAt = e.timeStamp;
    stop();
    if (!zoom) { app.go(settings.lift); return; }
  }
  if (moved) {
    if (zoom) { learned('zoom'); app.go('text'); }
    return;
  }
  // The buttons at the top wait for the browser's own click. While the page glides, the browser takes
  // a tap to mean "stop gliding" and sends no click; then this presses the button instead.
  if (button?.closest('.top')) { late = setTimeout(() => button.click(), 80); return; }
  if (button) { button.click(); return; }
  if (e.timeStamp - pausedAt < TWICE) return;
  const word = view === 'word' ? wordAround(x, y) : under(x, y).word ?? -1;
  if (word >= 0) { learned('place'); moveTo(word, { offerUndo: true }); }
});

function cancel() {
  if (!touch) return;
  clearTimeout(touch.timer);
  keep({}); // the speed, if it was being changed
  const { held } = touch;
  touch = null;
  if (held) { stop(); app.go('word'); }
}
root.addEventListener('pointercancel', (e) => { if (e.pointerId === touch?.id) cancel(); });
document.addEventListener('visibilitychange', () => { if (document.hidden) { cancel(); stop(); } });

// Once a hold has begun, the page must not scroll under it. In the RSVP view there is nothing to scroll at all,
// but unless the browser is told so, it still acts as if a quick swipe had set something gliding, and ignores the next tap.
root.addEventListener('touchmove', (e) => { if ((touch?.held || view === 'word') && e.cancelable) e.preventDefault(); }, { passive: false });
// A long press normally opens a menu.
root.addEventListener('contextmenu', (e) => e.preventDefault());
// Taps are dealt with above, as the finger lifts. The browser's own click would come on top of that, even after
// a hold, so it's ignored. (Just after a quick slide it wouldn't come at all.) Clicks made with a keyboard or a
// screen reader have no pointer type, and go through.
root.addEventListener('click', (e) => {
  const pausing = e.timeStamp - pausedAt < TWICE; // the buttons at the top are back in view, but this tap wasn't meant for them
  if (e.target.closest('.top, #scrub') && !pausing) clearTimeout(late);
  else if (e.isTrusted && e.pointerType) { e.stopPropagation(); e.preventDefault(); }
}, true);

$('play').addEventListener('click', playOrPause);
$('back').addEventListener('click', () => step(-1));
$('ahead').addEventListener('click', () => step(1));
$('switch').addEventListener('click', () => { stop(); app.go(view === 'word' ? 'text' : 'word'); });

// The bar only moves when it's dragged, and by as much as it's dragged. A thumb that lands on it by accident loses nothing.
let drag = null;
scrub.addEventListener('pointerdown', (e) => {
  if (!e.isPrimary || e.button) return;
  scrub.setPointerCapture(e.pointerId);
  drag = { x: e.clientX, from: at, moved: false };
});
scrub.addEventListener('pointermove', (e) => {
  if (!drag) return;
  if (!drag.moved && Math.abs(e.clientX - drag.x) < 4) return;
  drag.moved = true;
  at = wordAfter(doc, doc.before[drag.from] + (e.clientX - drag.x) / scrub.clientWidth * lengthOf(doc));
  if (view === 'text') { mark(); reveal(); } else draw();
  panel();
});
for (const type of ['pointerup', 'pointercancel']) scrub.addEventListener(type, () => {
  if (drag?.moved) { const to = at; at = drag.from; moveTo(to, { offerUndo: true }); }
  drag = null;
});
scrub.addEventListener('keydown', (e) => {
  const by = { ArrowLeft: -1, ArrowDown: -1, ArrowRight: 1, ArrowUp: 1, PageDown: -10, PageUp: 10 }[e.key];
  if (!by) return;
  e.preventDefault();
  e.stopPropagation();
  const to = wordAfter(doc, doc.before[at] + by / 100 * lengthOf(doc)); // as many percent
  moveTo(to === at ? at + Math.sign(by) : to, { offerUndo: true });
  if (view === 'text') reveal();
});

// ---- Contents ---------------------------------------------------------------

const list = $('contents').querySelector('ol');

/** Lists the sections, with how long each one takes, or how far you are in it. */
function fillContents() {
  const inside = sectionsAt(sections, at), here = inside.at(-1), unread = doc.blocks.some((b) => b.waiting);
  const minutes = ({ from, to }) => duration(lengthOf(doc, from, to) / settings.speed);
  $('contents').querySelector('.facts').textContent = `${unread ? 'About ' : ''}${minutes({ from: 0, to: doc.n })} in all, at ${settings.speed} words/min.${unread ? ' The pages that still have to be read are estimated.' : ''}`;
  list.replaceChildren(...sections.map((section) => {
    const item = make('li', ''), button = make('button', '');
    button.append(make('span', section.title), make('span', inside.includes(section) ? howFar(section.from, section.to) : minutes(section), 'facts'));
    button.section = section;
    button.style.setProperty('--depth', Math.min(section.depth, 4));
    if (section === here) button.ariaCurrent = 'true';
    item.append(button);
    return item;
  }));
  requestAnimationFrame(() => list.querySelector('[aria-current]')?.scrollIntoView({ block: 'center' }));
}
$('chapters').addEventListener('click', fillContents);
list.addEventListener('click', (e) => {
  const button = e.target.closest('button');
  if (!button) return;
  $('contents').close();
  moveTo(button.section.from, { offerUndo: true });
  if (view === 'text') reveal();
});

// ---- Keyboard ---------------------------------------------------------------

// The space bar plays and pauses. Held down, it reads for as long as it's held, like a thumb.

const TAPPED = 250; // ms a key may be down and still have been tapped
let space = 0;      // when it went down
const typing = () => root.hidden || !doc || document.querySelector('dialog[open]');
addEventListener('keydown', (e) => {
  if (typing() || e.ctrlKey || e.metaKey || e.altKey) return;
  const nudge = (by) => { setSpeed(clamp(settings.speed + by, SLOWEST, FASTEST)); keep({}); panel(); };
  const action = {
    ' ': () => {
      if (e.repeat || playing && !free) return;
      if (free) return playOrPause();
      if (at === doc.n - 1) moveTo(0);
      space = e.timeStamp;
      const from = view;
      play(0);
      if (from === 'text') app.go('word');
    },
    ArrowLeft: () => step(-1),
    ArrowRight: () => step(1),
    ArrowUp: view === 'word' && (() => nudge(25)),
    ArrowDown: view === 'word' && (() => nudge(-25)),
    t: () => { stop(); app.go(view === 'word' ? 'text' : 'word'); },
  }[e.key];
  if (action) { e.preventDefault(); action(); }
});
addEventListener('keyup', (e) => {
  if (e.key !== ' ' || !playing || free || touch) return;
  e.preventDefault();
  if (e.timeStamp - space < TAPPED) return setFree(true);
  stop();
  app.go(settings.lift);
});
