// Everything the reader remembers: settings, documents, and your place in each.
// It is all kept in this browser on this device, and sent nowhere.
//
// The service worker uses this file too, so it must not touch the page.

const DEFAULTS = {
  speed: 250,       // words a minute
  wordSize: 44,     // pixels
  textSize: 19,
  faster: 'right',  // the way to slide to go faster
  lift: 'word',     // what you see when you pause: 'word' (the RSVP view) or 'text'
  around: 'off',    // whether the text around the word stays in view while the words play
  buzz: 'on',
  theme: 'auto',
  hints: {},        // see hint() in reader.js
  failed: {},       // when each page-fetching service last failed (see web.js)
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

/** Opens a database the first time it's needed, and makes its stores if it's new. */
function database(name, build) {
  let opening;
  return () => opening ??= new Promise((done, fail) => {
    const request = indexedDB.open(name, 1);
    request.onupgradeneeded = () => build(request.result);
    request.onsuccess = () => done(request.result);
    request.onerror = () => fail(request.error);
  });
}

const main = database(KEY, (db) => {
  db.createObjectStore('docs', { keyPath: 'id' });  // title, place and so on: small, all read for the list
  db.createObjectStore('texts', { keyPath: 'id' }); // the text itself: can be a whole book, read one at a time
  db.createObjectStore('inbox', { autoIncrement: true }); // things shared from other apps, waiting to be opened
});
const scans = database(`${KEY}-scans`, (db) => { // PDFs whose pages are still being read off their pictures (see unfinished.js)
  db.createObjectStore('files', { keyPath: 'id' });
  db.createObjectStore('pages', { keyPath: ['id', 'page'] });
});

/** Does some work in one go. The work returns the request whose result you want, or a list of them. */
async function run(mode, names, work, from = main) {
  const change = (await from()).transaction(names, mode);
  const asked = work(...names.map((name) => change.objectStore(name)));
  return new Promise((done, fail) => {
    change.oncomplete = () => done(Array.isArray(asked) ? asked.map((r) => r.result) : asked?.result);
    change.onerror = change.onabort = () => fail(change.error);
  });
}

/** Every document without its text, the last one read first. */
export const listDocs = async () => (await run('readonly', ['docs'], (docs) => docs.getAll())).sort((a, b) => b.opened - a.opened);
export const getText = (id) => run('readonly', ['texts'], (texts) => texts.get(id));
export const saveDoc = (doc) => run('readwrite', ['docs'], (docs) => docs.put(doc));
export const addDoc = (doc, text) => run('readwrite', ['docs', 'texts'], (docs, texts) => { docs.put(doc); texts.put({ ...text, id: doc.id }); });
export const removeDoc = (id) => run('readwrite', ['docs', 'texts'], (docs, texts) => { docs.delete(id); texts.delete(id); });

/** A name for something made from what's in it, so that the same thing always gets the same name. */
export async function nameOf(bytes) {
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
  return [...hash.slice(0, 12)].map((n) => n.toString(16).padStart(2, '0')).join('');
}

const pagesOf = (id) => IDBKeyRange.bound([id], [id, []]);
export const addScan = (id, { pages, ...about }) => run('readwrite', ['files', 'pages'], (files, all) => {
  files.put({ ...about, id });
  pages.forEach((p, page) => all.put({ ...p, id, page }));
}, scans);
export async function getScan(id) {
  const [about, pages] = await run('readonly', ['files', 'pages'], (files, all) => [files.get(id), all.getAll(pagesOf(id))], scans);
  return about && { ...about, pages };
}
export const savePage = (id, page, what) => run('readwrite', ['pages'], (pages) => pages.put({ ...what, id, page }), scans);
export const removeScan = (id) => run('readwrite', ['files', 'pages'], (files, pages) => { files.delete(id); pages.delete(pagesOf(id)); }, scans);
/** Removes the scans that are not in the list (any more). */
export async function removeScansBut(ids) {
  for (const id of await run('readonly', ['files'], (files) => files.getAllKeys(), scans)) if (!ids.includes(id)) await removeScan(id);
}

export const putInInbox = (item) => run('readwrite', ['inbox'], (inbox) => inbox.add(item));
export const emptyInbox = () => run('readwrite', ['inbox'], (inbox) => { const all = inbox.getAll(); inbox.clear(); return all; });
