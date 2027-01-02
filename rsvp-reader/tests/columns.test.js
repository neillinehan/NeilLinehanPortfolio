import test from 'node:test';
import assert from 'node:assert/strict';
import { cutPage, threshold } from '../js/columns.js';
import { drawText } from './pages.js';

const cut = (more) => {
  const picture = drawText({ width: 1600, height: 2000, ...more });
  return cutPage({ left: 0, top: 0, ...picture }).pictures.map(({ left, top, width, height }) => ({ left, top, right: left + width, bottom: top + height }));
};

test('a page with one column stays whole', () => {
  assert.equal(cut({ columns: [[150, 1450, 150, 1850]] }).length, 1);
});

test('two columns are cut apart, the left one first', () => {
  const pieces = cut({ columns: [[150, 760, 150, 1850], [840, 1450, 150, 1850]] });
  assert.equal(pieces.length, 2);
  const [left, right] = pieces;
  assert.ok(left.right > 750 && left.right < 850 && right.left > 750 && right.left < 850, JSON.stringify(pieces));
});

test('a title above two columns and a note below them stay whole', () => {
  const pieces = cut({ columns: [[150, 1450, 100, 260], [150, 760, 380, 1500], [840, 1450, 380, 1500], [150, 1450, 1640, 1850]] });
  assert.equal(pieces.length, 4, JSON.stringify(pieces));
  const [title, left, right, note] = pieces;
  assert.ok(title.bottom > 225 && title.bottom < 390 && note.top > 1490 && note.top < 1650); // between the last line of one and the first of the next
  assert.ok(left.left < 200 && right.left > 750 && left.top === right.top);
});

test('three columns are read one after the other', () => {
  const pieces = cut({ columns: [[100, 520, 150, 1850], [590, 1010, 150, 1850], [1080, 1500, 150, 1850]] });
  assert.equal(pieces.length, 3, JSON.stringify(pieces));
  assert.deepEqual([...pieces].sort((a, b) => a.left - b.left), pieces);
});

test('the gaps in short lines do not make columns', () => {
  // as in a poem, or the cells of a table: little stands on the right, and it doesn't fill a column
  assert.equal(cut({ columns: [[150, 1450, 150, 1850]], fewer: (n) => 600 + (n * 137) % 500 }).length, 1);
});

test('the line between ink and paper is found on a gray page too', () => {
  const pixels = Uint8Array.from({ length: 1000 }, (_, i) => (i % 5 ? 170 : 60));
  const at = threshold(pixels);
  assert.ok(at >= 60 && at < 170);
  assert.equal(threshold(new Uint8Array(100).fill(255)) <= 200, true); // an empty page has no ink
});
