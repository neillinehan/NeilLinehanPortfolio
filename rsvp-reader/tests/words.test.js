import test from 'node:test';
import assert from 'node:assert/strict';
import { buildWords, wordText, wordAt, jump, minutesLeft, shownText, splitAtFocus } from '../js/words.js';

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
  assert.ok(Math.abs(minutesLeft(d, 0, 300) - d.n / 300) < 1e-9);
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

test('an empty document does not crash', () => {
  const d = doc();
  assert.equal(d.n, 0);
  assert.equal(minutesLeft(d, 0, 300), 0);
});

test('a table or a chart is one stop, shown by its label', () => {
  const d = buildWords([{ text: 'Before it.' }, { t: 'x', label: '[table]', text: 'City · Omaha\nState · Nebraska' }, { text: 'After it.' }]);
  assert.deepEqual(all(d), ['Before', 'it.', '[table]', 'After', 'it.']);
  assert.equal(wordAt(d, 1, 14), 2);
});

test('a list of numbered sources passes in one flash', () => {
  assert.deepEqual(all(doc('networks [22, 21] and [3–5]. See [7] or a[1, 2].')), ['networks', '[22, 21]', 'and', '[3–5].', 'See', '[7]', 'or', 'a[1, 2].']);
});
