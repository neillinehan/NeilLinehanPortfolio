// Runs in the background, apart from the page. It does two jobs: it keeps a copy
// of the app so that it opens without a connection, and it receives what other
// apps share.

import { putInInbox } from './js/store.js';

// Everything the app is made of. tests/files.test.js checks that nothing is missing.
export const FILES = [
  './', 'style.css', 'manifest.webmanifest', 'fonts/latin.woff2', 'fonts/latin-ext.woff2',
  'icons/icon-192.png', 'icons/icon-512.png', 'icons/icon-maskable-512.png',
  'js/app.js', 'js/book.js', 'js/html.js', 'js/open.js', 'js/pace.js', 'js/pdftext.js', 'js/practice.js',
  'js/reader.js', 'js/store.js', 'js/text.js', 'js/web.js', 'js/words.js', 'js/zip.js',
  'vendor/marked.js', 'vendor/pdf.js', 'vendor/pdf.worker.js', 'vendor/readability.js',
];

// Copies are named by the time they were made. Each launch uses the newest
// complete copy, then looks for changes and, if there are any, makes a whole new
// copy for the next launch. So the files in use always belong together, and an
// update never needs a version number.
const NAME = 'rsvp-reader-';
let copy; // the copy in use

const copies = async () => (await caches.keys()).filter((key) => key.startsWith(NAME)).sort();

async function newest() {
  const all = await copies();
  for (const key of all.slice(0, -1)) await caches.delete(key);
  return all.length ? caches.open(all.at(-1)) : undefined;
}

async function update() {
  const fresh = await Promise.all(FILES.map((file) => fetch(file, { cache: 'no-cache' })));
  if (!fresh.every((response) => response.ok)) throw new Error('the app could not be downloaded completely');
  const last = (await copies()).at(-1);
  if (last) {
    const cache = await caches.open(last);
    const tags = await Promise.all(FILES.map(async (file) => (await cache.match(file))?.headers.get('etag')));
    if (fresh.every((response, i) => tags[i] && response.headers.get('etag') === tags[i])) return; // nothing changed
  }
  const parts = await Promise.all(fresh.map((response) => response.blob())); // all of it has arrived before any of it is kept
  const cache = await caches.open(`${NAME}${Date.now()}`);
  await Promise.all(FILES.map((file, i) => cache.put(file, new Response(parts[i], { headers: fresh[i].headers }))));
}

self.addEventListener('install', (event) => { self.skipWaiting(); event.waitUntil(update()); });
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));

self.addEventListener('fetch', (event) => {
  const { request } = event, url = new URL(request.url);
  const home = new URL('./', location.href).pathname;
  if (url.origin !== location.origin || !url.pathname.startsWith(home)) return;
  const path = url.pathname.slice(home.length);

  if (request.method === 'POST' && path === 'share') event.respondWith(receive(request));
  else if (request.mode === 'navigate' && (path === '' || path === 'index.html')) {
    event.respondWith((async () => { copy = await newest(); return (await copy?.match('./')) ?? fetch(request); })());
    event.waitUntil(update().catch(() => {})); // offline, most likely
  } else if (request.method === 'GET' && request.mode !== 'navigate') {
    event.respondWith((async () => { copy ??= await newest(); return (await copy?.match(request)) ?? fetch(request); })());
  }
});

/** Android sends a share as a form. It waits in the inbox until the app opens and takes it out. */
async function receive(request) {
  const form = await request.formData();
  const text = (name) => { const value = form.get(name); return typeof value === 'string' ? value : ''; };
  await putInInbox({ title: text('title'), text: text('text'), url: text('url'), files: form.getAll('files').filter((f) => typeof f !== 'string') });
  return Response.redirect('./?shared', 303);
}
