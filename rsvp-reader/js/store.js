// Everything the reader remembers: settings, documents, and your place in each.
// It is all kept in this browser on this device, and sent nowhere.
//
// The service worker uses this file too, so it must not touch the page.

const DEFAULTS = {
  speed: 250,       // words a minute
  wordSize: 44,     // pixels
  textSize: 19,
  faster: 'right',  // the way to slide to go faster
  lift: 'word',     // what a lifted thumb leaves on screen: 'word' or 'text'
  buzz: 'on',
  theme: 'auto',
  hints: {},        // see hint() in reader.js
  seeded: false,    // whether the practice text has been added
};

const KEY = 'rsvp-reader';

function saved() {
  try { return JSON.parse(localStorage.getItem(KEY)) ?? {}; } catch { return {}; }
}

export const settings = { ...DEFAULTS, ...saved() };

export function keep(changes) {
  Object.assign(settings, changes);
  try { localStorage.setItem(KEY, JSON.stringify(settings)); } catch { /* storage is off: they last until the app closes */ }
}

let opening;
const database = () => opening ??= new Promise((done, fail) => {
  const request = indexedDB.open(KEY, 1);
  request.onupgradeneeded = () => {
    const db = request.result;
    db.createObjectStore('docs', { keyPath: 'id' });  // title, place and so on: small, all read for the list
    db.createObjectStore('texts', { keyPath: 'id' }); // the text itself: can be a whole book, read one at a time
    db.createObjectStore('inbox', { autoIncrement: true }); // things shared from other apps, waiting to be opened
  };
  request.onsuccess = () => done(request.result);
  request.onerror = () => fail(request.error);
});

async function run(mode, names, work) {
  const change = (await database()).transaction(names, mode);
  const request = work(...names.map((name) => change.objectStore(name)));
  return new Promise((done, fail) => {
    change.oncomplete = () => done(request?.result);
    change.onerror = change.onabort = () => fail(change.error);
  });
}

/** Every document without its text, the last one read first. */
export const listDocs = async () => (await run('readonly', ['docs'], (docs) => docs.getAll())).sort((a, b) => b.opened - a.opened);
export const getText = (id) => run('readonly', ['texts'], (texts) => texts.get(id));
export const saveDoc = (doc) => run('readwrite', ['docs'], (docs) => docs.put(doc));
export const addDoc = (doc, text) => run('readwrite', ['docs', 'texts'], (docs, texts) => { docs.put(doc); texts.put({ ...text, id: doc.id }); });
export const removeDoc = (id) => run('readwrite', ['docs', 'texts'], (docs, texts) => { docs.delete(id); texts.delete(id); });

export const putInInbox = (item) => run('readwrite', ['inbox'], (inbox) => inbox.add(item));
export const emptyInbox = () => run('readwrite', ['inbox'], (inbox) => { const all = inbox.getAll(); inbox.clear(); return all; });
