// Works out what it has been given (a file, an address, some text) and turns it
// into a document: { title, by, source, kind, blocks, toc, begin }. One made from
// a PDF also has an id, and `unfinished` if its pages are still being read.

import { decode, plainToBlocks, titleFrom, contents, tidy } from './text.js';
import { cleanAddress, readAddress, readSame, readPdfAt } from './web.js';
import { ask } from './ask.js';
import { nameOf } from './store.js';

const FIRST_CHAPTER = /^\W*(?:chapter|book|part|prologue|act|canto|letter)\b|^(?:1|i|one)\b[.:]?(?:\s|$)/i;
const ADDRESS = /https?:\/\/[^\s<>"“”]+/gi;

function finish(doc) {
  const blocks = doc.blocks.filter((b) => b.text);
  if (!blocks.some((b) => /[\p{L}\p{N}]/u.test(b.text))) throw new Error('There are no words in this to read.');
  const title = tidy(doc.title || '').replace(/\n/g, ' ') || titleFrom(blocks);
  const toc = contents(blocks, doc.toc);
  // Open a book at its first chapter, not at the title page or the license.
  const begin = doc.begin ?? (doc.kind === 'Book' ? toc.find((e) => FIRST_CHAPTER.test(e.title))?.block : 0) ?? 0;
  return { by: '', ...doc, title, blocks, toc, begin };
}

/**
 * Files are recognized by what is in them; names and types given by other apps are often wrong. `onProgress` is called
 * with how far it is, from 0 to 1, or in a few words, `askPassword(wrong)` if the file is locked. `find(id)` looks for a
 * document that you have opened before. If there is one, that's what you get.
 */
export async function openFile(file, { onProgress, askPassword, find } = {}) {
  const start = new Uint8Array(await file.slice(0, 1024).arrayBuffer());
  const magic = String.fromCharCode(...start.slice(0, 8));
  const name = (file.name || '').replace(/\.(?:pdf|epub|txt|text|md|markdown|html?|xhtml|docx)$/i, '').replace(/[_]+/g, ' ').trim();
  const doc = { source: file.name || '' };

  if (String.fromCharCode(...start).includes('%PDF-')) {
    const { readPdf, EDITION } = await import('./pdffile.js');
    const id = `pdf${EDITION}-${await nameOf(await file.arrayBuffer())}`, known = await find?.(id);
    if (known) return known;
    const { title, by, ...pdf } = await readPdf(file, { onProgress, askPassword });
    let text, unfinished;
    if (pdf.scan) {
      const { Unfinished } = await import('./unfinished.js');
      unfinished = new Unfinished({ ...pdf, file });
      text = await unfinished.text();
    } else {
      const { pagesToText } = await import('./pdftext.js');
      text = pagesToText(pdf);
    }
    const named = /[\p{L}]{2}.*\s|^\p{L}{4,}$/u.test(title) && !/\.(?:docx?|tex|dvi|indd|pdf|qxd)$|^(?:untitled|microsoft word)/i.test(title);
    try { return finish({ ...doc, id, by, ...text, kind: 'PDF', title: named ? title : titleFrom(text.blocks) || name, unfinished }); } catch (e) {
      unfinished?.stop();
      throw e;
    }
  }
  if (magic.startsWith('PK\u0003\u0004')) {
    const [{ openZip }, book] = await Promise.all([import('./zip.js'), import('./book.js')]);
    const zip = await openZip(file);
    if (zip.has('META-INF/container.xml')) { const epub = await book.readEpub(zip, onProgress); return finish({ ...doc, ...epub, kind: 'Book', title: epub.title || name }); }
    if (zip.has('word/document.xml')) { const word = await book.readDocx(zip); return finish({ ...doc, ...word, kind: 'Word', title: word.title || name }); }
    throw new Error('This is a ZIP file, but not a book or a Word document. Unpack it and open what’s inside.');
  }
  if (magic.startsWith('\u00D0\u00CF\u0011\u00E0')) throw new Error('This is an old Word file (.doc). Save it as .docx or PDF and open that.');
  if (magic.startsWith('{\\rtf')) throw new Error('I can’t read .rtf files. Save it as .docx, .txt or PDF and open that.');
  if (magic.startsWith('BOOKMOBI') || String.fromCharCode(...start.slice(60, 68)) === 'BOOKMOBI') throw new Error('I can’t read Kindle files. If you can get the book as an EPUB, that will work.');

  const utf16 = (start[0] === 0xFF && start[1] === 0xFE) || (start[0] === 0xFE && start[1] === 0xFF);
  if (!utf16 && start.includes(0)) throw new Error('This doesn’t look like a text file. I can read PDF, EPUB, Word (.docx), web page and text files.');
  const text = decode(await file.arrayBuffer());
  if (/^\s*(?:<\?xml[^>]*>\s*)?<(?:!doctype html|html|head|body)\b/i.test(text)) {
    const { pageToBlocks } = await import('./page.js');
    const page = await pageToBlocks(text);
    return finish({ ...doc, ...page, kind: 'Web page', title: page.title || name });
  }
  if (/\.(?:md|markdown)$/i.test(file.name) || /markdown/.test(file.type)) {
    const { markdownToBlocks } = await import('./html.js');
    return finish({ ...doc, kind: 'Text', blocks: await markdownToBlocks(text.replace(/^---\n[\s\S]*?\n---\n/, '')), title: '' });
  }
  return finish({ ...doc, kind: 'Text', blocks: plainToBlocks(text), title: name });
}

/** `tools` are what openFile takes, for when it's a file. */
export async function openAddress(address, name = '', tools) {
  const url = cleanAddress(address);
  const webPage = (page) => finish({ ...page, kind: 'Web page', source: url, title: page.title || name });
  const paper = url.match(/^https?:\/\/(?:www\.)?arxiv\.org\/(?:abs|pdf|html)\/([\w./-]+?)(?:\.pdf)?$/)?.[1];
  if (paper) { // the newer ones also exist as a web page, which reads better than a PDF
    try { return webPage(await readSame(`https://arxiv.org/html/${paper}`)); } catch { return openLinkedFile(`https://arxiv.org/pdf/${paper}`, tools, url); }
  }
  if (/\.(?:pdf|epub|docx|txt|md)$/i.test(new URL(url).pathname)) return openLinkedFile(url, tools);
  try { return webPage(await readAddress(url)); } catch (e) {
    if (!e.pdf) throw e;
    return openLinkedFile(url, tools, url, true);
  }
}

/** A file on the web. Most services only read web pages, so this asks the site itself and, for a PDF, the one service that reads those too. */
async function openLinkedFile(url, tools, source = url, isPdf = /(?:\.pdf$|\/pdf\/)/i.test(new URL(url).pathname)) {
  const { hostname, pathname } = new URL(url);
  let response;
  try { response = await ask(url, 60); } catch { /* not allowed */ }
  if (response?.ok) {
    const blob = await response.blob();
    return { ...await openFile(new File([blob], decodeURIComponent(pathname.split('/').pop()), { type: blob.type }), tools), source };
  }
  if (isPdf) try { return finish({ ...await readPdfAt(url), kind: 'PDF', source }); } catch (e) { console.warn(e); }
  throw new Error(`${hostname} doesn’t let other apps fetch this file. Download it first, then open it here.`);
}

/**
 * Text that was pasted, or shared from another app. Apps usually share a post
 * or an article as an address with a few words around it; then the address is
 * what matters. Longer text is the thing itself, even with an address in it.
 */
export function sortText(text, title = '') {
  const s = tidy(text);
  const found = s.match(ADDRESS) ?? [];
  const words = tidy(s.replace(ADDRESS, ' '));
  if (found.length === 1 && words.length < 280) {
    return { address: found[0].replace(/[.,;:!?'")\]]+$/, ''), title: tidy(title) || words.replace(/^["“]|["”]$/g, '').split('\n')[0].slice(0, 120), text: words.length > 60 ? words : '' };
  }
  // Sharing a selection from Chrome adds quotation marks and a link back to the page.
  const quoted = s.match(/^["“]([\s\S]+)["”]\s*\n?\s*(https?:\/\/\S+)$/) ?? s.match(/^([\s\S]+?)\s*\n\s*(https?:\/\/\S+#:~:text=\S+)$/);
  if (quoted) return { text: quoted[1], title, source: cleanAddress(quoted[2]) };
  // An address typed by hand, without the https.
  if (/^[\w-]+(?:\.[\w-]+)*\.[a-z]{2,}(?:\/\S*)?$/i.test(s)) return { address: `https://${s}`, title };
  return { text: s, title };
}

export async function openText(text, title = '', source = '') {
  const blocks = plainToBlocks(text);
  return finish({ title: blocks.length && title && title.length < 200 ? title : '', kind: 'Text', source, blocks });
}
