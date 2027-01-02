import test from 'node:test';
import assert from 'node:assert/strict';
import { upright } from '../js/upright.js';
import { drawText } from './pages.js';

const page = (more) => drawText({ width: 600, height: 800, columns: [[60, 540, 60, 740]], small: 8, ...more });

test('a straight page stays as it is', () => {
  assert.deepEqual(upright(page()), { turns: [0], lean: 0 });
});

test('a page that was scanned on its side or upside down is turned back', () => {
  // turned clockwise by 90 degrees, it takes another 270 to get it upright
  assert.equal(upright(page({ turned: 90 })).turns[0], 270);
  assert.equal(upright(page({ turned: 180 })).turns[0], 180);
  assert.equal(upright(page({ turned: 270 })).turns[0], 90);
});

test('a crooked page is straightened by as much as it leans', () => {
  for (const lean of [-3, -1, 1.5, 4]) {
    const found = upright(page({ lean }));
    assert.equal(found.turns[0], 0);
    assert.ok(Math.abs(found.lean + lean) <= 0.2, `leaned ${lean}, got ${found.lean}`);
  }
});

test('a page with next to nothing on it is left alone', () => {
  assert.deepEqual(upright(page({ columns: [[60, 200, 60, 90]] })), { turns: [0], lean: 0 });
  assert.deepEqual(upright({ pixels: new Uint8Array(600 * 800).fill(255), width: 600, height: 800 }), { turns: [0], lean: 0 });
});
