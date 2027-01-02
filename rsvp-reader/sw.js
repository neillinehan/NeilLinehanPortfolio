// Runs in the background, apart from the page. It does two jobs: it keeps a copy
// of the app so that it opens without a connection, and it receives what other
// apps share.

import { putInInbox } from './js/store.js';

// Everything the app is made of. tests/files.test.js checks that nothing is missing.
export const FILES = [
  './', 'style.css', 'manifest.webmanifest', 'fonts/latin.woff2', 'fonts/latin-ext.woff2',
  'icons/icon-192.png', 'icons/icon-512.png', 'icons/icon-maskable-512.png',
  'js/app.js', 'js/ask.js', 'js/book.js', 'js/chapters.js', 'js/columns.js', 'js/html.js', 'js/open.js', 'js/pace.js', 'js/page.js', 'js/pdffile.js', 'js/pdftext.js',
  'js/practice.js', 'js/reader.js', 'js/scan.js', 'js/scan-worker.js', 'js/store.js', 'js/text.js', 'js/text-worker.js', 'js/unfinished.js', 'js/upright.js', 'js/web.js',
  'js/words.js', 'js/zip.js',
  'vendor/marked-18.4.4.js', 'vendor/pdfjs-6.5.438.js', 'vendor/pdfjs-6.5.438.worker.js', 'vendor/readability-0.6.0.js',
];

// What it takes to read the pages of a scan. That's large, and not everyone needs it, so it's kept from the first time it's used.
export const LATER = [
  'vendor/pdfjs-6.5.438.renderer.js', 'vendor/pdfjs-6.5.438/jbig2.wasm', 'vendor/pdfjs-6.5.438/openjpeg.wasm', 'vendor/pdfjs-6.5.438/qcms_bg.wasm',
  'vendor/tesseract-7.0.0-relaxedsimd.js', 'vendor/tesseract-7.0.0-relaxedsimd.wasm', 'vendor/tesseract-7.0.0-simd.js', 'vendor/tesseract-7.0.0-simd.wasm',
  'vendor/tesseract-eng-4.1.0.traineddata.gz',
];
const TOOLS = 'rsvp-tools'; // where it's kept

// Copies are named by the time they were made. Each launch uses the newest copy,
// then looks for changes and, if there are any, makes a whole new copy for the
// next launch. So the files in use always belong together, and an update never
// needs a version number.
const NAME = 'rsvp-reader-';
let copy; // the copy in use

const copies = async () => (await caches.keys()).filter((key) => key.startsWith(NAME)).sort();

/** For a launch: the newest copy. The ones before it are no longer needed. */
async function newest() {
  const all = await copies();
  for (const key of all.slice(0, -1)) await caches.delete(key);
  const tools = await caches.open(TOOLS);
  for (const { url } of await tools.keys()) if (!LATER.some((file) => url.endsWith(file))) await tools.delete(url); // from an older version
  return all.length ? caches.open(all.at(-1)) : undefined;
}

/** A part of what reads scans: the one that was kept, or else from the site, and then it's kept. */
async function tool(request) {
  const tools = await caches.open(TOOLS), kept = await tools.match(request);
  if (kept) return kept;
  const response = await fetch(request);
  if (response.ok) await tools.put(request, response.clone()).catch(console.warn); // (there may be no room for it)
  return response;
}

/** For a page that is already open: the copy it was launched from, which is the oldest one left. */
async function inUse() {
  const [first] = await copies();
  return first && caches.open(first);
}

const LASTING = /^(?:vendor|fonts|icons)\//; // big, and never changed: a new version gets a new name

async function update() {
  const last = (await copies()).at(-1), old = last && await caches.open(last);
  let changed = !old;
  // All of it has to arrive before any of it is kept.
  const files = await Promise.all(FILES.map(async (file) => {
    const before = await old?.match(file);
    if (before && LASTING.test(file)) return [file, before];
    const now = await fetch(file, { cache: 'no-cache' });
    if (!now.ok) throw new Error(`${file} could not be downloaded`);
    const body = await now.arrayBuffer();
    // The dates and tags that GitHub Pages sends change every time the site is published, so they say nothing. Compare the files.
    if (!before || !same(new Uint8Array(body), new Uint8Array(await before.arrayBuffer()))) changed = true;
    // Without no-cache, the browser would reuse files it has seen lately, and could mix two versions.
    return [file, new Response(body, { headers: { 'content-type': now.headers.get('content-type'), 'cache-control': 'no-cache' } })];
  }));
  if (!changed) return;
  const next = await caches.open(`${NAME}${Date.now()}`);
  await Promise.all(files.map(([file, response]) => next.put(file, response)));
}

const same = (a, b) => a.length === b.length && a.every((byte, i) => byte === b[i]);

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
  } else if (request.method === 'GET' && LATER.includes(path)) event.respondWith(tool(request));
  else if (request.method === 'GET' && request.mode !== 'navigate') {
    event.respondWith((async () => { copy ??= await inUse(); return (await copy?.match(request)) ?? fetch(request); })());
  }
});

/** Android sends a share as a form. It waits in the inbox until the app opens and takes it out. */
async function receive(request) {
  const form = await request.formData();
  const text = (name) => { const value = form.get(name); return typeof value === 'string' ? value : ''; };
  await putInInbox({ title: text('title'), text: text('text'), url: text('url'), files: form.getAll('files').filter((f) => typeof f !== 'string') });
  return Response.redirect('./?shared', 303);
}
