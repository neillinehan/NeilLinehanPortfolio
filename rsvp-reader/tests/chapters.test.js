import test from 'node:test';
import assert from 'node:assert/strict';
import { placeChapters, findPrinted } from '../js/chapters.js';

// ---- The list in the file ----

const blocks = [
  { t: 'h', text: 'The Long Road', page: 0, x: 50, y: 700 }, { t: 'p', text: 'Once there was a road.', page: 0, x: 50, y: 660 },
  { t: 'p', text: 'It went on and on.', page: 1, x: 50, y: 700 }, { t: 'h', text: '2. The Short Road', page: 1, x: 50, y: 400 }, { t: 'p', text: 'This one did not.', page: 1, x: 50, y: 360 },
  { t: 'p', text: 'And that was that.', page: 2, x: 50, y: 700 },
];
const at = (outline) => placeChapters(outline.map((e) => ({ x: 0, y: null, depth: 0, ...e })), blocks).map((c) => c.block);

test('a chapter begins at the heading that says the same', () => {
  assert.deepEqual(at([{ title: 'The long road', page: 0 }, { title: 'The Short Road', page: 1 }]), [0, 3]);
});

test('without such a heading, it begins at the spot that the list names, or at the top of the page', () => {
  assert.deepEqual(at([{ title: 'Elsewhere', page: 1, y: 410 }, { title: 'Nowhere', page: 2 }]), [3, 5]);
});

test('a list that only names the pages says nothing about chapters', () => {
  assert.deepEqual(at(['p. 1', 'p. 2', 'p. [3]', 'p. iv'].map((title, page) => ({ title, page: page % 3 }))), []);
  assert.deepEqual(at(['scan001.tif', 'scan002.tif', 'scan003.tif', 'scan004.tif'].map((title, page) => ({ title, page: page % 3 }))), []);
});

// ---- The list that is printed ----

const GAP = '\uE000';
const line = (text, left, y, right = text.includes(GAP) || /\.\d+$/.test(text) ? 400 : left + text.length * 5) => ({ text, left, right, y, size: 10 });
const list = (...rows) => ({ height: 800, lines: rows.map(([text, left = 50], k) => line(text, left, 700 - 14 * k)) });
/** A book: its contents page, and headings on the pages given, with some text after each. */
const book = (contents, heads) => {
  const all = [{ t: 'p', text: 'Contents', page: 0, x: 50, y: 700 }], end = Math.max(...heads.map(([, page]) => page));
  for (let page = 1; page <= end; page++) {
    for (const [text, on, t = 'h'] of heads) if (on === page) all.push({ t, text, page, x: 50, y: 600 });
    all.push({ t: 'p', text: `This is what stands on page ${page}, and it goes on for a while.`, page, x: 50, y: 500 });
  }
  return [[contents, ...Array.from({ length: end }, () => ({ height: 800, lines: [] }))], all];
};
const found = (contents, heads) => { const [pages, all] = book(contents, heads); return findPrinted(pages, all).map((c) => [c.title, all[c.block].page, c.depth]); };

test('the lines of a contents page are found in the text', () => {
  assert.deepEqual(found(list(['Contents'], ['The Start........1'], ['The Middle........5'], ['The Finish........9']), [['The Start', 2], ['THE MIDDLE', 6], ['The Finish', 10]]),
    [['The Start', 2, 0], ['The Middle', 6, 0], ['The Finish', 10, 0]]);
});

test('also if letters and numbers were misread', () => {
  assert.deepEqual(found(list(['CONTENTS.'], [`I. Of Seeming Wise,${GAP}I`], [`II. Of Studies, ....${GAP}₂`], [`III. Of Mysclf and Others,${GAP}$4`]), [['I. OF SEEMING WISE.', 20], ['11. OF STUDIES.', 23], ['III. OF MYSELF AND OTHERS.', 31, 'p']]),
    [['I. Of Seeming Wise', 20, 0], ['II. Of Studies', 23, 0], ['III. Of Mysclf and Others', 31, 0]]);
});

test('a title on two lines is one chapter', () => {
  assert.deepEqual(found(list(['Contents'], ['One Day of Sun........1'], ['Two Days of Rain and the Long'], ['Night that Followed........5', 70], ['Three Days of Snow........9']), [['One Day of Sun', 2], ['TWO DAYS OF RAIN AND THE LONG NIGHT THAT FOLLOWED', 6], ['Three Days of Snow', 10]]),
    [['One Day of Sun', 2, 0], ['Two Days of Rain and the Long Night that Followed', 6, 0], ['Three Days of Snow', 10, 0]]);
});

test('lines that are set in are parts of the one above', () => {
  assert.deepEqual(found(list(['Contents'], ['The Morning'], ['Waking Up........1', 70], ['Getting Dressed........4', 70], ['The Evening'], ['Coming Home........8', 70]), [['THE MORNING', 2], ['Waking Up', 2], ['Getting Dressed', 5], ['THE EVENING', 9], ['Coming Home', 9]]),
    [['The Morning', 2, 0], ['Waking Up', 2, 1], ['Getting Dressed', 5, 1], ['The Evening', 9, 0], ['Coming Home', 9, 1]]);
});

test('a chapter whose heading is missing is placed by its page number', () => {
  assert.deepEqual(found(list(['Contents'], ['First Things........1'], ['Second Things........4'], ['Something Unreadable........6'], ['Last Things........9']), [['First Things', 3], ['Second Things', 6], ['Last Things', 11]]),
    [['First Things', 3, 0], ['Second Things', 6, 0], ['Something Unreadable', 8, 0], ['Last Things', 11, 0]]);
});

test('of two headings that say the same, the one on the right page is taken', () => {
  assert.deepEqual(found(list(['Contents'], ['First Things........1'], ['Second Things........4'], ['Summary........6'], ['Last Things........9']), [['Summary', 2], ['First Things', 3], ['Second Things', 6], ['Summary', 7], ['Summary', 8], ['Last Things', 11]]).map(([t, page]) => [t, page]),
    [['First Things', 3], ['Second Things', 6], ['Summary', 8], ['Last Things', 11]]);
});

test('a page that lists chapters without saying so is found by its numbers', () => {
  const names = ['Rivers', 'Mountains', 'Forests', 'Deserts', 'Islands', 'Harbors', 'Villages'];
  assert.equal(found(list(...names.map((n, k) => [`${n} of the North........${k * 3 + 1}`])), names.map((n, k) => [`${n} of the North`, k * 3 + 2])).length, 7);
});

test('nothing is made up if there are no contents, or if they belong to something else', () => {
  assert.deepEqual(found(list(['A letter'], ['Dear Sir, I write to you........1']), [['One', 2], ['Two', 3]]), []);
  assert.deepEqual(found(list(['Contents'], ['Six eggs........6'], ['Two cups of flour........2'], ['One spoon of salt........1']), [['How to bake', 2], ['How to serve', 3]]), []);
});
