// Works out what it has been given (a file, an address, some text) and turns it
// into a document: { title, by, source, kind, blocks, toc, begin }.

import { decode, plainToBlocks, titleFrom, contents, tidy } from './text.js';
import { cleanAddress, readAddress } from './web.js';

const FIRST_CHAPTER = /^\W*(?:chapter|book|part|prologue|act|canto|letter)\b|^(?:1|i|one)\b[.:]?(?:\s|$)/i;
const ADDRESS = /https?:\/\/[^\s<>"“”]+/gi;

function finish(doc) {
  const blocks = doc.blocks.filter((b) => b.text);
  if (!blocks.some((b) => /[\p{L}\p{N}]/u.test(b.text))) throw new Error('There are no words in this to read.');
  const title = tidy(doc.title || '').replace(/\n/g, ' ') || titleFrom(blocks);
  const toc = contents(blocks, doc.toc);
  // Open a book at its first chapter, not at the title page or the licence.
  const begin = doc.begin ?? (doc.kind === 'Book' ? toc.find((e) => FIRST_CHAPTER.test(e.title))?.block : 0) ?? 0;
  return { by: '', ...doc, title, blocks, toc, begin };
}

/** Files are recognised by what is in them; names and types given by other apps are often wrong. */
export async function openFile(file, onProgress) {
  const start = new Uint8Array(await file.slice(0, 1024).arrayBuffer());
  const magic = String.fromCharCode(...start.slice(0, 8));
  const name = (file.name || '').replace(/\.(?:pdf|epub|txt|text|md|markdown|html?|xhtml|docx)$/i, '').replace(/[_]+/g, ' ').trim();
  const doc = { source: file.name || '' };

  if (String.fromCharCode(...start).includes('%PDF-')) {
    const { readPdf } = await import('./pdftext.js');
    const pdf = await readPdf(file, onProgress);
    const named = /[\p{L}]{2}.*\s|^\p{L}{4,}$/u.test(pdf.title) && !/\.(?:docx?|tex|dvi|indd|pdf|qxd)$|^(?:untitled|microsoft word)/i.test(pdf.title);
    return finish({ ...doc, ...pdf, kind: 'PDF', title: named ? pdf.title : titleFrom(pdf.blocks) || name });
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
    const { pageToBlocks } = await import('./html.js');
    const page = await pageToBlocks(text);
    return finish({ ...doc, ...page, kind: 'Web page', title: page.title || name });
  }
  if (/\.(?:md|markdown)$/i.test(file.name) || /markdown/.test(file.type)) {
    const { markdownToBlocks } = await import('./html.js');
    return finish({ ...doc, kind: 'Text', blocks: await markdownToBlocks(text.replace(/^---\n[\s\S]*?\n---\n/, '')), title: '' });
  }
  return finish({ ...doc, kind: 'Text', blocks: plainToBlocks(text), title: name });
}

export async function openAddress(address, name = '') {
  const url = cleanAddress(address);
  if (/\.(?:pdf|epub|docx|txt|md)$/i.test(new URL(url).pathname)) {
    // These services read web pages, not files, so the only hope is the site itself.
    let response;
    try { response = await fetch(url, { signal: AbortSignal.timeout(30000), referrerPolicy: 'no-referrer', credentials: 'omit' }); } catch { /* not allowed */ }
    if (!response?.ok) throw new Error(`${new URL(url).hostname} doesn’t let other apps fetch this file. Download it first, then open it here.`);
    const blob = await response.blob();
    const doc = await openFile(new File([blob], decodeURIComponent(new URL(url).pathname.split('/').pop()), { type: blob.type }));
    return { ...doc, source: url };
  }
  const page = await readAddress(url);
  return finish({ ...page, kind: 'Web page', source: url, title: page.title || name });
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
