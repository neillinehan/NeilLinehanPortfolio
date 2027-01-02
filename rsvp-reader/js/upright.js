// Finds out how the picture of a page has to be turned before it can be read: scans
// are often a little crooked, and some lie on their side or stand on their head.
//
// The letters show it. A letter's nearest neighbor is the next letter in its line, so
// that tells which way the lines run. And most letters end exactly at the line they
// stand on, while their tops are at two heights, as in "no" and "hd". So the side on
// which they line up best is where their feet are.
//
// Nothing here touches the screen, so all of it can be tested with Node.

import { threshold } from './columns.js';

// In dots, in a picture with about 120 dots per inch.
const SMALL = 5, LARGE = 150; // letters are between these, or words if the letters run together
const REACH = 40;             // how far to look for a neighbor

const MOST = 6; // how far a page is expected to lean to either side, in degrees

/** The dark spots that could be letters: { left, top, right, bottom } lists, and how many say that their line runs across the page, or down. */
function findSpots({ pixels, width, height }) {
  const ink = threshold(pixels), spot = new Int32Array(pixels.length), same = [0]; // spots that turned out to be one point to the other
  const first = (a) => { while (same[a] !== a) a = same[a] = same[same[a]]; return a; };
  const join = (a, b) => { a = first(a); b = first(b); if (a < b) same[b] = a; else same[a] = b; };
  for (let y = 0, i = 0; y < height; y++) {
    for (let x = 0; x < width; x++, i++) {
      if (pixels[i] > ink) continue;
      const before = x ? spot[i - 1] : 0, above = y ? spot[i - width] : 0, a = y && x ? spot[i - width - 1] : 0, b = y && x + 1 < width ? spot[i - width + 1] : 0;
      const mine = before || above || a || b;
      if (!mine) { spot[i] = same.length; same.push(same.length); continue; }
      spot[i] = mine;
      if (b && b !== mine && !above) join(mine, b); // the others have met already
      if (above && above !== mine) join(mine, above);
    }
  }
  const box = new Map();
  for (let y = 0, i = 0; y < height; y++) {
    for (let x = 0; x < width; x++, i++) {
      if (!spot[i]) continue;
      const k = first(spot[i]), b = box.get(k);
      if (!b) box.set(k, [x, y, x, y]);
      else { if (x < b[0]) b[0] = x; if (x > b[2]) b[2] = x; b[3] = y; }
    }
  }
  const spots = [...box.values()].filter(([l, t, r, b]) => Math.max(r - l, b - t) >= SMALL && Math.max(r - l, b - t) <= LARGE);
  const toInk = (x, y, dx, dy) => { // how many dots from here to the next dark one
    for (let n = 1; n <= REACH; n++) {
      const u = x + n * dx, v = y + n * dy;
      if (u >= width || v >= height) break;
      if (spot[v * width + u]) return n;
    }
    return Infinity;
  };
  let across = 0, down = 0;
  for (const [l, t, r, b] of spots) {
    const beside = toInk(r, (t + b) >> 1, 1, 0), below = toInk((l + r) >> 1, b, 0, 1);
    if (beside < below) across++; else if (below < beside) down++;
  }
  return { spots, across, down };
}

/** How well these ends line up: the share of them that are at the same height as others, if the lines lean by this much. */
function aligned(ends, lean) {
  const slope = Math.tan(lean * Math.PI / 180), count = new Map();
  for (const [along, at] of ends) { const h = Math.round(at - along * slope); count.set(h, (count.get(h) ?? 0) + 1); }
  let sum = 0;
  for (const [h, n] of count) sum += n * (n + (count.get(h + 1) ?? 0));
  return sum / ends.length;
}

/**
 * How a picture { pixels, width, height } has to be turned, clockwise. `turns` are quarters of a circle in degrees: the one
 * that's most likely right, and if that isn't certain, what to try next. `lean` is how many degrees more it takes. The
 * picture should have about 120 dots per inch.
 */
export function upright(picture) {
  const { spots, across, down } = findSpots(picture);
  if (spots.length < 60) return { turns: [0], lean: 0 }; // not enough to tell
  const sideways = down > across * 2;
  const [low, high] = sideways // where the letters end, on both sides of their line, as [how far along the line, how far across it]
    ? [spots.map(([l, t, , b]) => [(t + b) / 2, l]), spots.map(([, t, r, b]) => [(t + b) / 2, r])]
    : [spots.map(([l, , r, b]) => [(l + r) / 2, b]), spots.map(([l, t, r]) => [(l + r) / 2, t])];
  let lean = 0, most = (aligned(low, 0) + aligned(high, 0)) * 1.03; // a page that is straight enough stays as it is
  for (const [reach, step] of [[MOST, 0.5], [0.4, 0.1]]) {
    const middle = lean;
    for (let d = -reach; d <= reach + 0.01; d += step) {
      const well = aligned(low, middle + d) + aligned(high, middle + d);
      if (well > most) { most = well; lean = middle + d; }
    }
  }
  const feet = aligned(low, lean) / aligned(high, lean); // in ordinary text about 1.5, or 1 / 1.5 if it's the other way round. Figures have no feet
  return {
    turns: sideways ? [...(feet > 1 ? [270, 90] : [90, 270]), 0] : feet < 0.85 ? [180, 0] : feet < 1.05 ? [0, 180] : [0],
    lean: Math.round((sideways ? lean : -lean) * 10) / 10 || 0,
  };
}
