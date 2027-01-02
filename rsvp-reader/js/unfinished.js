// A scan whose pages are still being read.
//
// Reading a page off its picture takes a few seconds, so a book takes many minutes. You don't have to wait for that: as
// soon as the first pages are there, you can begin. The others are read while the book is open, the ones just ahead of
// you first. Each is kept as soon as it has been read, along with the file, so closing the app loses nothing.

import { openPdf, settle } from './pdffile.js';
import { Scan } from './scan.js';
import { addScan, getScan, savePage } from './store.js';

const AHEAD = 3;     // pages just ahead of you, which go into the text as soon as they've been read
const EVERY = 30000; // ms after which the others do

export class Unfinished {
  #writer = new Worker(new URL('text-worker.js', import.meta.url), { type: 'module' });
  #asked = [];       // who is waiting for the text
  #taken = new Set(); // pages that are being read right now
  #stopped = false;

  /** Takes what readPdf returned (see pdffile.js), or what was kept. Without a `scan`, the file is opened again when it's needed. */
  constructor({ id, file, password, outline, pages, scan }) {
    Object.assign(this, { id, file, password, outline, pages, scan });
    this.#writer.onmessage = ({ data }) => this.#asked.shift().done(data);
    this.#writer.onerror = (e) => { for (const { fail } of this.#asked.splice(0)) fail(new Error(e.message || 'The text could not be put together')); };
    this.#writer.postMessage({ pages, outline });
  }

  static async load(id) {
    const kept = await getScan(id);
    return kept && new Unfinished(kept);
  }

  save(id) {
    const { file, password, outline, pages } = this;
    this.id = id;
    return addScan(id, { file, password, outline, pages });
  }

  /** The text as it is now: { blocks, toc, built }, the last being what buildWords makes of it (see words.js). */
  text() {
    return new Promise((done, fail) => {
      this.#asked.push({ done, fail });
      this.#writer.postMessage({});
    });
  }

  /** The page to read next: the first one from where you are, or else the first of all. */
  #next(here) {
    const left = this.pages.flatMap((p, k) => (p.waiting && !this.#taken.has(k) ? [k] : [])), page = left.find((k) => k >= here) ?? left[0];
    this.#taken.add(page);
    return page;
  }

  /** Reads the pages that are left. `where()` says which page you are on. `onText(text, done)` is given newer versions of the text, up to the last one. */
  async run(where, onText) {
    const isDone = () => !this.pages.some((p) => p.waiting);
    const give = async () => {
      const done = isDone(), text = await this.text();
      if (!this.#stopped) await onText(text, done);
    };
    if (isDone()) return give(); // the last page was read just before the app was closed
    let given = performance.now();
    this.scan ??= new Scan(await openPdf(this.file, { password: this.password }));
    if (this.#stopped) return this.scan.stop();
    await this.scan.run(() => this.#next(where()), async (k, read) => {
      const page = this.pages[k] = settle(this.pages[k], read), now = performance.now(), ahead = k - where();
      this.#taken.delete(k);
      this.#writer.postMessage({ page: k, read: page });
      savePage(this.id, k, page).catch(console.warn);
      if (!isDone() && !(ahead >= 0 && ahead <= AHEAD) && now - given < EVERY) return;
      given = now;
      await give();
    });
  }

  stop() {
    this.#stopped = true;
    this.scan?.stop();
    this.#writer.terminate();
  }
}
