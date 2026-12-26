// Web pages and social media posts, from their address.
//
// A browser does not let one website read another. (Without that rule, any page
// you opened could read your e-mail.) So for most pages this reader has to ask
// a service to fetch the page and send back its text. The service sees the
// address of the page and nothing else: not your notes, files or place.
//
// These are public services that someone else runs. If one closes or changes,
// this list is the only thing to edit. They are tried from the top.
const SERVICES = [
  // Sends the text. Free for 1,000 pages a month. https://defuddle.md/terms
  { name: 'defuddle.md', address: (url) => `https://defuddle.md/${url}`, parse: parseDefuddle },
  // Sends the whole page, and the text is picked out here. Free for a few pages an hour. https://microlink.io/docs/api
  { name: 'microlink.io', address: (url) => `https://api.microlink.io/?${new URLSearchParams({ url, meta: 'false', 'data.html.selector': 'html', 'data.html.attr': 'outerHTML' })}`, parse: parseMicrolink },
  // Sends the text. Free for 20 pages a minute. https://jina.ai/reader
  { name: 'r.jina.ai', address: (url) => `https://r.jina.ai/${url}`, parse: parseJina },
];

import { tidy } from './text.js';
import { htmlToBlocks, markdownToBlocks, pageToBlocks } from './html.js';

const TRACKING = /^(?:utm_\w+|fbclid|gclid|dclid|msclkid|igshid|igsh|mc_cid|mc_eid|ref_src|ref_url|share_id|rdt|xmt)$/i;

/** Removes the parts of an address that only serve to track who shared it. */
export function cleanAddress(address) {
  const url = new URL(address);
  for (const key of [...url.searchParams.keys()]) if (TRACKING.test(key)) url.searchParams.delete(key);
  if (/(?:^|\.)(?:x|twitter)\.com$/.test(url.hostname)) { url.searchParams.delete('s'); url.searchParams.delete('t'); }
  url.hash = '';
  return url.href;
}

async function get(url, seconds) {
  const response = await fetch(url, { signal: AbortSignal.timeout(seconds * 1000), referrerPolicy: 'no-referrer', credentials: 'omit' });
  if (response.ok) return response;
  const reason = (await response.text().catch(() => '')).slice(0, 200);
  throw Object.assign(new Error(`answered ${response.status} ${reason}`), { missing: /\b(?:404|410)\b/.test(reason) });
}

const wait = (ms) => new Promise((done) => setTimeout(done, ms));

const letters = (blocks) => blocks.reduce((n, b) => n + b.text.length, 0);

/** Fetches a page and returns { title, by, blocks }. */
export async function readAddress(address) {
  const url = new URL(address);

  // Wikipedia lets anyone read its pages directly, so nobody else is asked.
  const wiki = url.href.match(/^https:\/\/([\w-]+)\.(?:m\.)?wikipedia\.org\/wiki\/([^?#]+)/);
  if (wiki) {
    try { return await readWikipedia(wiki[1], wiki[2]); } catch { /* fall through to the services */ }
  }
  // So do sites hosted on GitHub.
  if (/\.github\.io$|^raw\.githubusercontent\.com$/.test(url.hostname) || url.origin === globalThis.location?.origin) {
    try {
      const text = await (await get(url, 12)).text();
      const page = /<html|<body|<!doctype/i.test(text.slice(0, 2000)) ? await pageToBlocks(text, url.href)
        : { title: '', blocks: await markdownToBlocks(text) };
      if (letters(page.blocks) > 40) return page;
    } catch { /* fall through */ }
  }

  if (navigator.onLine === false) throw new Error('You’re offline, so this page can’t be fetched. Pages you’ve already opened still work.');
  let missing = false;
  let left = SERVICES;
  for (const pause of [0, 1500]) { // these services stumble now and then, and a second try often works
    if (pause && left.length) await wait(pause);
    const again = [];
    for (const service of left) {
      try {
        const page = await service.parse(await (await get(service.address(url.href), 25)).text(), url.href);
        if (letters(page.blocks) > 0) return { ...page, via: service.name };
        // It worked, but there is nothing to read for a visitor who isn't signed in.
      } catch (e) {
        console.warn(`${service.name}: ${e.message}`);
        if (e.missing) missing = true; else again.push(service);
      }
    }
    left = missing ? [] : again;
  }
  const site = url.hostname.replace(/^www\./, '');
  throw new Error(missing ? `${site} says this page doesn’t exist. Check the address.`
    : `I couldn’t get the text of this page from ${site}. Some sites only show it to people who are signed in.`);
}

async function readWikipedia(language, title) {
  const page = new DOMParser().parseFromString(
    await (await get(`https://${language}.wikipedia.org/w/rest.php/v1/page/${encodeURIComponent(decodeURIComponent(title))}/html`, 12)).text(), 'text/html');
  page.querySelectorAll('.infobox, .navbox, .sidebar, .metadata, .hatnote, .reference, .mw-ref, .mw-references-wrap, .reflist, ' +
    '.navigation-not-searchable, .noprint, .thumbcaption, figure, table:not(.wikitable), .mw-editsection, .portalbox, .sistersitebox')
    .forEach((el) => el.remove());
  const blocks = htmlToBlocks(page.body);
  // Stop at the lists of sources.
  const end = blocks.findIndex((b) => b.t === 'h' && /^(?:references|notes|citations|sources|external links|further reading|bibliography|see also)$/i.test(b.text));
  const text = end > 3 ? blocks.slice(0, end) : blocks;
  if (letters(text) < 40) throw new Error('empty');
  return { title: tidy(page.title.replace(/_/g, ' ')), by: '', blocks: text };
}

/** Markdown with a header between --- lines. */
async function parseDefuddle(text) {
  const m = text.match(/^---\n([\s\S]*?)\n---\n?/);
  const field = (name) => {
    const value = m?.[1].match(new RegExp(`^${name}:\\s*(.+)$`, 'm'))?.[1].trim() ?? '';
    if (!value.startsWith('"')) return value;
    try { return JSON.parse(value); } catch { return value.slice(1, -1); }
  };
  return { title: tidy(field('title')), by: tidy(field('author')), blocks: await markdownToBlocks(m ? text.slice(m[0].length) : text) };
}

async function parseMicrolink(text, address) {
  return pageToBlocks(JSON.parse(text).data.html, address);
}

/** "Title: …", then "Markdown Content:" and the text. */
async function parseJina(text) {
  const [head, ...rest] = text.split(/^Markdown Content:\s*$/m);
  if (!rest.length) throw new Error('unexpected answer');
  return { title: tidy(head.match(/^Title: (.+)$/m)?.[1] ?? ''), by: '', blocks: await markdownToBlocks(rest.join('')) };
}
