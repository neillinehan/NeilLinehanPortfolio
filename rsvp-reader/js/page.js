// Whole web pages: finds the part worth reading and leaves out menus, ads and footers.

import { tidy } from './text.js';
import { htmlToBlocks, BLOCK } from './html.js';

const letters = (blocks) => blocks.reduce((n, b) => n + b.text.length, 0);
const text = (el) => tidy(el?.textContent ?? '').replace(/\n/g, ' ');
const size = (el) => text(el).length;

/** Returns { title, by, blocks }. `address` is where the page came from, if that's known. */
export async function pageToBlocks(html, address) {
  const page = new DOMParser().parseFromString(html, 'text/html');
  page.querySelectorAll('style, noscript, template, script:not([type="application/ld+json"])').forEach((el) => el.remove());
  if (address) {
    const base = page.createElement('base');
    base.href = address;
    page.head.prepend(base);
  }
  const reddit = readReddit(page);
  if (reddit) return reddit;

  const all = [...page.body.querySelectorAll('*')];
  all.forEach((el, i) => el.setAttribute('data-n', i));
  const { Readability } = await import('../vendor/readability-0.6.0.js');
  const look = (part) => {
    const copy = page.cloneNode(true);
    if (part) copy.body.replaceChildren(copy.querySelector(`[data-n="${part.dataset.n}"]`));
    const article = new Readability(copy, { charThreshold: 200, serializer: (el) => el }).parse();
    const content = article?.content ?? copy.createElement('div');
    return { ...article, content, size: size(content), el: all[longest(content)?.closest('[data-n]')?.dataset.n] };
  };
  let found = look();
  const about = {
    title: tidy(found.title || page.querySelector('meta[property="og:title"]')?.content || page.title || ''),
    by: tidy(found.byline || ''),
  };
  // A long text beside the main part, such as the rules of a forum, can look more like an article than what's in it.
  const [main, ...more] = page.querySelectorAll('main, [role=main]');
  if (main && !more.length && !main.contains(found.el)) {
    const inside = look(main);
    if (inside.size >= 200) found = inside;
  }
  let blocks = htmlToBlocks(found.content);
  if (letters(blocks) < 200) blocks = []; // too short to be an article
  const list = readList(listAround(found.el, page.body, found.size));
  if (letters(blocks) < letters(list) * 0.6) blocks = list;
  return { ...about, blocks: blocks.length ? blocks : htmlToBlocks(page.body) };
}

/** The element with the longest piece of text. */
function longest(root) {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  let best;
  while (walker.nextNode()) if (!best || walker.currentNode.length > best.length) best = walker.currentNode;
  return best?.parentElement;
}

// ---- Pages that are lists ---------------------------------------------------
//
// A stream of comments, a forum thread or a blog's front page has no article.
// Readability looks for one anyway and comes back with a single comment. So
// this checks whether what it found has others like it next to it.

/**
 * Climbs from an element up to `top`. Where an element has at least two others
 * like it next to it, and together they hold much more text than was `found`,
 * the page is a list. Returns the items of the widest one, or nothing.
 */
function listAround(el, top, found) {
  let list = [];
  for (; el && el !== top; el = el.parentElement) {
    const names = namesIn(el);
    const alike = [...el.parentElement.children].filter((other) => other === el || (other.localName === el.localName && overlap(names, namesIn(other)) >= 0.5));
    if (alike.length > 2 && found < alike.reduce((n, item) => n + size(item), 0) * 0.6) list = alike;
  }
  return list;
}

/** Things of one kind are built from the same parts, and those have the same class names. Names with a number in them belong to one item only. */
const namesIn = (el) => new Set([el, ...el.querySelectorAll('[class]')].flatMap((part) => [...part.classList].filter((name) => !/\d/.test(name))));
const overlap = (a, b) => {
  const both = [...a].filter((name) => b.has(name)).length;
  return a.size + b.size ? both / (a.size + b.size - both) : 1;
};

const LINE = [...BLOCK].join();
const GONE = '\uE000'; // stands where something was taken out, so that the lines and dots beside it can go as well
const AROUND_GONE = /(?:\s*[|·•–—-])*\s*\uE000[\s|·•–—\uE000-]*/g;

/** The text of every item, without the small things that most of them repeat: "reply", "share", "3 hours ago". */
function readList(items) {
  const short = (el) => {
    const s = text(el).toLowerCase();
    if (!s || s.length > 30 || el.matches('b, i, u, s, em, strong, cite, q, code, sup, sub, abbr, mark')) return null;
    return s.replace(/\b(?:\d[\d.,]*[a-z]{0,2}|an?|one|just now)\b/g, '#').replace(/\b(?:second|sec|minute|min|hour|hr|day|week|month|year)s?\b/g, 'time')
      .replace(/\b(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\b/g, 'month').replace(/s\b/g, '');
  };
  const count = new Map();
  for (const item of items) for (const s of new Set([...item.querySelectorAll('*')].map(short))) count.set(s, (count.get(s) ?? 0) + 1);
  count.delete(null);
  return items.flatMap((item) => {
    const copy = item.cloneNode(true);
    for (const el of copy.querySelectorAll('*')) {
      if (!copy.contains(el)) continue; // it went with the one around it
      const often = count.get(short(el)) >= Math.max(3, items.length / 2);
      const line = BLOCK.has(el.localName) ? el : el.parentElement.closest(LINE);
      if (often && !(size(line) > 200)) el.textContent = GONE; // in a longer text, it's part of a sentence
    }
    return htmlToBlocks(copy)
      .map((b) => ({ ...b, text: b.text.replace(AROUND_GONE, ' ').trim() }))
      .filter((b) => /[\p{L}\p{N}]/u.test(b.text));
  });
}

/**
 * Reddit's older design, old.reddit.com: posts and comments, each comment below
 * the name of who wrote it and, in a list, the post it is about.
 */
function readReddit(page) {
  const things = [...page.querySelectorAll('[role=main] .thing:is(.link, .comment):not(.promoted)')];
  if (!things.length) return null;
  const post = page.querySelector('.commentarea') && things[0]; // this is the page of one post
  const own = (thing, what) => [...thing.querySelectorAll(what)].find((el) => el.closest('.thing') === thing); // and not of a reply inside it
  const by = (thing) => text(own(thing, '.tagline .author')) || '[deleted]';
  let about = ''; // the post that the comment before this one is about
  const blocks = things.flatMap((thing) => {
    const title = text(own(thing, 'a.title')), body = own(thing, '.usertext-body');
    const words = body ? htmlToBlocks(body) : [];
    if (thing === post) return words;
    if (thing.matches('.link')) return [{ t: 'h', l: 2, text: title }, ...words];
    if (!words.length || /^\[(?:deleted|removed)\]$/.test(words[0].text)) return [];
    let depth = 0;
    for (let el = thing; (el = el.parentElement.closest('.thing')); ) depth++;
    const head = title && title !== about ? `${by(thing)}, on “${title}”` : by(thing);
    about = title;
    return [{ t: 'h', l: 2 + Math.min(depth, 3), text: head }, ...words];
  });
  return { title: post ? text(own(post, 'a.title')) : tidy(page.title), by: post ? by(post) : '', blocks };
}
