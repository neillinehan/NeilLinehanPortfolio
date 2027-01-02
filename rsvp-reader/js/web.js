// Web pages and social media posts, from their address.
//
// A browser does not let one website read another. (Without that rule, any page
// you opened could read your e-mail.) So for most pages this reader has to ask
// a service to fetch the page and send back its text. The service sees the
// address of the page and, like any website you visit, your phone's address on
// the internet and the kind of browser you use. It isn't told where this app
// lives (see ask.js), and gets none of your texts or places.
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

// A few sites let any app read their public pages. They are asked directly, so
// no service is involved.
const DIRECT = [
  [/^https:\/\/([\w-]+)\.(?:m\.)?wikipedia\.org\/wiki\/([^?#]+)/, readWikipedia],
  [/^https:\/\/bsky\.app\/profile\/([^/]+)\/post\/(\w+)/, readBluesky],
  [/^https:\/\/([^/]+)\/@[^/]+\/(\d{6,})\/?$/, readMastodon],
  [/^(https:\/\/(?:[\w-]+\.github\.io|raw\.githubusercontent\.com)\/.*)/, readSame],
];

import { ask } from './ask.js';
import { tidy, plainToBlocks } from './text.js';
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
  const response = await ask(url, seconds);
  if (response.ok) return response;
  const reason = (await response.text().catch(() => '')).slice(0, 200);
  throw Object.assign(new Error(`answered ${response.status} ${reason}`), { missing: /\b(?:404|410)\b/.test(reason) });
}

const wait = (ms) => new Promise((done) => setTimeout(done, ms));

const letters = (blocks) => blocks.reduce((n, b) => n + b.text.length, 0);

/** Fetches a page and returns { title, by, blocks }. */
export async function readAddress(address) {
  const url = new URL(address);
  for (const [pattern, read] of DIRECT) {
    const found = url.href.match(pattern);
    if (!found) continue;
    try {
      const page = await read(...found.slice(1));
      if (letters(page.blocks) > 0) return page;
    } catch (e) {
      if (e.final) throw e;
      console.warn(`${url.hostname}: ${e.message}`); // the services may still manage
    }
  }

  if (navigator.onLine === false) throw new Error('You’re offline, so this page can’t be fetched. Pages you’ve already opened still work.');
  let missing = false;
  let left = SERVICES;
  for (const pause of [0, 1500]) { // these services stumble now and then, and a second try often works
    if (pause && left.length) await wait(pause);
    const again = [];
    for (const service of left) {
      try {
        const page = await service.parse(await (await get(service.address(url.href), 20)).text(), url.href);
        if (letters(page.blocks) > 0) return { ...page, via: service.name };
        // It worked, but there is nothing to read for a visitor who isn't signed in.
      } catch (e) {
        console.warn(`${service.name}: ${e.message}`);
        if (e.missing) missing = true;
        else if (e.name !== 'TimeoutError') again.push(service);
      }
    }
    left = missing ? [] : again;
  }
  const site = url.hostname.replace(/^www\./, '');
  throw new Error(missing ? `${site} says this page doesn’t exist. Check the address.`
    : `I couldn’t get the text of this page from ${site}. Some sites only show it to people who are signed in.`);
}

/** A page or a text file, straight from its address. */
async function readSame(address) {
  const text = await (await get(address, 12)).text();
  const page = /<html|<body|<!doctype/i.test(text.slice(0, 2000)) ? await pageToBlocks(text, address) : { title: '', blocks: await markdownToBlocks(text) };
  if (letters(page.blocks) < 40) throw new Error('almost no text'); // some pages are filled in by a program after they arrive
  return page;
}

const quoted = (name, text) => ({ t: 'q', text: `${name}: ${text}` });

/** A post on Bluesky, and what its author added below it. https://docs.bsky.app/docs/api/app-bsky-feed-get-post-thread */
async function readBluesky(who, id) {
  const { thread } = await (await get(`https://public.api.bsky.app/xrpc/app.bsky.feed.getPostThread?${
    new URLSearchParams({ uri: `at://${decodeURIComponent(who)}/app.bsky.feed.post/${id}`, depth: 20, parentHeight: 0 })}`, 12)).json();
  const { author } = thread.post;
  if (author.labels?.some((label) => label.val === '!no-unauthenticated')) {
    throw Object.assign(new Error('This person only shows their posts to people who are signed in to Bluesky.'), { final: true });
  }
  const blocks = [];
  for (let at = thread; at; at = at.replies?.find((reply) => reply.post?.author.did === author.did)) {
    blocks.push(...plainToBlocks(at.post.record.text));
    const other = at.post.embed?.record?.record ?? at.post.embed?.record; // a post shown inside this one
    if (other?.value?.text) blocks.push(quoted(other.author.displayName || other.author.handle, tidy(other.value.text)));
  }
  return { title: '', by: author.displayName || author.handle, blocks };
}

/** A post on Mastodon, and what its author added below it. https://docs.joinmastodon.org/methods/statuses/ */
async function readMastodon(site, id) {
  const address = `https://${site}/api/v1/statuses/${id}`;
  const [post, { descendants }] = await Promise.all([address, `${address}/context`].map(async (url) => (await get(url, 12)).json()));
  const name = (account) => account.display_name.replace(/:\w+:/g, '').trim() || account.username; // without the pictures some people put in their names
  const text = (html) => {
    const page = new DOMParser().parseFromString(html, 'text/html');
    page.querySelectorAll('.invisible, .quote-inline').forEach((el) => el.remove()); // the parts of long addresses that the site hides too
    return htmlToBlocks(page.body);
  };
  const blocks = [];
  for (let at = post; at; at = descendants.find((reply) => reply.in_reply_to_id === at.id && reply.account.id === post.account.id)) {
    if (at.spoiler_text) blocks.push({ t: 'p', text: tidy(at.spoiler_text) }); // the warning above a hidden post
    blocks.push(...text(at.content));
    const other = at.quote?.quoted_status;
    if (other) blocks.push(quoted(name(other.account), text(other.content).map((b) => b.text).join('\n')));
  }
  return { title: '', by: name(post.account), blocks };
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
