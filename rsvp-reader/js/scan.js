// Scans: PDFs whose pages are pictures. Each page is drawn, and the words are read
// off the drawing in the background (see scan-worker.js). That takes a few seconds
// a page, so the pages you need first are read first.

const LONGEST = 3600; // px, the longest side of a drawing
const DPI = 300;      // dots per inch, as long as that doesn't make it longer

/** One recognizer. It does one thing at a time. */
class Recognizer {
  #worker = new Worker(new URL('scan-worker.js', import.meta.url), { type: 'module' });
  ready = this.ask('start');

  ask(question, give) {
    return new Promise((done, fail) => {
      this.#worker.onmessage = ({ data }) => (data?.failed ? fail(new Error(data.failed)) : done(data));
      this.#worker.onerror = (e) => fail(new Error(e.message || 'The text recognizer could not be loaded'));
      this.#worker.postMessage(question, give);
    });
  }
  end() { this.#worker.terminate(); }
}

/** Draws a page. Pages of an unusual size are drawn so that the letters come out about as large as on any other. */
async function draw(pdf, number) {
  const page = await pdf.getPage(number), { width, height } = page.getViewport({ scale: 1 });
  const scale = Math.min(DPI / 72, LONGEST / Math.max(width, height)), viewport = page.getViewport({ scale });
  const canvas = new OffscreenCanvas(Math.ceil(viewport.width), Math.ceil(viewport.height));
  await page.render({ canvas, viewport, annotationMode: 0 }).promise;
  page.cleanup();
  return { bitmap: canvas.transferToImageBitmap(), scale };
}

/** Reads the pages of a scan. Pages are counted from 0. */
export class Scan {
  // Two at a time is about as fast as a phone with two quick cores gets, and leaves something for the rest of the app.
  #team = Array.from({ length: (navigator.hardwareConcurrency ?? 2) > 3 ? 2 : 1 }, () => new Recognizer());
  #stopped = false;
  ready = Promise.all(this.#team.map((r) => r.ready));

  /** Takes what openPdf returned (see pdffile.js). */
  constructor({ pdf, close }) { Object.assign(this, { pdf, close }); }

  /**
   * Keeps reading, a page at a time in each recognizer. `next()` says which page to read now, or nothing if there's none
   * left. `onPage(page, { height, lines, all, bad })` is called for each, or `onPage(page)` if it can't be read. It's done
   * when all of them are.
   */
  async run(next, onPage) {
    const failed = []; // pages that nothing has been read since
    await Promise.all(this.#team.map(async (recognizer, k) => {
      await recognizer.ready;
      for (let page = next(); page !== undefined && !this.#stopped; page = next()) {
        let read;
        try {
          const { bitmap, scale } = await draw(this.pdf, page + 1);
          read = await recognizer.ask({ bitmap, scale }, [bitmap]);
        } catch (e) {
          if (this.#stopped) return;
          console.warn(`Page ${page + 1}:`, e);
          failed.push(page);
          if (failed.length > 2) throw e; // it's not the page then
          recognizer.end();
          recognizer = this.#team[k] = new Recognizer();
          await recognizer.ready;
          continue;
        }
        for (const p of failed.splice(0)) await onPage(p);
        if (!this.#stopped) await onPage(page, read);
      }
    }));
    for (const p of failed) await onPage(p);
  }

  /** How many words there are in a text, and how many of those aren't English words: { all, bad }. */
  judge(text) { return this.#team[0].ask({ text }); }

  stop() {
    this.#stopped = true;
    for (const recognizer of this.#team) recognizer.end();
    this.close();
  }
}
