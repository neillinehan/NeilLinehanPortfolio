import test from 'node:test';
import assert from 'node:assert/strict';
import { toLines, toLine, pagesToBlocks, pagesToText } from '../js/pdftext.js';
import { scrap, typeset } from './pages.js';

const A = 'The river had risen in the night and by the morning it had reached the lower road, where nobody had thought that it could ever come.';
const B = 'She took the boat out at first light, before the others were awake, and rowed along the wall until she came to the gate of the mill.';
const C = 'Nothing moved there. The wheel stood still, half under water, and a door was open that she had never once seen open in all those years.';

const text = (lines) => lines.map((l) => l.text);
const pages = (...list) => pagesToBlocks(list.map((scraps) => ({ height: 800, lines: toLines(scraps) })));
const kinds = (blocks) => blocks.map((b) => b.t);

// ---- Lines ----

test('scraps are joined into lines, with a space where there is a gap', () => {
  assert.deepEqual(text(toLines([scrap('The ri', 50, 700), scrap('ver had', 80, 700), scrap('risen.', 120, 700), scrap('Then it', 50, 688)])), ['The river had risen.', 'Then it']);
});

test('a footnote mark is left out, a raised or lowered number is kept', () => {
  const small = { size: 6 };
  assert.deepEqual(text(toLines([scrap('as he said.', 50, 700), scrap('12', 105, 704, small), scrap('She', 115, 700)])), ['as he said. She']);
  assert.deepEqual(text(toLines([scrap('x', 50, 700), scrap('2', 55, 704, small), scrap('and H', 62, 700), scrap('2', 87, 698, small), scrap('O', 90, 700)])), ['x² and H₂O']);
});

test('sideways text, such as a stamp in the margin, is left out', () => {
  assert.deepEqual(text(toLines([scrap('The river', 50, 700), { str: 'arXiv', width: 30, transform: [0, 10, -10, 0, 20, 300] }])), ['The river']);
});

test('a link that the file lists after everything else goes into the gap left for it', () => {
  assert.deepEqual(text(toLines([scrap('See the', 50, 700), scrap('for more.', 145, 700), scrap('Another line of text.', 50, 688), scrap('second part', 88, 700)])), ['See the second part for more.', 'Another line of text.']);
});

test('accents that were set apart from their letters are put on them, and ligatures are taken apart', () => {
  assert.deepEqual(text(toLines([scrap('f¨ur die ﬁnale Pr¨ufung', 50, 700)])), ['für die finale Prüfung']);
});

test('a page that runs from right to left is read that way', () => {
  // "peace to the world" in Hebrew, listed from the left edge, as some files do
  assert.deepEqual(text(toLines([scrap('עולם', 200, 700), scrap('שלום', 230, 700)])), ['שלום עולם']);
});

test('the words the recognizer found become a line, with the cells of a table kept apart', () => {
  const word = (text, left, right) => ({ text, left, right });
  const line = (...words) => toLine({ words, y: 100, left: words[0].left, right: words.at(-1).right, size: 10, thick: 0.2, trust: 90 }, 800);
  assert.equal(line(word('Rice', 50, 70), word('and', 73, 88), word('beans', 91, 115), word('4.50', 200, 220)).text, 'Rice and beans\uE0004.50');
  assert.equal(line(word('He', 50, 60), word('left.', 63, 83), word('She', 108, 123), word('stayed.', 126, 150)).text, 'He left. She stayed.'); // old books leave that much room after a sentence
  assert.equal(line(word('a', 50, 55)).y, 700); // counted from the bottom edge, like the rest
});

// ---- Paragraphs ----

test('an indented line begins a paragraph', () => {
  assert.deepEqual(pages(typeset([A, B, C]).scraps).map((b) => b.text), [A, B, C]);
});

test('so does one after a gap', () => {
  assert.deepEqual(pages(typeset([A, B, C], { indent: 0, gap: 12 }).scraps).map((b) => b.text), [A, B, C]);
});

test('a paragraph goes on across pages, without the page numbers and titles in between', () => {
  const long = [A, B, C].join(' ');
  const made = Array.from({ length: 6 }, (_, k) => {
    const { scraps } = typeset([k % 2 ? B : A, long], { top: 120 + 12 * 7 });
    return [scrap(`THE RIVER ${k + 11}`, 200, 760), ...scraps.filter((s) => s.transform[5] > 60), scrap(String(k + 11), 290, 30)];
  });
  const found = pages(...made);
  assert.ok(!found.some((b) => /THE RIVER|^\d+$/.test(b.text)), found.map((b) => b.text.slice(0, 30)).join(' | '));
  const cut = pages(typeset(['First part of a sentence that goes on for a good while and then'], { top: 300, indent: 0 }).scraps, typeset(['continues on the next page, where it also comes to its end.'], { indent: 0 }).scraps);
  assert.deepEqual(cut.map((b) => b.text), ['First part of a sentence that goes on for a good while and then continues on the next page, where it also comes to its end.']);
});

test('words split by the end of a line are put together, and others keep their hyphen', () => {
  const lines = (...list) => pages(list.map((s, k) => scrap(s, 50, 700 - 12 * k)))[0].text;
  assert.match(lines('they were waiting a long time for their readmis-', 'sion to the school that they had had to leave then'), /readmission to/);
  assert.match(lines('it was decided in a series of short and high-', 'level talks that took place in the spring of 1950'), /high-level talks/);
  assert.match(lines('the school gave them co-operation, and that co-', 'operation went on for as long as they needed it'), /that co-operation went/); // as elsewhere in the text
});

test('two columns are read one after the other', () => {
  const left = typeset([A, B], { wide: 36 }).scraps, right = typeset([C], { wide: 36, left: 300 }).scraps;
  assert.deepEqual(pages([...left, ...right]).map((b) => b.text), [A, B, C]);
});

// ---- Headings and tables ----

test('larger, bold, numbered and capital lines are headings', () => {
  const body = (top) => typeset([A, B, C], { top }).scraps;
  const found = pages([scrap('The Mill', 50, 740, { size: 18 }), ...body(700), scrap('What was found', 50, 560, { bold: true }), ...body(540), scrap('3.2 Results', 50, 400), ...body(380), scrap('THE END', 50, 240), ...body(220)]);
  assert.deepEqual(found.filter((b) => b.t === 'h').map((b) => [b.text, b.l]), [['The Mill', 1], ['What was found', 2], ['3.2 Results', 2], ['THE END', 2]]);
});

test('a numbered paragraph is not a heading', () => {
  assert.deepEqual(kinds(pages([scrap('2', 200, 700), ...typeset(['The Government says that these words must be read in the way in which they were meant then.'], { top: 680 }).scraps])).at(-1), 'p');
});

test('the rows of a table stay together and are shown as one', () => {
  const rows = [['Year', 'Rain', 'Snow'], ['1950', '12', '3'], ['1951', '14', '5'], ['1952', '9', '1']].flatMap((r, k) => r.map((s, n) => scrap(s, 50 + 120 * n, 500 - 12 * k)));
  const found = pages([...typeset([A, B], { top: 700 }).scraps, ...rows, ...typeset([C], { top: 400 }).scraps]);
  assert.deepEqual(kinds(found), ['p', 'p', 'x', 'p']);
  assert.equal(found[2].label, '[table]');
  assert.match(found[2].text, /^Year · Rain · Snow\n1950 · 12 · 3/);
});

// ---- Scans ----

/** A page as the recognizer gives it: each line { text, y, left, right, size, thick, trust }. Sizes are never quite the same. */
function scanned(scraps, more = () => ({})) {
  const lines = toLines(scraps).map((l, k) => ({ ...l, bold: undefined, size: l.size + [0, 0.3, -0.2, 0.1][k % 4], thick: 0.2, trust: 92, part: 0, ...more(l, k) }));
  return { height: 800, rough: true, lines };
}

test('on a scan, sizes that differ a little are taken as the same', () => {
  assert.deepEqual(pagesToBlocks([scanned(typeset([A, B, C]).scraps)]).map((b) => [b.t, b.text]), [['p', A], ['p', B], ['p', C]]);
});

test('what the recognizer made of dirt and photographs is left out', () => {
  const page = scanned(typeset([A, B]).scraps);
  page.lines.push({ text: 'ie Th', y: 300, left: 50, right: 400, size: 10, thick: 0.2, trust: 90, part: 0 }, { text: 'wa Pe ne', y: 250, left: 60, right: 100, size: 10, thick: 0.2, trust: 31, part: 0 });
  assert.deepEqual(pagesToBlocks([page]).map((b) => b.text), [A, B]);
});

test('a box beside the text comes after the paragraph it stands next to', () => {
  const page = scanned([...typeset([A, B], { wide: 40 }).scraps, ...typeset(['Nobody had thought of it.'], { left: 300, wide: 16, indent: 0 }).scraps], (l) => (l.left > 290 ? { box: 1, part: 1 } : {}));
  const found = pagesToBlocks([page]);
  assert.deepEqual(found.map((b) => b.t).sort(), ['p', 'p', 'q']);
  assert.equal(found.find((b) => b.t === 'q').text, 'Nobody had thought of it.');
  assert.deepEqual(found.filter((b) => b.t === 'p').map((b) => b.text), [A, B]);
});

test('titles along the top of a scan are left out, even when the number beside them was misread', () => {
  const numbers = ['15', 'I6', '$7', '18', '1g', '2o'];
  const made = numbers.map((n, k) => scanned([scrap('THE RIVER', 200, 760), scrap(n, 350, 760), ...typeset([k % 2 ? B : A, C]).scraps]));
  assert.ok(!pagesToBlocks(made).some((b) => b.text.includes('RIVER')));
});

test('pages that have not been read yet, or cannot be, hold a place in the text', () => {
  const found = pagesToBlocks([scanned(typeset([A]).scraps), { height: 800, waiting: true, words: 120 }, { height: 800, lines: [], failed: true }]);
  assert.deepEqual(found.map((b) => [b.t, b.waiting, b.label]), [['p', undefined, undefined], ['x', 120, 'Page 2'], ['x', undefined, '[picture]']]);
  assert.match(found[2].text, /couldn’t be read/);
});

// ---- Both at once ----

test('the list of chapters in the file is used if there is one', () => {
  const made = [0, 1, 2].map((k) => ({ height: 800, lines: toLines([scrap(`Part ${'ABC'[k]}`, 50, 740, { size: 16 }), ...typeset([A, B]).scraps]) }));
  const { blocks, toc } = pagesToText({ pages: made, outline: [{ title: 'Part A', page: 0, x: 0, y: null, depth: 0 }, { title: 'Part C', page: 2, x: 0, y: null, depth: 0 }] });
  assert.deepEqual(toc.map((e) => [e.title, blocks[e.block].text]), [['Part A', 'Part A'], ['Part C', 'Part C']]);
});
