// The reading screen: one word at a time, the full text, and the touches that
// drive both.
//
// The same rule holds in both views. Hold anywhere to read from the word you
// are on; tap to change which word that is. In the full text, a tap picks the
// word under your thumb. In the one-word view, a tap on the left half goes back
// a little and a tap on the right half goes ahead.

import { buildWords, wordText, wordAt, minutesLeft, jump, shownText, splitAtFocus } from './words.js';
import { Clock, SpeedSlide, SLOWEST, FASTEST } from './pace.js';
import { settings, keep } from './store.js';

const $ = (id) => document.getElementById(id);
const root = $('reader'), page = $('page'), stage = $('stage'), scrub = $('scrub'), chip = $('chip'), readout = $('readout');
const RIGHT_TO_LEFT = /[\p{Script=Arabic}\p{Script=Hebrew}\p{Script=Syriac}\p{Script=Thaana}]/u;
const ACROSS = 0.36, DOWN = 0.37; // where the red letter sits; --x and --y in style.css
const EDGE = 14;                  // px kept free on either side of a long word

let doc;             // the words, from buildWords
let at = 0;          // the word you are on
let view = 'text';   // or 'word'
let playing = false;
let app;             // what to call when you move or change view: { moved(place), go(view) }

const clamp = (n, low, high) => Math.min(high, Math.max(low, n));

// ---- Opening ----------------------------------------------------------------

export function start(callbacks) { app = callbacks; }

/** Puts a document on the screen, at its saved place. Returns what your list shows about it. */
export function open({ title, by, blocks, toc, place }) {
  stop();
  doc = buildWords(blocks);
  at = clamp(wordAt(doc, clamp(place.block, 0, blocks.length - 1), place.offset), 0, doc.n - 1);
  undo = null;
  $('title').textContent = title;
  startPage(title, by);
  fillContents(toc);
  resize();
  return { words: doc.n, word: shownText(wordText(doc, at)) };
}

export function show(next) {
  view = root.dataset.view = next;
  $('switch').textContent = view === 'word' ? 'Full text' : 'One word';
  if (view === 'text') { mark(); reveal(); } else draw();
  around();
  panel();
  refreshChip();
}

export function close() { stop(); page.replaceChildren(); doc = undefined; CSS.highlights?.delete('here'); }

/** Measures the screen again: after opening, turning the phone, or changing a size. */
export function resize() {
  document.documentElement.style.setProperty('--word', `${settings.wordSize}px`);
  document.documentElement.style.setProperty('--text', `${settings.textSize}px`);
  pen.font = `500 ${settings.wordSize}px Reader, system-ui, sans-serif`;
  if (!doc) return;
  width = stage.clientWidth;
  draw();
  if (view === 'text') { mark(); reveal(); }
  panel();
}
new ResizeObserver(() => resize()).observe(stage);
document.fonts?.ready.then(() => resize()); // widths change when the real font arrives

// ---- The one-word view ------------------------------------------------------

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

const draw = () => drawWord(stage, shownText(wordText(doc, at)), width);

/** The lines on either side of the word, shown while you're not reading. */
function around() {
  const b = doc.block[at];
  const { t, text } = doc.blocks[b];
  let before = t === 'x' ? '' : text.slice(0, doc.start[at]);
  let after = t === 'x' ? '' : text.slice(doc.end[at]);
  const near = (k) => (doc.blocks[k].t === 'x' ? doc.blocks[k].label : doc.blocks[k].text);
  for (let k = b - 1; k >= 0 && before.length < 200; k--) before = `${near(k).slice(-300)}\n\n${before}`;
  for (let k = b + 1; k < doc.blocks.length && after.length < 200; k++) after = `${after}\n\n${near(k).slice(0, 300)}`;
  stage.querySelector('.before').textContent = before.slice(-400).trimEnd();
  stage.querySelector('.after').textContent = after.slice(0, 400).trimStart();
}

// ---- The full text ----------------------------------------------------------
//
// Only the part of the text around you is on the page. More is added as you
// scroll towards either end of it. With a whole novel there at once, every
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
  intro.append(make('p', `${doc.n.toLocaleString()} words · ${duration(doc.n / settings.speed)} at ${settings.speed} words/min`, 'facts'));
  fin = make('p', 'The end', 'fin facts');
  elements = [];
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

/** Scrolls the marked word to the height where the one-word view shows it, so your eyes can stay put. */
function reveal() {
  page.scrollTop += (height() - DOWN) * page.clientHeight;
  ownScroll = true;
}

/** The word under a finger, or -1 if it touched nothing. */
function wordUnder(x, y) {
  let node, offset;
  if (document.caretPositionFromPoint) ({ offsetNode: node, offset } = document.caretPositionFromPoint(x, y) ?? {});
  else ({ startContainer: node, startOffset: offset } = document.caretRangeFromPoint(x, y) ?? {});
  const el = (node?.nodeType === Node.TEXT_NODE ? node.parentElement : node)?.closest('#page > *');
  if (el?.index === undefined) return -1;
  return wordAt(doc, el.index, node.nodeType === Node.TEXT_NODE ? offset : 0);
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
  around();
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

/** One step back (-1) or ahead (1), to the start of a sentence or clause. */
function step(direction) {
  stop();
  moveTo(jump(doc, at, direction));
  if (view === 'text' && (height() < 0.08 || height() > 0.85)) reveal();
  learned('jump');
}

function save() {
  const done = at / Math.max(1, doc.n - 1);
  app.moved({ place: { block: doc.block[at], offset: doc.start[at] }, done, left: doc.before[doc.n] - doc.before[at], word: shownText(wordText(doc, at)) });
}

export function duration(minutes) {
  const m = Math.round(minutes);
  if (m < 1) return 'under a minute';
  return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${m % 60} min`;
}

function panel() {
  const done = at / Math.max(1, doc.n - 1);
  scrub.style.setProperty('--done', `${done * 100}%`);
  const where = at === doc.n - 1 ? 'The end' : `${Math.floor(done * 100)}% · ${duration(minutesLeft(doc, at, settings.speed))} left`;
  $('where').textContent = where;
  $('speed').textContent = `${settings.speed} words/min`;
  scrub.setAttribute('aria-valuenow', Math.floor(done * 100));
  scrub.setAttribute('aria-valuetext', where);
}

// ---- The note at the bottom: a way back, or a hint --------------------------

const HINTS = {
  text: [['place', 'Tap any word to start from it'], ['hold', 'Hold your thumb anywhere to read']],
  word: [['hold', 'Hold your thumb anywhere to read. Lift it to stop'], ['slide', 'While you hold, slide right to go faster, left to slow down'],
    ['jump', 'Tap the left side to go back, the right side to go ahead'], ['zoom', 'Swipe up to see the full text']],
};

// A hint goes away once you've done what it says twice, or once it has been there for ten pauses.
const nextHint = () => HINTS[view].find(([name]) => (settings.hints[name] ?? 0) < 10);
function learned(name, points = 5) {
  const count = settings.hints[name] ?? 0;
  if (count < 10) keep({ hints: { ...settings.hints, [name]: count + points } });
}
function hint() {
  const [name, text] = nextHint() ?? [];
  return name === 'slide' && settings.faster === 'left' ? 'While you hold, slide left to go faster, right to slow down' : text;
}

let shown = '';
function refreshChip() {
  if (playing) return; // it's hidden, and may be under the thumb: leave it alone until the thumb lifts
  const where = view === 'text' && undo === null ? height() : 0.5;
  const label = undo !== null ? 'Go back to where you were' : where < 0 ? '↑ Your place' : where > 1 ? '↓ Your place' : '';
  const text = label || hint() || '';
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

const clock = new Clock();
let refresh; // the screen refresh that is being waited for
let lock;    // keeps the screen from switching off

/** `rested` is how long you have already been looking at the first word, in ms. Below zero gives you longer to find it. */
function play(rested) {
  if (view !== 'word') { view = root.dataset.view = 'word'; draw(); }
  playing = true;
  undo = null;
  root.classList.add('playing');
  lock = navigator.wakeLock?.request('screen').catch(() => null);
  clock.start(settings.speed, doc.weight[at], rested);
  let last = performance.now();
  refresh = requestAnimationFrame(function frame(now) {
    if (clock.tick(Math.max(0, now - last), settings.speed, doc.weight[at])) {
      if (at === doc.n - 1) return stop();
      at++;
      draw();
    }
    last = now;
    refresh = requestAnimationFrame(frame);
  });
}

function stop() {
  if (!playing) return;
  playing = false;
  cancelAnimationFrame(refresh);
  lock?.then((l) => l?.release());
  root.classList.remove('playing');
  readout.classList.remove('on');
  if (nextHint()) learned(nextHint()[0], 1);
  around();
  mark();
  panel();
  refreshChip();
  save();
}

let readoutTimer;
function setSpeed(wpm) {
  if (wpm === settings.speed) return;
  // A short buzz every 25 words a minute tells you how far you've gone without looking away from the word.
  if (settings.buzz === 'on' && Math.round(wpm / 25) !== Math.round(settings.speed / 25)) navigator.vibrate?.(10);
  settings.speed = wpm;
  readout.textContent = `${wpm} words/min`;
  readout.classList.add('on');
  clearTimeout(readoutTimer);
  readoutTimer = setTimeout(() => readout.classList.remove('on'), 900);
}

// ---- Touch ------------------------------------------------------------------

const HOLD = { word: 180, text: 300 }; // ms before a touch counts as a hold; longer in the full text, where it could be the start of a scroll
const SLOW_TAP = 280;   // a touch this short is still a tap, even if the first word had begun
const WOBBLE = 14;      // px a finger may move and still be a tap or a hold; from 15 on, Chrome scrolls

const slide = new SpeedSlide();
let touch = null;       // the finger that is down
let late;               // see pointerup

root.addEventListener('pointerdown', (e) => {
  if (touch || !e.isPrimary || e.button || e.target.closest('#scrub')) return;
  touch = { id: e.pointerId, target: e.target, since: e.timeStamp, x0: e.clientX, y0: e.clientY, x: e.clientX, y: e.clientY };
  // Touching the page while it's still gliding is meant to stop it, nothing more.
  touch.moved = page.contains(e.target) && performance.now() - scrolledAt < 120;
  if (!touch.moved && !e.target.closest('.top')) touch.timer = setTimeout(hold, HOLD[view]);
});

function hold() {
  touch.held = view;
  touch.from = at;
  touch.speed = settings.speed;
  try { root.setPointerCapture(touch.id); } catch { /* the finger has just gone */ }
  slide.start(performance.now(), touch.x, settings.speed, settings.faster === 'left' ? -1 : 1);
  play(touch.held === 'word' ? HOLD.word : -200);
}

root.addEventListener('pointermove', (e) => {
  if (e.pointerId !== touch?.id) return;
  touch.x = e.clientX;
  touch.y = e.clientY;
  if (touch.held) { if (playing) setSpeed(slide.move(e.timeStamp, e.clientX)); return; }
  const across = Math.abs(touch.x - touch.x0), up = Math.abs(touch.y - touch.y0);
  if (touch.moved || Math.hypot(across, up) <= WOBBLE) return;
  touch.moved = true;
  // In the one-word view a thumb that slides sideways straight away can only be after a different speed, so the hold still counts.
  if (view === 'text' || up > across) clearTimeout(touch.timer);
});

root.addEventListener('pointerup', (e) => {
  if (e.pointerId !== touch?.id) return;
  const { held, moved, target, timer, x, y, x0, y0, from } = touch;
  clearTimeout(timer);
  const across = Math.abs(x - x0), up = Math.abs(y - y0);
  const slowTap = held === 'word' && e.timeStamp - touch.since < SLOW_TAP && at === from && across < WOBBLE;
  if (held) {
    const speed = slide.end(e.timeStamp);
    if (speed !== touch.speed) learned('slide');
    keep({ speed });
    stop();
    if (!slowTap) { touch = null; learned('hold'); app.go(settings.lift); return; }
  }
  touch = null;
  if (moved) {
    if (view === 'word' && up > 50 && up > across * 1.5) { learned('zoom'); app.go('text'); }
    return;
  }
  const button = target.closest('button');
  // The buttons at the top wait for the browser's own click. While the page glides, the browser takes
  // a tap to mean "stop gliding" and sends no click; then this presses the button instead.
  if (button?.closest('.top')) { late = setTimeout(() => button.click(), 80); return; }
  if (button) { button.click(); return; }
  if (view === 'word') { if (stage.contains(target)) step(x < innerWidth / 2 ? -1 : 1); return; }
  const word = wordUnder(x, y);
  if (word >= 0) { learned('place'); moveTo(word, { offerUndo: true }); }
});

function cancel() {
  if (!touch) return;
  clearTimeout(touch.timer);
  if (touch.held) { keep({ speed: settings.speed }); app.go('word'); }
  touch = null;
  stop();
}
root.addEventListener('pointercancel', (e) => { if (e.pointerId === touch?.id) cancel(); });
document.addEventListener('visibilitychange', () => { if (document.hidden) { cancel(); stop(); } });

// Once a hold has begun, the page must not scroll under it. In the one-word view there is nothing to scroll at all,
// but unless the browser is told so, it still acts as if a quick swipe had set something gliding, and ignores the next tap.
root.addEventListener('touchmove', (e) => { if ((touch?.held || view === 'word') && e.cancelable) e.preventDefault(); }, { passive: false });
// A long press normally opens a menu.
root.addEventListener('contextmenu', (e) => e.preventDefault());
// Taps are dealt with above, as the finger lifts. The browser's own click would come on top of that, even after
// a hold, so it's ignored. (Just after a quick slide it wouldn't come at all.) Clicks made with a keyboard or a
// screen reader have no pointer type, and go through.
root.addEventListener('click', (e) => {
  if (e.target.closest('.top, #scrub')) clearTimeout(late);
  else if (e.isTrusted && e.pointerType) { e.stopPropagation(); e.preventDefault(); }
}, true);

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
  at = clamp(Math.round(drag.from + (e.clientX - drag.x) / scrub.clientWidth * doc.n), 0, doc.n - 1);
  if (view === 'text') { mark(); reveal(); } else { draw(); around(); }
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
  moveTo(at + Math.sign(by) * Math.ceil(Math.abs(by) * doc.n / 100), { offerUndo: true });
  if (view === 'text') reveal();
});

// ---- Contents ---------------------------------------------------------------

const list = $('contents').querySelector('ol');

function fillContents(toc) {
  $('chapters').hidden = !toc.length;
  list.replaceChildren(...toc.map(({ title, block, depth }) => {
    const item = document.createElement('li'), button = document.createElement('button');
    button.textContent = title;
    button.block = block;
    button.style.setProperty('--depth', Math.min(depth, 4));
    item.append(button);
    return item;
  }));
}
$('chapters').addEventListener('click', () => {
  const buttons = [...list.querySelectorAll('button')];
  const here = buttons.findLast((b) => b.block <= doc.block[at]);
  for (const b of buttons) b.ariaCurrent = b === here ? 'true' : null;
  requestAnimationFrame(() => here?.scrollIntoView({ block: 'center' }));
});
list.addEventListener('click', (e) => {
  const button = e.target.closest('button');
  if (!button) return;
  $('contents').close();
  moveTo(doc.first[button.block], { offerUndo: true });
  if (view === 'text') reveal();
});

// ---- Keyboard ---------------------------------------------------------------

const typing = () => root.hidden || !doc || document.querySelector('dialog[open]');
addEventListener('keydown', (e) => {
  if (typing() || e.ctrlKey || e.metaKey || e.altKey) return;
  const nudge = (by) => { setSpeed(clamp(settings.speed + by, SLOWEST, FASTEST)); keep({}); panel(); };
  const action = {
    ' ': () => { if (!e.repeat && !playing) { const from = view; play(0); if (from === 'text') app.go('word'); } },
    ArrowLeft: () => step(-1),
    ArrowRight: () => step(1),
    ArrowUp: view === 'word' && (() => nudge(25)),
    ArrowDown: view === 'word' && (() => nudge(-25)),
    t: () => { stop(); app.go(view === 'word' ? 'text' : 'word'); },
  }[e.key];
  if (action) { e.preventDefault(); action(); }
});
addEventListener('keyup', (e) => { if (e.key === ' ' && playing && !touch) { e.preventDefault(); stop(); app.go(settings.lift); } });
