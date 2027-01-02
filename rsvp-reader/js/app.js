// Starts the app: your list, opening things, settings, and moving between screens.

import { settings, keep, listDocs, getText, saveDoc, addDoc, removeDoc, nameOf, removeScan, removeScansBut, emptyInbox } from './store.js';
import { openFile, openAddress, openText, sortText } from './open.js';
import { SLOWEST, FASTEST } from './pace.js';
import { PRACTICE } from './practice.js';
import * as reader from './reader.js';

const $ = (id) => document.getElementById(id);
const make = (tag, props = {}, ...children) => {
  const el = Object.assign(document.createElement(tag), props);
  el.append(...children);
  return el;
};

// ---- Screens ----------------------------------------------------------------
//
// The browser's history holds list → full text → RSVP view, in that order, so
// that Android's back gesture steps outwards through them.

let current = null; // the document on the reading screen, without its text
let unfinished;     // what reads the rest of its pages, if it's a scan and there are any left

/** If the browser's storage fails, you can still open things and read them. They just won't be kept. */
const docs = () => listDocs().catch((e) => { console.warn(e); return []; });

/** The text of a document in the list: { blocks, toc }, and for a scan that isn't finished also { built, unfinished } (see unfinished.js). */
async function textOf(doc) {
  if (!doc.unfinished) return getText(doc.id);
  const { Unfinished } = await import('./unfinished.js'), unfinished = await Unfinished.load(doc.id);
  return unfinished && { ...await unfinished.text(), unfinished };
}

async function route() {
  for (const sheet of document.querySelectorAll('dialog[open]')) sheet.close();
  const { id, view } = history.state ?? {};
  if (!id) {
    leave();
    await drawList();
    $('reader').hidden = true;
    $('home').hidden = false;
  } else if (current?.id === id) {
    reader.show(view);
  } else {
    const doc = (await docs()).find((d) => d.id === id), text = doc && await textOf(doc);
    if (text) return enter(doc, text, view);
    history.replaceState(null, '');
    await route();
  }
}
addEventListener('popstate', route);

function leave() {
  reader.close();
  unfinished?.stop();
  unfinished = undefined;
  current = null;
}

function enter(doc, text, view) {
  leave();
  current = doc;
  busy();
  $('home').hidden = true;
  $('reader').hidden = false;
  Object.assign(doc, reader.open({ ...text, ...doc }), { opened: Date.now() });
  saveDoc(doc).catch(console.warn);
  reader.show(view);
  if (text.unfinished) finishReading(doc, unfinished = text.unfinished);
}

/** Reads the other pages of a scan, and shows what's on them as it goes. */
async function finishReading(doc, pages) {
  const isOpen = () => unfinished === pages;
  try {
    await pages.run(reader.pageInView, async (text, done) => {
      if (!isOpen()) return;
      reader.refresh(text);
      if (!done) return;
      const { blocks, toc } = text;
      delete doc.unfinished;
      await addDoc(doc, { blocks, toc });
      await removeScan(doc.id);
      if (isOpen()) unfinished = undefined;
      pages.stop();
    });
  } catch (e) {
    console.warn(e);
    if (isOpen()) reader.cannotRead();
  }
}

/** Goes from the list to a document. */
function go(doc, text, view) {
  history.pushState({ id: doc.id, view: 'text' }, '');
  if (view === 'word') history.pushState({ id: doc.id, view }, '');
  enter(doc, text, view);
}

$('leave').addEventListener('click', () => history.go(history.state.view === 'word' ? -2 : -1));

reader.start({
  moved(change) {
    Object.assign(current, change);
    saveDoc(current).catch(console.warn);
  },
  go(view) {
    if (history.state?.view === view) reader.show(view);
    else if (view === 'text') history.back(); // the RSVP view always sits on top of the full text
    else { history.pushState({ ...history.state, view }, ''); reader.show(view); }
  },
});

// ---- Your list --------------------------------------------------------------

const facts = (doc) => {
  const where = !doc.done ? reader.duration(doc.words / settings.speed)
    : doc.done >= 1 ? 'Finished' : `${Math.floor(doc.done * 100)}% · ${reader.duration(doc.left / settings.speed)} left`;
  return [doc.by || siteName(doc.source), where].filter(Boolean).join(' · ');
};
const siteName = (source) => (/^https?:/.test(source) ? new URL(source).hostname.replace(/^(?:www|m)\./, '') : '');

async function drawList() {
  const [last, ...rest] = await docs();
  $('empty').hidden = Boolean(last);
  $('last').hidden = !last;
  if (last) {
    const card = $('resume'), remove = card.nextElementSibling;
    card.querySelector('strong').textContent = last.title;
    card.querySelector('.facts').textContent = facts(last);
    card.onclick = () => read(last);
    remove.ariaLabel = `Remove ${last.title}`;
    remove.onclick = () => discard(last);
    reader.drawWord(card.querySelector('.stage'), last.word, innerWidth);
    $('last').style.setProperty('--done', `${last.done * 100}%`);
  }
  $('library').replaceChildren(...rest.map((doc) => {
    const row = make('li', {},
      make('button', { className: 'doc', onclick: () => read(doc) }, make('span', { textContent: doc.title }), make('span', { className: 'facts', textContent: facts(doc) })),
      make('button', { className: 'remove', ariaLabel: `Remove ${doc.title}`, textContent: '×', onclick: () => discard(doc) }));
    row.style.setProperty('--done', `${doc.done * 100}%`);
    return row;
  }));
}

let latest = 0; // counts the things you've asked to open; only the last one gets the screen

async function read(doc) {
  const turn = ++latest, text = await textOf(doc);
  if (!text) return say('The text of this is missing. Remove it from your list and open it again.');
  if (turn === latest) go(doc, text, doc.done ? 'word' : 'text'); // something new opens as a page, so you can see what it is and pick a place
  else text.unfinished?.stop();
}

async function discard(doc) {
  const text = await getText(doc.id); // (a scan that isn't finished has none yet; what there is stays until you can't change your mind any more)
  await removeDoc(doc.id);
  await drawList();
  busy(make('span', { textContent: 'Removed' }), make('button', { textContent: 'Undo', onclick: async () => { await (text ? addDoc(doc, text) : saveDoc(doc)); busy(); await drawList(); } }));
  undoTimer = setTimeout(() => { busy(); cleanUp(); }, 6000);
}

/** Scans take a lot of room. This removes those that aren't in the list any more. */
let keeping; // one that's just being added
const cleanUp = async () => { try { await removeScansBut([...(await listDocs()).map((d) => d.id), keeping]); } catch (e) { console.warn(e); } };

// ---- Opening things ---------------------------------------------------------

let undoTimer;
function busy(...content) {
  clearTimeout(undoTimer);
  $('busy').replaceChildren(...content);
  $('busy').hidden = !content.length;
}

function say(text, address = '', details = '') {
  const box = $('message'), [main, small] = box.querySelectorAll('p'), link = box.querySelector('a');
  main.textContent = text;
  small.textContent = details;
  small.hidden = !details;
  link.hidden = !address;
  if (address) link.href = address;
  box.showModal();
}

/** Runs one of the open* functions, adds the result to the list, and shows it. */
async function bring(work, address) {
  const turn = ++latest;
  const waiting = () => turn === latest && !current; // you haven't opened something else in the meantime
  busy('Opening…');
  const slow = address && setTimeout(() => { if (waiting()) busy('Still trying. Some pages take half a minute.'); }, 6000);
  const onProgress = (how) => {
    clearTimeout(slow);
    if (waiting()) busy(typeof how === 'number' ? `Opening… ${Math.round(how * 100)}%` : how);
  };
  let found;
  try {
    found = await work({ onProgress, askPassword, find });
    if (found.opened) return waiting() && await read(found); // it's one that you have opened before
    const doc = await store(found), { blocks, toc, built, unfinished } = found;
    if (waiting()) go(doc, { blocks, toc, built, unfinished }, doc.done ? 'word' : 'text');
    else {
      unfinished?.stop();
      if (!current) await drawList();
    }
    navigator.storage?.persist?.(); // asks the browser not to clear the list when space runs low
  } catch (e) {
    console.warn(e);
    found?.unfinished?.stop();
    if (!waiting()) return;
    busy();
    if (e.name === 'AbortError') return; // you chose not to
    say(address ? `${e.message}\n\nYou can still read it: open the page, copy the text, come back, and tap Paste.` : e.message, address, e.details && `What I tried: ${e.details}`);
  } finally {
    clearTimeout(slow);
  }
}

const find = async (id) => (await docs()).find((d) => d.id === id);

/** Keeps something new. The same text is only kept once, so opening it again takes you back to your place. */
async function store({ begin, id, blocks, toc, built, unfinished, ...about }) {
  id ??= await nameOf(new TextEncoder().encode(blocks.map((b) => b.text).join('\n')));
  const known = await find(id);
  if (known) return known;
  // A quick estimate. The real number is known once it's on the screen (see enter).
  const words = blocks.reduce((n, b) => n + (b.waiting ?? b.text.match(/\S+/g)?.length ?? 0), 0);
  const word = blocks[begin].text.match(/\S+/)[0];
  const doc = { ...about, id, words, word, place: { block: begin, offset: 0 }, done: 0, left: words, opened: Date.now() };
  if (unfinished) {
    doc.unfinished = true;
    keeping = id;
    await unfinished.save(id).then(() => saveDoc(doc)).catch(console.warn);
    keeping = undefined;
  } else await addDoc(doc, { blocks, toc }).catch(console.warn);
  return doc;
}

/** Asks for the password of a PDF. Nothing if you'd rather not. */
function askPassword(wrong) {
  const box = $('locked'), input = box.querySelector('input');
  box.querySelector('p').hidden = !wrong;
  input.value = '';
  box.returnValue = '';
  box.showModal();
  return new Promise((done) => box.addEventListener('close', () => done(box.returnValue === 'go' ? input.value : ''), { once: true }));
}

/** Something pasted or shared: an address to fetch, or the text itself. */
function take(text, title = '') {
  const found = sortText(text, title);
  if (!found.address) return bring(() => openText(found.text, found.title, found.source));
  return bring(async (tools) => {
    try { return await openAddress(found.address, found.title, tools); } catch (e) {
      if (!found.text || e.name === 'AbortError') throw e;
      return openText(found.text, found.title, found.address); // apps often share the words along with the link
    }
  }, found.address);
}

$('pick').addEventListener('click', () => $('file').click());
$('file').addEventListener('change', async ({ target }) => {
  const file = target.files[0];
  if (file) await bring((tools) => openFile(file, tools));
  target.value = '';
});

$('paste').addEventListener('click', async () => {
  let text = '';
  try { text = await navigator.clipboard.readText(); } catch { /* not allowed: ask for it to be pasted by hand */ }
  if (text.trim()) return take(text);
  $('compose').querySelector('textarea').value = '';
  $('compose').showModal();
});
$('compose').addEventListener('close', () => {
  const box = $('compose'), text = box.querySelector('textarea').value;
  if (box.returnValue === 'go' && text.trim()) take(text);
  box.returnValue = '';
});

/** Things shared from other apps. The service worker (sw.js) receives them and leaves them in the inbox. */
async function openShared() {
  const item = (await emptyInbox()).at(-1);
  if (!item) return;
  const file = item.files.find((f) => f.size);
  if (file) return bring((tools) => openFile(file, tools));
  const text = item.text.includes(item.url) ? item.text : `${item.text}\n${item.url}`;
  if (text.trim()) return take(text, item.title);
}

// ---- Settings ---------------------------------------------------------------

const STEPS = {
  speed: { by: 25, low: SLOWEST, high: FASTEST, show: (n) => `${n} words/min` },
  wordSize: { by: 4, low: 28, high: 80, show: String },
  textSize: { by: 1, low: 14, high: 32, show: String },
};

function applySettings() {
  document.documentElement.style.colorScheme = settings.theme === 'auto' ? '' : settings.theme;
  document.querySelector('meta[name=theme-color]').content = getComputedStyle(document.documentElement).backgroundColor;
  for (const stepper of document.querySelectorAll('.stepper')) {
    const name = stepper.dataset.setting, { low, high, show } = STEPS[name];
    const [less, value, more] = stepper.children;
    value.textContent = show(settings[name]);
    less.disabled = settings[name] <= low;
    more.disabled = settings[name] >= high;
  }
  for (const input of $('settings').querySelectorAll('input')) input.checked = settings[input.name] === input.value;
  reader.resize();
}

$('settings').addEventListener('click', (e) => {
  const button = e.target.closest('.stepper button');
  if (!button) return;
  const name = button.parentElement.dataset.setting, { by, low, high } = STEPS[name];
  const next = Math.round((settings[name] + (button.nextElementSibling ? -by : by)) / by) * by;
  keep({ [name]: Math.min(high, Math.max(low, next)) });
  applySettings();
});
$('settings').addEventListener('change', (e) => { keep({ [e.target.name]: e.target.value }); applySettings(); });
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', applySettings);

for (const button of document.querySelectorAll('[data-open]')) button.addEventListener('click', () => {
  if (button.dataset.open === 'settings') applySettings();
  $(button.dataset.open).showModal();
});

// ---- Installing -------------------------------------------------------------

const note = $('install');
const installed = matchMedia('(display-mode: standalone)').matches;
if (!installed && window === top) {
  note.textContent = 'To send pages and files here from other apps, add this to your home screen: open Chrome’s menu (three dots) and choose Add to home screen, then Install.';
  note.hidden = false;
}
addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  note.replaceChildren('Install this to use it offline, and to send pages and files here from other apps with Share.',
    make('button', { textContent: 'Install', onclick: () => e.prompt() }));
});
addEventListener('appinstalled', () => { note.textContent = 'Installed. In another app, tap Share and choose RSVP to read something here.'; });

// ---- Start ------------------------------------------------------------------

navigator.serviceWorker?.register('sw.js', { type: 'module' }).catch(console.warn);

applySettings();
if (!settings.seeded) {
  await store({ ...await openText(PRACTICE), title: 'How to use this' });
  keep({ seeded: true });
}
const shared = new URLSearchParams(location.search).has('shared');
if (shared) history.replaceState(null, '', './');
await route();
await cleanUp();
document.fonts?.ready.then(() => { if (!current) drawList(); }); // the word on the card has to be measured in the real font
if (shared) await openShared();
