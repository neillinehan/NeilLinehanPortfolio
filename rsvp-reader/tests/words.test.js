import test from 'node:test';
import assert from 'node:assert/strict';
import { buildWords, wordText, wordAt, wordAfter, jump, lengthOf, progress, sectionsOf, sectionsAt, placeOf, findPlace, shownText, splitAtFocus } from '../js/words.js';

const doc = (...paragraphs) => buildWords(paragraphs.map((text) => ({ text })));
const all = (d) => Array.from({ length: d.n }, (_, i) => wordText(d, i));

test('splits on spaces and keeps punctuation with its word', () => {
  assert.deepEqual(all(doc('“Hello,” she said (quietly).')), ['“Hello,”', 'she', 'said', '(quietly).']);
});

test('a dash with no spaces joins two words; a dash between years does not', () => {
  assert.deepEqual(all(doc('Wait—what? He stopped...then ran--fast.')), ['Wait—', 'what?', 'He', 'stopped...', 'then', 'ran--', 'fast.']);
  assert.deepEqual(all(doc('the 1914–1918 war')), ['the', '1914–1918', 'war']);
});

test('lone punctuation never flashes by itself', () => {
  assert.deepEqual(all(doc('This — that & those')), ['This —', 'that &', 'those']);
  assert.deepEqual(all(doc('the end ’) and')), ['the', 'end ’)', 'and']);
  assert.deepEqual(all(doc('— Albert Einstein')), ['— Albert', 'Einstein']);
  assert.deepEqual(all(doc('One.', '* * *', 'Two.')), ['One.', '* * *', 'Two.']);
});

test('long compounds are shown in parts, ordinary ones whole', () => {
  assert.deepEqual(all(doc('a well-known government-sponsored plan')), ['a', 'well-known', 'government-', 'sponsored', 'plan']);
});

test('web addresses stay whole and are shown as the site name', () => {
  const d = doc('See https://www.example.com/a/very-long/path?x=1 now');
  assert.deepEqual(all(d), ['See', 'https://www.example.com/a/very-long/path?x=1', 'now']);
  assert.equal(shownText(wordText(d, 1)), 'example.com/…');
  assert.equal(shownText('and/or'), 'and/or');
});

test('text without spaces is still split into words', () => {
  const d = doc('我喜欢阅读书籍。');
  assert.ok(d.n >= 3 && d.n <= 6, `got ${all(d).join('|')}`);
  assert.equal(all(d).join(''), '我喜欢阅读书籍。');
});

test('weights average exactly one, so the speed shown is the real speed', () => {
  const d = doc('A short one. Then, a considerably longer sentence follows; it has clauses.', 'End.');
  const sum = d.weight.reduce((a, b) => a + b, 0);
  assert.ok(Math.abs(sum / d.n - 1) < 1e-6);
  assert.ok(Math.abs(lengthOf(d) - d.n) < 1e-6);
});

test('longer words, commas, sentence ends and paragraph ends each get more time', () => {
  const d = doc('cat elephants cat, cat. Cat cat', 'cat');
  const [plain, long, comma, stop, , para] = d.weight;
  assert.ok(plain < long && plain < comma && comma < stop && stop < para);
});

test('abbreviations and initials do not count as the end of a sentence', () => {
  const d = doc('Dr. Smith met J. R. Tolkien at 5 p.m. on Main St. near approx. five shops. Then he left.');
  const starts = [...d.stops].map((i) => wordText(d, i));
  assert.deepEqual(starts, ['Dr.', 'Then']);
});

test('jumping back goes to the start of the sentence, then to the one before', () => {
  const d = doc('One two three four five six. Seven eight nine ten eleven twelve. Last bit here now.');
  assert.equal(jump(d, 11, -1), 6);  // deep in sentence two -> its start
  assert.equal(jump(d, 7, -1), 0);   // just begun sentence two -> sentence one
  assert.equal(jump(d, 2, -1), 0);
  assert.equal(jump(d, 0, -1), 0);
  assert.equal(jump(d, 1, 1), 6);
  assert.equal(jump(d, 13, 1), d.n - 1); // nothing after the last sentence -> the end
});

test('very short sentences are crossed several at a time', () => {
  const d = doc('No. Yes. Why? Because. I said so. That is all there is to it.');
  const i = d.n - 1;
  assert.ok(i - jump(d, i, -1) >= 4);
  assert.ok(jump(d, 0, 1) >= 4);
});

test('a long sentence has places to land inside it', () => {
  const clause = 'the quick brown fox jumped over the lazy dog again, ';
  const d = doc(clause.repeat(6) + 'and stopped.');
  const back = jump(d, 55, -1);
  assert.ok(55 - back <= 14, `went back ${55 - back} words`);
  assert.match(wordText(d, back - 1), /,$/);
  const none = doc(Array(200).fill('word').join(' ')); // no punctuation at all
  assert.ok(150 - jump(none, 150, -1) <= 28);
});

test('repeated jumps cover the whole text in both directions', () => {
  const d = doc('One two three. Four five six seven eight. Nine.', 'Ten eleven twelve thirteen fourteen. Fifteen.');
  let i = d.n - 1, steps = 0;
  while (i > 0) { const j = jump(d, i, -1); assert.ok(j < i); i = j; assert.ok(++steps < 20); }
  while (i < d.n - 1) { const j = jump(d, i, 1); assert.ok(j > i); i = j; assert.ok(++steps < 40); }
});

test('finds the word at a tapped character, including in gaps', () => {
  const d = doc('Alpha beta gamma', 'Delta epsilon');
  assert.equal(wordText(d, wordAt(d, 0, 0)), 'Alpha');
  assert.equal(wordText(d, wordAt(d, 0, 7)), 'beta');
  assert.equal(wordText(d, wordAt(d, 0, 16)), 'gamma');
  assert.equal(wordText(d, wordAt(d, 1, 0)), 'Delta');
  assert.equal(wordText(d, wordAt(d, 1, 999)), 'epsilon');
});

test('the focus letter sits left of the middle and skips punctuation', () => {
  assert.deepEqual(splitAtFocus('a'), ['', 'a', '']);
  assert.deepEqual(splitAtFocus('the'), ['t', 'h', 'e']);
  assert.deepEqual(splitAtFocus('“reading,”'), ['“re', 'a', 'ding,”']);
  assert.deepEqual(splitAtFocus('comprehension'), ['com', 'p', 'rehension']);
  assert.deepEqual(splitAtFocus('cafe\u0301s'), ['c', 'a', 'fe\u0301s']);
  assert.equal(splitAtFocus('* * *').join(''), '* * *');
});

test('the focus letter is never a hyphen, an apostrophe or a period', () => {
  assert.deepEqual(splitAtFocus('neo-colonial'), ['neo-', 'c', 'olonial']);
  assert.deepEqual(splitAtFocus('I’ve'), ['I’', 'v', 'e']);
  assert.deepEqual(splitAtFocus('“U.S.”'), ['“U.', 'S', '.”']);
  assert.deepEqual(splitAtFocus('1,000'), ['1,', '0', '00']);
  for (const word of ['x-ray', 'I’m', 'e.g.', 'he/she', 'a.m.,', 'pre–war', 'co-op', 'self-made', '(re)think', '3.5%', 'post-war,', 'semi-colonial', 'e-mail', 'O’Brien', '24/7', '¿qué?', 'l’État']) {
    const parts = splitAtFocus(word);
    assert.match(parts[1], /[\p{L}\p{N}]/u, word);
    assert.equal(parts.join(''), word);
  }
});

test('an empty document does not crash', () => {
  const d = doc();
  assert.equal(d.n, 0);
  assert.equal(lengthOf(d), 0);
});

test('a table or a chart is one stop, shown by its label', () => {
  const d = buildWords([{ text: 'Before it.' }, { t: 'x', label: '[table]', text: 'City · Omaha\nState · Nebraska' }, { text: 'After it.' }]);
  assert.deepEqual(all(d), ['Before', 'it.', '[table]', 'After', 'it.']);
  assert.equal(wordAt(d, 1, 14), 2);
});

test('a list of numbered sources passes in one flash', () => {
  assert.deepEqual(all(doc('networks [22, 21] and [3–5]. See [7] or a[1, 2].')), ['networks', '[22, 21]', 'and', '[3–5].', 'See', '[7]', 'or', 'a[1, 2].']);
});

test('progress goes by time, from 0 at the first word to 1 at the last', () => {
  const d = buildWords([{ t: 'p', text: 'One two three. Extraordinarily complicated considerations followed.' }, { t: 'p', text: 'The end.' }]);
  assert.equal(progress(d, 0), 0);
  assert.equal(progress(d, d.n - 1), 1);
  assert.ok(progress(d, 3) < 3 / (d.n - 1), 'short words take less than their share');
  assert.equal(progress(buildWords([{ t: 'p', text: 'One' }]), 0), 1);
  for (let i = 0; i < d.n; i++) assert.equal(wordAfter(d, d.before[i]), i);
  assert.equal(wordAfter(d, -5), 0);
  assert.equal(wordAfter(d, 1e9), d.n - 1);
});

test('a page that has not been read yet counts for the words it is thought to hold', () => {
  const real = [{ t: 'p', page: 0, text: 'One two three four.' }, { t: 'p', page: 2, text: 'Five six seven eight.' }];
  const d = buildWords([real[0], { t: 'x', label: 'Page 2', text: 'Page 2 is a picture.', page: 1, waiting: 300 }, real[1]]);
  assert.equal(d.n, 9);
  assert.equal(d.weight[4], 300);
  assert.ok(Math.abs(lengthOf(d) - 308) < 1e-4);
  const plain = buildWords(real);
  for (const [i, k] of [[0, 0], [3, 3], [5, 4], [8, 7]]) assert.ok(Math.abs(d.weight[i] - plain.weight[k]) < 1e-5, 'the other words keep their time');
  assert.equal(buildWords([{ t: 'x', label: 'Page 1', text: 'Page 1 is a picture.', page: 0, waiting: 250 }]).weight[0], 250);
});

test('a section ends where the next one of its level or above begins', () => {
  const d = buildWords(['Cover.', 'Part one', 'Chapter one', 'Some words here.', 'Chapter two', 'More words.', 'Part two', 'The last words.'].map((text) => ({ t: 'p', text })));
  const s = sectionsOf(d, [{ title: 'I', block: 1, depth: 0 }, { title: '1', block: 2, depth: 1 }, { title: '2', block: 4, depth: 1 }, { title: 'II', block: 6, depth: 0 }]);
  assert.deepEqual(s.map(({ title, from, to }) => [title, from, to]), [['I', 1, 12], ['1', 3, 8], ['2', 8, 12], ['II', 12, 17]]);
  assert.deepEqual(sectionsAt(s, 0), []);
  assert.deepEqual(sectionsAt(s, 9).map((e) => e.title), ['I', '2']);
  assert.deepEqual(sectionsAt(s, 16).map((e) => e.title), ['II']);
});

// A scan grows while it's being read. Your place must stay on the same word.
const page = (n, text, t = 'p') => ({ t, page: n, text }), unreadPage = (n) => ({ t: 'x', label: `Page ${n + 1}`, text: `Page ${n + 1} is a picture.`, page: n, waiting: 250 });
const at = (d, word) => Array.from({ length: d.n }, (_, i) => i).find((i) => wordText(d, i) === word);

test('a place is found again after pages before it have been read', () => {
  const before = buildWords([page(0, 'The cover'), unreadPage(1), page(2, 'The third page begins here and it says something worth finding again.'), page(2, 'Another paragraph.')]);
  const after = buildWords([page(0, 'The cover'), page(1, 'Now there is a second page.'), page(1, 'It has two paragraphs.'), page(2, 'The third page begins here and it says something worth finding again.'), page(2, 'Another paragraph.')]);
  const place = placeOf(before, at(before, 'something'));
  assert.equal(wordText(after, findPlace(after, place)), 'something');
  assert.equal(findPlace(before, place), at(before, 'something'), 'and in the same version too');
});

test('a place is found again when its paragraph has been joined to the page before', () => {
  const before = buildWords([unreadPage(4), page(5, 'goes on over the page, and ends with a few more words to fill it up.')]);
  const after = buildWords([page(4, 'A long sentence that goes on over the page, and ends with a few more words to fill it up.')]);
  assert.equal(wordText(after, findPlace(after, placeOf(before, at(before, 'ends')))), 'ends');
});

test('from a page that had not been read, you go on where the text before it stopped', () => {
  const before = buildWords([page(0, 'This is a sentence that was cut in the middle of a hyphen-'), unreadPage(1), page(2, 'The third page.')]);
  const place = placeOf(before, before.first[1]);
  assert.equal(findPlace(before, place), before.first[1], 'nothing has been read yet');
  const after = buildWords([page(0, 'This is a sentence that was cut in the middle of a hyphenated word, and so on.'), page(2, 'The third page.')]);
  assert.equal(wordText(after, findPlace(after, place)), 'hyphenated');
  const apart = buildWords([page(0, 'This is a sentence that was cut in the middle of a hyphen-'), page(1, 'Something else.'), page(2, 'The third page.')]);
  assert.equal(wordText(apart, findPlace(apart, { ...place, after: '' })), 'Something');
  const empty = buildWords([page(0, 'Changed altogether.'), page(2, 'The third page.')]);
  assert.equal(wordText(empty, findPlace(empty, place)), 'The', 'it held no words at all: on to the next page');
});

test('a place in a text without pages is just a place', () => {
  const d = buildWords([{ t: 'p', text: 'One two three.' }]);
  assert.deepEqual(placeOf(d, 1), { block: 0, offset: 4 });
  assert.equal(findPlace(d, { block: 0, offset: 4 }), 1);
  assert.equal(findPlace(d, { block: 9, offset: 4 }), 1);
});
