// Web pages, Markdown and book chapters: from HTML to blocks of text.

import { plainToBlocks, tidy } from './text.js';

const BLOCK = new Set(('address article aside blockquote body center dd details dialog div dl dt fieldset figcaption figure ' +
  'footer form h1 h2 h3 h4 h5 h6 header hgroup hr html li main menu nav ol p pre search section summary table tbody td tfoot ' +
  'th thead tr ul').split(' '));
const SKIP = new Set(('script style noscript template svg canvas audio video iframe object embed button input select textarea ' +
  'head title meta link rt rp annotation annotation-xml map').split(' '));

const RAISED = { 0: '⁰', 1: '¹', 2: '²', 3: '³', 4: '⁴', 5: '⁵', 6: '⁶', 7: '⁷', 8: '⁸', 9: '⁹', '-': '⁻', '−': '⁻', '+': '⁺', n: 'ⁿ' };
const LOWERED = { 0: '₀', 1: '₁', 2: '₂', 3: '₃', 4: '₄', 5: '₅', 6: '₆', 7: '₇', 8: '₈', 9: '₉', '-': '₋', '−': '₋', '+': '₊' };
const shift = (s, table) => ([...s].every((c) => c in table) ? [...s].map((c) => table[c]).join('') : s);
/** "10 to the minus 6" stays 10⁻⁶ instead of becoming 10-6. */
export const raise = (s) => shift(s, RAISED);
export const lower = (s) => shift(s, LOWERED);

const attr = (el, name) => el.getAttribute(name) ?? '';

/** Page numbers, footnote markers and anything the page itself hides. */
function isNoise(el) {
  if (el.hasAttribute('hidden') || attr(el, 'aria-hidden') === 'true') return true;
  if (/display:\s*none|visibility:\s*hidden/i.test(attr(el, 'style'))) return true;
  if (/pagebreak|noteref/.test(`${attr(el, 'epub:type')} ${attr(el, 'role')}`)) return true;
  if (/(?:^|[\s-])(?:pagenum|pageno|pagebreak)(?:$|\s)/i.test(attr(el, 'class'))) return true;
  const isLink = el.localName === 'sup' && (el.querySelector('a') || el.closest('a'));
  return Boolean(isLink) && /^[\s[(]*(?:\d+|[a-z]|[*†‡§¶]+)[\s\])]*$/i.test(el.textContent);
}

/** A table of short cells, one line per row. Null for a table used to lay out a page. */
function tableText(table) {
  if (table.querySelector('table,ul,ol,h1,h2,h3,h4')) return null;
  const rows = [...table.querySelectorAll('tr')].map((tr) => [...tr.children].map((c) => tidy(c.textContent).replace(/\n/g, ' ')).filter(Boolean));
  const wide = rows.filter((r) => r.length > 1);
  if (wide.length < 2 || wide.length < rows.length / 2 || rows.flat().some((c) => c.length > 300)) return null;
  return [tidy(table.querySelector('caption')?.textContent ?? ''), ...rows.map((r) => r.join(' · '))].filter(Boolean).join('\n');
}

const looksLikeCode = (s) => (s.match(/[{}()[\];=<>$\\|&*+#@/_]/g)?.length ?? 0) > s.length * 0.03;

/**
 * Walks a parsed page and collects its text as blocks.
 *
 * `mark(id, index)` is told which block each element with an id begins at, so
 * that a table of contents can point into the text.
 */
export function htmlToBlocks(root, mark) {
  const blocks = [];
  let as = { t: 'p' }; // what kind of block is being gathered
  let run = '';        // its text so far
  let lead = '';       // a list number waiting for its text

  const flush = () => {
    let text = tidy(run);
    run = '';
    if (!text) return;
    if (as.t === 'h') text = text.replace(/\n/g, ' ');
    blocks.push({ ...as, text: lead + text });
    lead = '';
    if (as.t === 'li' || as.t === 'n') as = { t: 'p' }; // an item's later paragraphs get no bullet
  };
  const gather = (el, kind, number = '') => {
    flush();
    const outer = as;
    as = kind;
    lead = number;
    walk(el);
    flush();
    as = outer;
    lead = '';
  };

  const nextNumber = new Map(); // ordered lists: the browser draws their numbers, the text lacks them
  const numberOf = (li) => {
    const list = li.parentNode;
    const n = parseInt(attr(li, 'value'), 10) || nextNumber.get(list) || parseInt(attr(list, 'start'), 10) || 1;
    nextNumber.set(list, n + 1);
    return `${n}. `;
  };

  const walk = (node) => {
    for (const el of node.childNodes) {
      if (el.nodeType === 3 || el.nodeType === 4) {
        run += el.data.replace(/\s+/g, ' ');
        continue;
      }
      if (el.nodeType !== 1) continue;
      const name = el.localName;
      if (BLOCK.has(name)) flush();
      const id = el.id || attr(el, 'name');
      if (id && mark) mark(id, blocks.length);
      if (SKIP.has(name) || isNoise(el)) continue;

      if (name === 'br') {
        if (/\n\s*$/.test(run)) flush(); else run += '\n'; // two in a row make a paragraph
      } else if (name === 'img') {
        if (/^\p{Lu}$/u.test(attr(el, 'alt'))) run += attr(el, 'alt'); // a drawing of a capital letter
      } else if (name === 'sup') run += raise(el.textContent);
      else if (name === 'sub') run += lower(el.textContent);
      else if (/^h[1-6]$/.test(name)) gather(el, { t: 'h', l: Number(name[1]) });
      else if (name === 'pre') {
        const text = el.textContent.replace(/^\s*\n|\s+$/g, '');
        if (looksLikeCode(text)) blocks.push({ t: 'x', label: '[code]', text });
        else for (const b of plainToBlocks(text)) blocks.push(b);
      }
      else if (name === 'blockquote') gather(el, { t: 'q' });
      else if (name === 'li' && el.parentNode.localName === 'ol') gather(el, { t: 'n' }, numberOf(el));
      else if (name === 'li') gather(el, { t: 'li' });
      else {
        const table = name === 'table' && tableText(el);
        if (table) { blocks.push({ t: 'x', label: '[table]', text: table }); continue; }
        walk(el);
        if (BLOCK.has(name)) flush();
      }
    }
  };
  walk(root);
  flush();
  return blocks;
}

/** Finds the article in a whole web page and leaves out menus, adverts and footers. */
export async function pageToBlocks(html, address) {
  const page = new DOMParser().parseFromString(html, 'text/html');
  const name = page.querySelector('meta[property="og:title"]')?.content || page.title;
  if (address) {
    const base = page.createElement('base');
    base.href = address;
    page.head.prepend(base);
  }
  const { Readability } = await import('../vendor/readability-0.6.0.js');
  const article = new Readability(page.cloneNode(true), { charThreshold: 200 }).parse();
  let blocks = [];
  if (article?.content) blocks = htmlToBlocks(new DOMParser().parseFromString(article.content, 'text/html').body);
  if (blocks.reduce((n, b) => n + b.text.length, 0) < 200) blocks = htmlToBlocks(page.body); // too short to be an article
  return { title: tidy(article?.title || name || ''), by: tidy(article?.byline || ''), blocks };
}

/** Markdown, as written by hand or by a page-reading service. */
export async function markdownToBlocks(source) {
  const { marked } = await import('../vendor/marked-18.4.4.js');
  const text = source
    .replace(/\r\n?/g, '\n')
    .replace(/^\[\^[^\]\n]+\]:[ \t]*/gm, '\n')  // the notes themselves stay, as paragraphs
    .replace(/\[\^[^\]\n]+\]/g, '');            // their markers in the text go
  return htmlToBlocks(new DOMParser().parseFromString(marked.parse(text), 'text/html').body);
}
