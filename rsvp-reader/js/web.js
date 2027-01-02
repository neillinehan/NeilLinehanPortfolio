// Web pages and social media posts, from their address.
//
// A browser does not let one website read another. (Without that rule, any page
// you opened could read your e-mail.) Some sites allow it for what is public
// anyway, and those are asked directly. For other pages this reader has to ask a
// service to fetch the page and send it back. The service sees the address of
// the page and, like any website you visit, your phone's address on the internet
// and the kind of browser you use. It isn't told where this app lives (see
// ask.js), and gets none of your texts or places.
//
// These are public services that someone else runs, and any of them can stumble,
// close or reach its limit. So there are several. They are asked from the top,
// and if one of them fails or is slow, so is the next. If one is gone for good,
// this list is the only thing to edit.
const SERVICES = [
  // Sends the text. Free for 1,000 pages a month. https://defuddle.md/terms
  { name: 'defuddle.md', address: (url) => `https://defuddle.md/${url}`, parse: parseDefuddle },
  // Sends the whole page, and the text is picked out here. Free for 20 pages a minute. https://jina.ai/reader
  { name: 'r.jina.ai', address: (url) => `https://r.jina.ai/${url}`, headers: { 'x-return-format': 'html' }, parse: parseJina, whole: 1 },
  // Sends the text. Free for 5 pages every 30 seconds, which everyone who uses it shares. https://git.noordstar.me/FOSS/urltomarkdown
  { name: 'urltomarkdown', address: (url) => `https://urltomarkdown.herokuapp.com/?${new URLSearchParams({ url, title: 'true', links: 'false' })}`, parse: parseMarkdown },
  // Sends the whole page. Free for a few pages an hour. https://microlink.io/docs/api
  { name: 'microlink.io', address: (url) => `https://api.microlink.io/?${new URLSearchParams({ url, meta: 'false', 'data.html.selector': 'html', 'data.html.attr': 'outerHTML' })}`, parse: parseMicrolink, whole: 1 },
];

// Sites that let any app read what is public on them.
const DIRECT = [
  [/^https:\/\/([\w-]+)\.(?:m\.)?(wikipedia|wikisource|wikiquote|wikibooks|wikinews|wikivoyage|wikiversity|wiktionary)\.org\/wiki\/([^?#]+)/, readWikipedia],
  [/^https:\/\/bsky\.app\/profile\/([^/]+)\/post\/(\w+)/, readBluesky],
  [/^https:\/\/(?:[\w-]+\.)?(?:x|twitter)\.com\/(?:\w+|i\/web)\/status\/(\d+)/, readX],
  [/^https:\/\/([^/]+)\/@[^/]+\/(\d{6,})\/?$/, readMastodon],
  [/^(https:\/\/(?:[\w-]+\.github\.io|raw\.githubusercontent\.com)\/.*)/, readSame],
];

// Addresses that lead to a list: a front page, a forum, a stream of comments.
// A service that only sends the text looks for one article there, and sends one comment. So the whole page is better.
const LIST = /^https?:\/\/[^/]+\/?$|^https?:\/\/[\w.]*reddit\.com\/|\/(?:\w*comments|new\w*|latest|recent|top|hot|best|active|forums?|threads?|questions|posts|blog|news)\/?$/i;

import { ask } from './ask.js';
import { settings, keep } from './store.js';
import { tidy, plainToBlocks } from './text.js';
import { htmlToBlocks, markdownToBlocks } from './html.js';
import { pageToBlocks } from './page.js';

const TRACKING = /^(?:utm_\w+|fbclid|gclid|dclid|msclkid|igshid|igsh|mc_cid|mc_eid|ref_src|ref_url|share_id|rdt|xmt)$/i;

/** Removes the parts of an address that only serve to track who shared it. */
export function cleanAddress(address) {
  const url = new URL(address);
  for (const key of [...url.searchParams.keys()]) if (TRACKING.test(key)) url.searchParams.delete(key);
  if (/(?:^|\.)(?:x|twitter)\.com$/.test(url.hostname)) { url.searchParams.delete('s'); url.searchParams.delete('t'); }
  if (/(?:^|\.)substack\.com$/.test(url.hostname)) url.searchParams.delete('r');
  url.hash = '';
  return url.href;
}

/** Some pages exist twice, and one of the two is easier to read for a program. */
export function plainAddress(address) {
  return address
    .replace(/^https?:\/\/open\.substack\.com\/pub\/([\w-]+)\/p\//, 'https://$1.substack.com/p/')
    .replace(/^https?:\/\/redd\.it\//, 'https://old.reddit.com/comments/')
    .replace(/^https?:\/\/(?:(?:www|m|new|np|sh)\.)?reddit\.com\/(?!r\/\w+\/s\/)/, 'https://old.reddit.com/');
}

/** Asks, and fails if the answer says that something went wrong. The reason can tell that there is no such page, or that it is a PDF. */
async function get(url, seconds, headers) {
  const response = await ask(url, seconds, headers);
  if (response.ok) return response;
  const reason = (await response.text().catch(() => '')).slice(0, 300);
  throw Object.assign(new Error(`${response.status} ${reason}`), { status: response.status, missing: /\b(?:404|410)\b/.test(reason), pdf: /application\/pdf/.test(reason) });
}

const wait = (ms) => new Promise((done) => setTimeout(done, ms));

const letters = (blocks) => blocks.reduce((n, b) => n + b.text.length, 0);

/** A page that wants to know whether you are a person, or who you are, shows a notice in place of its text. */
const NOTICE = /^(?:just a moment|one moment|attention required|access (?:to this page (?:has been|is) )?denied|are you (?:a )?(?:human|robot)|robot or human|verify(?:ing)? (?:that )?you|security (?:check|verification)|checking your browser|please (?:enable|turn on|log in|sign in)|you(?:[’']ve| have) been blocked|blocked$|whoa there|(?:error )?403\b|pardon our interruption|(?:log ?in|sign (?:in|up))(?:$| (?:or|to|with)\b)|welcome to reddit)/i;
const isNotice = ({ title, blocks }) => letters(blocks) < 1500 && [title, ...blocks.slice(0, 3).map((b) => b.text)].some((s) => s.length < 120 && NOTICE.test(s));

const SLOW = 4000;  // how long to wait for an answer before asking the next one as well, in milliseconds
const ENOUGH = 600; // letters: a text this long is surely the page's own

/**
 * Asks each source for the page, the next one as soon as one fails or is slow.
 * The first good answer wins. A short answer may be all there is or only a part,
 * so it takes two of them, and the longer one wins.
 */
export function race(sources) {
  return new Promise((done, fail) => {
    const short = [];
    let asked = 0, busy = 0, over = false, timer;
    const finish = (page) => { over = true; clearTimeout(timer); done(page); };
    const longer = () => short.sort((a, b) => letters(b.blocks) - letters(a.blocks))[0];
    const next = () => {
      clearTimeout(timer);
      if (over) return;
      if (asked === sources.length) { if (!busy) finish(longer()); return; }
      const source = sources[asked++];
      busy++;
      timer = setTimeout(next, source.slow ?? SLOW);
      source.read().then((page) => {
        busy--;
        if (page) {
          if (source.sure || letters(page.blocks) >= ENOUGH) return finish(page);
          if (short.push(page) === 2) return finish(longer());
        }
        next();
      }, (e) => { over = true; clearTimeout(timer); fail(e); });
    };
    next();
  });
}

const REST = 30 * 60_000; // a service that failed is asked last for half an hour
const failedLately = ({ name }) => Number(Date.now() - (settings.failed[name] ?? 0) < REST);

/** Fetches a page and returns { title, by, blocks }. */
export async function readAddress(address) {
  if (navigator.onLine === false) throw new Error('You’re offline, so this page can’t be fetched. Pages you’ve already opened still work.');
  const url = plainAddress(address), site = new URL(address).hostname.replace(/^www\./, '');
  const said = new Map(); // what each source answered, in case all of them fail
  let missing = false, again = [];

  /** Turns a way to read the page into a source for race(): it gives a page with text, or nothing. */
  const source = (name, read, how = {}) => ({ ...how, read: async () => {
    try {
      const page = await read();
      if (letters(page.blocks) && !(how.service && isNotice(page))) return page;
      said.set(name, letters(page.blocks) ? 'turned away' : 'no text');
    } catch (e) {
      if (e.final || e.pdf) throw e;
      console.warn(`${name}: ${e.message}`);
      said.set(name, e.status ?? (e.name === 'TimeoutError' ? 'no answer' : 'failed'));
      if (e.missing && (how.service || how.sure)) missing = true;
      else if (how.service) {
        keep({ failed: { ...settings.failed, [name]: Date.now() } });
        if (!(e.status < 500) && e.name !== 'TimeoutError') again.push(how.service); // it only stumbled
      }
    }
  } });

  const sources = [];
  const known = DIRECT.find(([pattern]) => pattern.test(url));
  if (known) sources.push(source(site, () => known[1](...url.match(known[0]).slice(1)), { sure: true, slow: 8000 }));
  else if (/[a-z]-[a-z][^/]*\/?$/i.test(new URL(url).pathname)) sources.push(source(site, () => readWordPress(url), { slow: 1500 }));
  const services = SERVICES.toSorted((a, b) => failedLately(a) - failedLately(b) || (LIST.test(url) ? (b.whole ?? 0) - (a.whole ?? 0) : 0));
  const ask = (service, headers) => source(service.name, async () => service.parse(await (await get(service.address(url), 20, headers)).text(), url), { service });

  let page = await race([...sources, ...services.map((service) => ask(service, service.headers))]);
  if (!page && !missing && again.length) {
    const second = again;
    again = [];
    await wait(1500); // these services stumble now and then, and a second try often works
    page = await race(second.map((service) => ask(service)));
  }
  if (page) return page;
  throw Object.assign(new Error(missing ? `${site} says this page doesn’t exist. Check the address.`
    : `I couldn’t get the text of this page from ${site}. Some sites only show it to people who are signed in.`),
  { details: [...said].map((answer) => answer.join(': ')).join(' · ') });
}

/** The text of a PDF on a site that doesn't let other apps fetch it. */
export async function readPdfAt(url) {
  return parseJina(await (await get(`https://r.jina.ai/${url}`, 60)).text());
}

const parsed = (html) => new DOMParser().parseFromString(html, 'text/html');

/**
 * An article on a site made with WordPress. Very many are, and WordPress hands
 * its articles to any app. Whether a site is one of them shows when you ask it.
 * https://developer.wordpress.org/rest-api/reference/posts/
 */
async function readWordPress(address) {
  const { origin, hostname, pathname } = new URL(address);
  const path = (link) => decodeURIComponent(new URL(link).pathname).replace(/\/$/, '');
  const [first, ...rest] = pathname.split('/').filter(Boolean), slug = [first, ...rest].at(-1).replace(/\.\w+$/, '');
  const places = hostname.endsWith('.wordpress.com') ? [`https://public-api.wordpress.com/wp/v2/sites/${hostname}`]
    : [origin, ...(rest.length && !/^\d+$/.test(first) ? [`${origin}/${first}`] : [])].map((home) => `${home}/wp-json/wp/v2`); // a blog can live in a folder of its site
  const question = { slug: decodeURIComponent(slug), _fields: 'link,title,content,_links,_embedded', _embed: 'author' };
  const post = await Promise.any(places.map(async (place) => {
    const found = (await (await get(`${place}/posts?${new URLSearchParams(question)}`, 10)).json()).find(({ link }) => path(link) === path(address));
    if (!found) throw new Error('not one of its articles');
    return found;
  })).catch(({ errors }) => { throw errors[0]; });
  return {
    title: tidy(parsed(post.title.rendered).body.textContent),
    by: tidy(parsed(post._embedded?.author?.[0]?.name ?? '').body.textContent),
    blocks: htmlToBlocks(parsed(post.content.rendered).body),
  };
}

/** A post on X, and what its author added below it, through a service that reads X. https://docs.fxtwitter.com */
async function readX(id) {
  let posts;
  try {
    const { thread } = await (await get(`https://api.fxtwitter.com/2/thread/${id}`, 12)).json();
    posts = thread.slice(Math.max(0, thread.findIndex((post) => post.id === id)));
  } catch (e) { // X itself gives one post, and only the start of a long one
    console.warn(`api.fxtwitter.com: ${e.message}`);
    const post = await (await get(`https://publish.x.com/oembed?${new URLSearchParams({ url: `https://x.com/i/status/${id}`, omit_script: 1, dnt: 1 })}`, 12)).json();
    return { title: '', by: post.author_name, blocks: htmlToBlocks(parsed(post.html).querySelector('p')) };
  }
  return { title: '', by: posts[0].author.name, blocks: posts.flatMap((post) => [
    ...plainToBlocks(post.text), ...(post.quote?.text ? [quoted(post.quote.author.name, tidy(post.quote.text))] : [])]) };
}

/** A page or a text file, straight from its address. */
export async function readSame(address) {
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
    const page = parsed(html);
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

async function readWikipedia(language, project, title) {
  const page = parsed(await (await get(`https://${language}.${project}.org/w/rest.php/v1/page/${encodeURIComponent(decodeURIComponent(title))}/html`, 12)).text());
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

/** The page or, for a PDF, "Title: …", then "Markdown Content:" and the text. */
async function parseJina(text, address) {
  const [head, ...rest] = text.split(/^Markdown Content:\s*$/m);
  if (rest.length) return { title: tidy(head.match(/^Title: (.+)$/m)?.[1] ?? ''), by: '', blocks: await markdownToBlocks(rest.join('')) };
  if (/<\w/.test(text)) return pageToBlocks(text, address);
  throw new Error('an answer of another kind');
}

/** Markdown, with the title as its first heading. */
async function parseMarkdown(text) {
  const [, title = '', rest = text] = text.match(/^\s*# (.+)\n([\s\S]*)$/) ?? [];
  return { title: tidy(title), by: '', blocks: await markdownToBlocks(rest) };
}
