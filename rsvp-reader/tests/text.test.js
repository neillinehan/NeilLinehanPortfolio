import test from 'node:test';
import assert from 'node:assert/strict';
import { tidy, decode, plainToBlocks, titleFrom, contents } from '../js/text.js';
import { sortText } from '../js/open.js';
import { cleanAddress, readAddress } from '../js/web.js';

// Node has no browser workers. This stand-in runs the same program in place.
globalThis.Worker = class {
  constructor(url) {
    const inside = new Function('postMessage', `let onmessage; ${decodeURIComponent(url.slice(url.indexOf(',') + 1))}; return onmessage;`);
    const receive = inside((data) => this.onmessage({ data }));
    this.postMessage = (data) => receive({ data });
  }
};

const texts = (s) => plainToBlocks(s).map((b) => b.text);

test('invisible characters go, line breaks stay', () => {
  assert.equal(tidy('  soft\u00ADhyphen \u200Bno\u00A0break  \n  ﬁne  '), 'softhyphen no break\nfine');
});

test('reads the common ways text files are saved', () => {
  const bytes = (...b) => Uint8Array.from(b).buffer;
  assert.equal(decode(new TextEncoder().encode('naïve — “ok”').buffer), 'naïve — “ok”');
  assert.equal(decode(bytes(0x6E, 0x61, 0xEF, 0x76, 0x65, 0x20, 0x93, 0x6F, 0x6B, 0x94)), 'naïve “ok”');
  assert.equal(decode(bytes(0xFF, 0xFE, 0x68, 0, 0x69, 0)), 'hi');
});

test('joins lines that were only wrapped and keeps the ones broken on purpose', () => {
  const wrapped = 'This paragraph was broken at a fixed width by whatever program saved it,\nso its lines are nearly the same length and the next word never would\nhave fitted on the line above it.\n\nSecond paragraph, which is also wrapped at the very same width as before,\nand ends.';
  assert.deepEqual(texts(wrapped).map((t) => t.includes('\n')), [false, false]);
  assert.equal(texts('A long line here that sets the width of the whole file to about seventy chars\n\nRoses are red,\nViolets are blue.')[1], 'Roses are red,\nViolets are blue.');
});

test('one paragraph per line, with no blank lines between', () => {
  const long = 'word '.repeat(60).trim() + '.';
  assert.equal(texts(`${long}\n${long}\nShort one.`).length, 3);
});

test('finds chapter headings in plain text', () => {
  const blocks = plainToBlocks('CHAPTER I\n\nIt began there.\n\nChapter 2. The Road\n\nIt went on.\n\nEPILOGUE\n\nIt ended.');
  assert.deepEqual(blocks.filter((b) => b.t === 'h').map((b) => b.text), ['CHAPTER I', 'Chapter 2. The Road', 'EPILOGUE']);
  assert.equal(contents(blocks).length, 3);
  const heads = (s) => plainToBlocks(s).filter((b) => b.t === 'h').map((b) => b.text);
  assert.deepEqual(heads('CHAPTER I.\nDown the Rabbit-Hole\n\nAlice was beginning to get tired.\n\nV\n\nShe sat.'), ['CHAPTER I.\nDown the Rabbit-Hole', 'V']);
  assert.deepEqual(heads('*** START OF THE BOOK ***\n\nPart of me wondered.\nThe rest did not.\n\nI know.'), []);
});

test('names a text after its first line', () => {
  assert.equal(titleFrom(plainToBlocks('Hello there\nmore')), 'Hello there');
  assert.ok(titleFrom(plainToBlocks('word '.repeat(50))).length <= 71);
});

test('a shared link is opened; its few words become the title', () => {
  const s = sortText('Why cats purr https://example.com/cats?x=1.');
  assert.equal(s.address, 'https://example.com/cats?x=1');
  assert.equal(s.title, 'Why cats purr');
  assert.equal(sortText('example.com/page').address, 'https://example.com/page');
});

test('long text with a link in it is text', () => {
  const long = 'This is a long message that somebody wrote. '.repeat(10);
  assert.equal(sortText(`${long} https://example.com`).address, undefined);
  assert.equal(sortText('Just a few words.').address, undefined);
  assert.equal(sortText('Nice day... isn’t it').address, undefined);
});

test('a selection shared from Chrome loses the quotation marks and the link', () => {
  const words = 'the selected passage goes on for a while '.repeat(9).trim();
  const s = sortText(`"${words}"\n https://example.com/a#:~:text=the%20selected`);
  assert.equal(s.text, words);
  assert.equal(s.source, 'https://example.com/a');
});

test('tracking codes are removed from addresses, real parameters are not', () => {
  assert.equal(cleanAddress('https://a.com/p?id=7&utm_source=x&fbclid=123#top'), 'https://a.com/p?id=7');
  assert.equal(cleanAddress('https://x.com/u/status/20?s=20&t=abc'), 'https://x.com/u/status/20');
  assert.equal(cleanAddress('https://a.com/video?t=90&s=1'), 'https://a.com/video?t=90&s=1');
});

test('a Bluesky thread is read straight from Bluesky, without other people’s replies', async (t) => {
  const post = (did, text, replies = [], embed) => ({ post: { author: { did, handle: `${did}.example`, displayName: did === 'ann' ? 'Ann' : '' }, record: { text }, embed }, replies });
  const thread = post('ann', 'First post.\n\nSecond paragraph.', [
    post('bob', 'A reply by someone else.'),
    post('ann', 'It goes on here.', [], { record: { author: { handle: 'cy.example' }, value: { text: 'Quoted words.' } } }),
  ]);
  const asked = [];
  t.mock.method(globalThis, 'fetch', async (url) => { asked.push(new URL(url)); return new Response(JSON.stringify({ thread })); });
  const page = await readAddress('https://bsky.app/profile/ann.example/post/3abc');
  assert.deepEqual(page.blocks.map((b) => b.text), ['First post.', 'Second paragraph.', 'It goes on here.', 'cy.example: Quoted words.']);
  assert.equal(page.by, 'Ann');
  assert.deepEqual(asked.map((url) => url.hostname), ['public.api.bsky.app']);
  assert.equal(asked[0].searchParams.get('uri'), 'at://ann.example/app.bsky.feed.post/3abc');
});

test('posts meant only for people who are signed in stay that way', async (t) => {
  const thread = { post: { author: { did: 'ann', labels: [{ val: '!no-unauthenticated' }] }, record: { text: 'Private-ish.' } } };
  const asked = t.mock.method(globalThis, 'fetch', async () => new Response(JSON.stringify({ thread })));
  await assert.rejects(readAddress('https://bsky.app/profile/ann.example/post/3abc'), /signed in/);
  assert.equal(asked.mock.callCount(), 1); // no service is asked instead
});
