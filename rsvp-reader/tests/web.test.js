// Opening links: which address is asked for, and which answer wins.

import test from 'node:test';
import assert from 'node:assert/strict';
import { cleanAddress, plainAddress, race } from '../js/web.js';

test('the parts of an address that track who shared it are cut', () => {
  assert.equal(cleanAddress('https://a.com/p?id=7&utm_source=x&fbclid=123#top'), 'https://a.com/p?id=7');
  assert.equal(cleanAddress('https://x.com/u/status/20?s=20&t=abc'), 'https://x.com/u/status/20');
  assert.equal(cleanAddress('https://someone.substack.com/p/a-post?r=ab12&utm_medium=web'), 'https://someone.substack.com/p/a-post');
  assert.equal(cleanAddress('https://a.com/video?t=90&s=1&r=2'), 'https://a.com/video?t=90&s=1&r=2');
});

test('the version of a page that is easier to read is asked for', () => {
  assert.equal(plainAddress('https://open.substack.com/pub/some-writer/p/a-post'), 'https://some-writer.substack.com/p/a-post');
  assert.equal(plainAddress('https://www.reddit.com/r/books/comments/abc/title/'), 'https://old.reddit.com/r/books/comments/abc/title/');
  assert.equal(plainAddress('https://old.reddit.com/r/books+history/comments/'), 'https://old.reddit.com/r/books+history/comments/');
  assert.equal(plainAddress('https://redd.it/abc'), 'https://old.reddit.com/comments/abc');
  assert.equal(plainAddress('https://www.reddit.com/r/books/s/AbC123'), 'https://www.reddit.com/r/books/s/AbC123'); // only the new site knows these
  assert.equal(plainAddress('https://notreddit.com/r/books/'), 'https://notreddit.com/r/books/');
});

const page = (name, letters) => ({ name, blocks: [{ t: 'p', text: 'x'.repeat(letters) }] });
/** A source that gives `answer` after some milliseconds, and notes that it was asked. */
const source = (asked, name, after, answer, more) => ({ slow: 40, ...more, read: () => {
  asked.push(name);
  return new Promise((done, fail) => setTimeout(() => (answer instanceof Error ? fail(answer) : done(answer && page(name, answer))), after));
} });

test('a good answer wins, and nobody else is asked', async () => {
  const asked = [];
  assert.equal((await race([source(asked, 'a', 5, 900), source(asked, 'b', 5, 900)])).name, 'a');
  assert.deepEqual(asked, ['a']);
});

test('the next one is asked as soon as one has nothing, or is slow', async () => {
  let asked = [];
  assert.equal((await race([source(asked, 'a', 5, 0), source(asked, 'b', 5, 900), source(asked, 'c', 5, 900)])).name, 'b');
  assert.deepEqual(asked, ['a', 'b']);
  asked = [];
  assert.equal((await race([source(asked, 'a', 500, 900), source(asked, 'b', 5, 900)])).name, 'b');
  asked = [];
  assert.equal((await race([source(asked, 'a', 70, 900), source(asked, 'b', 500, 900)])).name, 'a'); // slow, but still the first
  assert.deepEqual(asked, ['a', 'b']);
});

test('a short answer needs a second opinion, and the longer one wins', async () => {
  const asked = [];
  assert.equal((await race([source(asked, 'a', 5, 100), source(asked, 'b', 5, 300), source(asked, 'c', 5, 900)])).name, 'b');
  assert.deepEqual(asked, ['a', 'b']);
  assert.equal((await race([source([], 'a', 5, 100), source([], 'b', 5, 0)])).name, 'a');
  assert.equal((await race([source([], 'a', 5, 20, { sure: true }), source([], 'b', 5, 900)])).name, 'a'); // from the site itself, short is fine
});

test('when all have nothing, the answer is nothing; a final no is final', async () => {
  assert.equal(await race([source([], 'a', 5, 0), source([], 'b', 20, 0)]), undefined);
  assert.equal(await race([]), undefined);
  await assert.rejects(race([source([], 'a', 5, new Error('signed-in people only')), source([], 'b', 50, 900)]), /signed-in/);
});
