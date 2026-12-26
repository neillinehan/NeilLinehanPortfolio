// EPUB books and Word documents.

import { decode, tidy } from './text.js';
import { htmlToBlocks, raise, lower } from './html.js';

const parseXml = (text) => new DOMParser().parseFromString(text, 'application/xml');
const byName = (node, name) => [...node.getElementsByTagNameNS('*', name)];

/** Chapters are meant to be strict XML. Many are not quite, so fall back to the forgiving parser. */
function parseChapter(text) {
  const page = new DOMParser().parseFromString(text, 'application/xhtml+xml');
  if (!page.getElementsByTagName('parsererror').length && page.querySelector('body')) return page;
  const open = text.replace(/<(?!area|base|br|col|embed|hr|img|input|link|meta|source|track|wbr)([a-z][\w:-]*)((?:\s[^<>]*?)?)\/>/gi, '<$1$2></$1>');
  return new DOMParser().parseFromString(open, 'text/html');
}

export async function readEpub(zip, onProgress = () => {}) {
  const container = parseXml(decode(await zip.read('META-INF/container.xml')));
  const opfPath = byName(container, 'rootfile')[0]?.getAttribute('full-path');
  if (!opfPath) throw new Error('This book is damaged: it does not say where its text is.');
  const opf = parseXml(decode(await zip.read(opfPath)));

  // Paths inside a book are relative to the file that mentions them.
  const resolve = (href, from) => {
    const url = new URL(href, `http://book/${from.split('/').map(encodeURIComponent).join('/')}`);
    return { path: decodeURIComponent(url.pathname.slice(1)), id: decodeURIComponent(url.hash.slice(1)) };
  };

  const items = new Map(byName(opf, 'item').map((el) => [el.getAttribute('id'), {
    path: resolve(el.getAttribute('href') ?? '', opfPath).path,
    is: el.getAttribute('properties') ?? '',
  }]));
  const nav = [...items.values()].find((i) => /\bnav\b/.test(i.is))?.path;
  const ncx = items.get(byName(opf, 'spine')[0]?.getAttribute('toc'))?.path ??
    [...items.values()].find((i) => i.path.endsWith('.ncx'))?.path;
  const guide = byName(opf, 'reference').map((el) => ({ type: el.getAttribute('type'), to: resolve(el.getAttribute('href') ?? '', opfPath) }));

  const order = byName(opf, 'itemref')
    .filter((el) => el.getAttribute('linear') !== 'no')
    .map((el) => items.get(el.getAttribute('idref'))?.path)
    .filter((path) => path && zip.has(path) && path !== nav && !guide.some((g) => g.type === 'toc' && g.to.path === path && !g.to.id));
  if (!order.length) throw new Error('This book has no text in it that I can find.');

  if (zip.has('META-INF/encryption.xml')) {
    const locked = byName(parseXml(decode(await zip.read('META-INF/encryption.xml'))), 'CipherReference')
      .map((el) => decodeURIComponent(el.getAttribute('URI') ?? ''));
    if (order.some((path) => locked.includes(path))) {
      throw new Error('This book is copy-protected. Only the store’s own app can open it.');
    }
  }

  const blocks = [];
  const places = new Map(); // "file#id" -> block
  for (const [i, path] of order.entries()) {
    const page = parseChapter(decode(await zip.read(path)));
    const base = blocks.length;
    places.set(path, base);
    const chapter = htmlToBlocks(page.querySelector('body'), (id, at) => {
      if (!places.has(`${path}#${id}`)) places.set(`${path}#${id}`, base + at);
    });
    for (const b of chapter) blocks.push(b);
    onProgress((i + 1) / order.length);
  }
  const placeOf = ({ path, id }) => places.get(`${path}#${id}`) ?? places.get(path);

  // The table of contents: the modern kind first, then the older one.
  let toc = [], begin;
  if (nav && zip.has(nav)) {
    const page = parseChapter(decode(await zip.read(nav)));
    const lists = [...page.querySelectorAll('nav')];
    const kind = (el) => el.getAttribute('epub:type') ?? el.getAttributeNS('http://www.idpf.org/2007/ops', 'type') ?? '';
    const main = lists.find((el) => /\btoc\b/.test(kind(el))) ?? lists[0];
    const depth = (el) => { let n = -1; for (let p = el; p && p !== main; p = p.parentNode) if (p.localName === 'ol') n++; return n; };
    toc = [...(main?.querySelectorAll('a[href]') ?? [])].map((a) => ({
      title: tidy(a.textContent).replace(/\n/g, ' '), block: placeOf(resolve(a.getAttribute('href'), nav)), depth: Math.max(0, depth(a)),
    }));
    const body = lists.find((el) => /landmarks/.test(kind(el)))?.querySelectorAll('a[href]') ?? [];
    const start = [...body].find((a) => /\bbodymatter\b/.test(kind(a)));
    if (start) begin = placeOf(resolve(start.getAttribute('href'), nav));
  }
  if (!toc.length && ncx && zip.has(ncx)) {
    const depth = (el) => { let n = -1; for (let p = el; p; p = p.parentNode) if (p.localName === 'navPoint') n++; return n; };
    toc = byName(parseXml(decode(await zip.read(ncx))), 'navPoint').map((el) => ({
      title: tidy(byName(el, 'text')[0]?.textContent ?? '').replace(/\n/g, ' '),
      block: placeOf(resolve(byName(el, 'content')[0]?.getAttribute('src') ?? '', ncx)),
      depth: depth(el),
    }));
  }
  begin ??= placeOf(guide.find((g) => g.type === 'text')?.to ?? {});

  const field = (name) => tidy(byName(opf.querySelector('metadata') ?? opf, name)[0]?.textContent ?? '').replace(/\n/g, ' ');
  return { title: field('title'), by: field('creator'), blocks, begin, toc: toc.filter((e) => e.title && e.block < blocks.length) };
}

export async function readDocx(zip) {
  const page = parseXml(decode(await zip.read('word/document.xml')));
  const blocks = [];
  const val = (node, name) => byName(node, name)[0]?.getAttribute('w:val') ?? '';

  const textOf = (p) => {
    let text = '';
    for (const run of byName(p, 'r')) {
      if (run.closest('del')) continue; // removed with "track changes"
      let piece = '';
      for (const el of run.childNodes) {
        if (el.localName === 't') piece += el.textContent;
        else if (el.localName === 'tab') piece += ' ';
        else if (el.localName === 'noBreakHyphen') piece += '-';
        else if (el.localName === 'br' || el.localName === 'cr') piece += '\n';
      }
      const position = val(run, 'vertAlign');
      text += position === 'superscript' ? raise(piece) : position === 'subscript' ? lower(piece) : piece;
    }
    return tidy(text);
  };

  const walk = (node) => {
    for (const el of node.children) {
      if (el.localName === 'p') {
        const text = textOf(el), style = val(el, 'pStyle');
        const level = style.match(/^heading\s?(\d)$/i)?.[1] ?? (/^title$/i.test(style) ? 1 : 0);
        if (!text) continue;
        if (level) blocks.push({ t: 'h', l: Number(level), text: text.replace(/\n/g, ' ') });
        else blocks.push({ t: byName(el, 'numPr').length || /^list\s?bullet/i.test(style) ? 'li' : 'p', text });
      } else if (el.localName === 'tbl') {
        const rows = byName(el, 'tr').map((tr) => byName(tr, 'tc').map((c) => byName(c, 'p').map(textOf).join(' ').trim()).filter(Boolean));
        if (rows.some((r) => r.length > 1) && !rows.flat().some((c) => c.length > 300)) {
          blocks.push({ t: 'x', label: '[table]', text: rows.map((r) => r.join(' · ')).filter(Boolean).join('\n') });
        } else for (const cell of byName(el, 'tc')) walk(cell); // a table used only for layout
      } else if (el.localName === 'sdt' || el.localName === 'sdtContent') walk(el);
    }
  };
  walk(byName(page, 'body')[0]);

  let title = '';
  if (zip.has('docProps/core.xml')) title = tidy(byName(parseXml(decode(await zip.read('docProps/core.xml'))), 'title')[0]?.textContent ?? '');
  return { title, blocks };
}
