// Cuts the picture of a page into columns, so that each can be read by itself.
//
// The text recognizer (see scan-worker.js) is good at finding lines. But where two
// columns stand close together, or a quotation stands in a box beside the text, it
// often reads straight across both. So the empty strips between them are found first.
//
// Nothing here touches the screen, so all of it can be tested with Node.

// These are in cells. Five cells are as tall as the strokes of a small "n", whatever size the text is, so that a line takes up about 14.
const STROKE = 5;
const WIDE = 6;     // an empty strip narrower than this could be the spaces between words
const THIN = 2;     // where a long line sticks out into a strip, this much is enough
const SHORT = 30;   // a strip this tall may be part of a taller one
const TALL = 50;    // where there is text on both sides of it, it has to be this tall, or taller if it's narrow
const BRIDGE = 24;  // what may stand between two parts of a strip: a line or two
const COLUMN = 70;  // the narrowest column
const BOX = 30;     // the narrowest box beside a column
const APART = 25;   // a gap this wide ends a line
const ENOUGH = 400; // how many strips to look at; a grainy photograph can have thousands

/** The brightness that best tells ink from paper (Otsu's method). */
export function threshold(pixels) {
  const counts = new Float64Array(256);
  for (let i = 0; i < pixels.length; i++) counts[pixels[i]]++;
  let sum = 0;
  for (let v = 0; v < 256; v++) sum += v * counts[v];
  let dark = 0, sumDark = 0, most = 0, cut = 128;
  for (let v = 0; v < 255; v++) {
    dark += counts[v];
    sumDark += v * counts[v];
    const light = pixels.length - dark;
    if (!dark || !light) continue;
    const apart = dark * light * (sumDark / dark - (sum - sumDark) / light) ** 2;
    if (apart > most) { most = apart; cut = v; }
  }
  return Math.min(cut, 200); // on an empty page, the darkest thing is still paper
}

/**
 * How tall the upright strokes of i, m, n, r and u are, in pixels. They are all equally tall, so many
 * of the dark spots on a page have exactly that height. Returns 0 if no height stands out.
 */
export function strokeHeight({ pixels, width, height }, cut = threshold(pixels)) {
  const counts = new Uint32Array(80);
  for (let x = 0; x < width; x += 2) {
    for (let y = 0, i = x, run = 0; y <= height; y++, i += width) {
      if (y < height && pixels[i] <= cut) { run++; continue; }
      if (run < counts.length) counts[run]++;
      run = 0;
    }
  }
  const sum = (from) => counts[from] + counts[from + 1] + counts[from + 2], size = [];
  for (let h = 8; h <= 60; h++) { // anything shorter is the thickness of a level stroke, or dust
    // A photograph has dark spots of every height. What counts is how far one height stands out from those around it.
    size[h] = (sum(h - 1) - (sum(h - 5) + sum(h + 3)) / 2) * Math.sqrt(h);
  }
  const most = Math.max(...size.slice(8));
  return most < 300 ? 0 : size.findIndex((s, h) => s > most * 0.6 && !(size[h + 1] > s)); // the next one up would be the height of an "l"
}

/** Lays a grid over a picture and marks the cells that have ink in them. `unit` is the size of a cell in pixels. */
export function inkGrid(picture) {
  const { pixels, width, height } = picture, cut = threshold(pixels);
  const unit = Math.max(2, (strokeHeight(picture, cut) || picture.stroke || height / 160) / STROKE);
  const cols = Math.max(1, Math.floor(width / unit)), rows = Math.max(1, Math.floor(height / unit)), dots = new Uint16Array(cols * rows);
  const column = Uint16Array.from({ length: width }, (_, x) => Math.min(cols - 1, Math.floor(x / unit)));
  for (let y = 0, i = 0; y < height; y++) {
    const row = Math.min(rows - 1, Math.floor(y / unit)) * cols;
    for (let x = 0; x < width; x++, i++) if (pixels[i] <= cut) dots[row + column[x]]++;
  }
  const enough = Math.max(1, unit * unit * 0.1); // less than that is dust
  const ink = Uint8Array.from(dots, (n) => (n >= enough ? 1 : 0));
  eraseRules(ink, cols, rows);
  return { unit, cols, rows, ink };
}

/** Takes out upright lines, such as the one that old books draw between two columns. */
function eraseRules(ink, cols, rows) {
  for (let x = 0; x < cols; x++) {
    for (let y = 0, run = 0, alone = 0; y <= rows; y++) {
      const i = y * cols + x;
      if (y < rows && (ink[i] === 1 || x > 0 && ink[i - 1] === 2)) { // 2 means taken out already: a line can lean a little
        run++;
        if (ink[i - 3] !== 1 && ink[i + 3] !== 1) alone++;
        continue;
      }
      if (run > SHORT && alone > run * 0.9) for (let k = y - run; k < y; k++) if (ink[k * cols + x]) ink[k * cols + x] = 2;
      run = alone = 0;
    }
  }
  for (let i = 0; i < ink.length; i++) if (ink[i] === 2) ink[i] = 0;
}

/** For every cell: the nearest ink to the left and to the right of it, and where the line of text it belongs to ends. -1 if there is none. */
function findLines({ cols, rows, ink }) {
  const make = () => new Int16Array(cols * rows).fill(-1);
  const left = { near: make(), far: make() }, right = { near: make(), far: make() }, count = new Uint16Array(cols * rows); // the ink in the row so far
  for (let y = 0; y < rows; y++) {
    const row = y * cols;
    for (let x = 0, near = -1, far = -1, n = 0; x < cols; x++) {
      if (ink[row + x]) { if (near < 0 || x - near > APART) far = x; near = x; n++; }
      left.near[row + x] = near; left.far[row + x] = far; count[row + x] = n;
    }
    for (let x = cols - 1, near = -1, far = -1; x >= 0; x--) {
      if (ink[row + x]) { if (near < 0 || near - x > APART) far = x; near = x; }
      right.near[row + x] = near; right.far[row + x] = far;
    }
  }
  return { left, right, count };
}

/** Every empty strip that can't be made any taller or wider, except for the margins. The tallest come first. */
function findStrips({ cols, rows, ink }) {
  const strips = [], empty = new Uint16Array(cols); // how many cells from here up are empty
  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < cols; x++) empty[x] = ink[y * cols + x] ? 0 : empty[x] + 1;
    const open = []; // strips that may still get wider, each taller than the one before: [left, height]
    for (let x = 0; x <= cols; x++) {
      const height = x < cols ? empty[x] : 0;
      let left = x;
      while (open.length && open.at(-1)[1] > height) {
        const [start, tall] = open.pop();
        left = start;
        if (tall < SHORT || x - start < WIDE || start === 0 || x === cols) continue;
        let ends = y + 1 === rows;
        for (let k = start; k < x && !ends; k++) ends = ink[(y + 1) * cols + k] > 0;
        if (ends) strips.push({ left: start, right: x, top: y - tall + 1, bottom: y + 1 });
      }
      if (height && open.at(-1)?.[1] !== height) open.push([left, height]);
    }
  }
  return strips.sort((a, b) => (b.bottom - b.top) - (a.bottom - a.top)).slice(0, ENOUGH);
}

/**
 * Follows a strip down the page. `path` is where it runs in each row: in the middle, but around a line that
 * sticks out. `sides` says what stands on its left and on its right in each row: how near the ink comes, how far
 * the line goes, and how many cells of it are ink (or null if there's nothing). `both` lists the rows with ink on both sides.
 */
function follow({ cols, ink }, { left, right, count }, top, bottom, middle) {
  const path = [], sides = [[], []], both = [];
  let narrow = 0;
  for (let y = top; y < bottom; y++) {
    const row = y * cols;
    let at = path.at(-1) ?? middle, off = BRIDGE, room = 0;
    for (let x = Math.max(0, middle - BRIDGE); x < Math.min(cols, middle + BRIDGE); x++) {
      if (ink[row + x]) continue;
      const start = left.near[row + x] + 1, end = right.near[row + x] < 0 ? cols : right.near[row + x];
      const spot = Math.min(Math.max(middle, start + 1), end - 1);
      if (end - start >= THIN && Math.abs(spot - middle) < off) { at = spot; off = Math.abs(spot - middle); room = end - start; }
      x = end;
    }
    path.push(at);
    const l = left.near[row + at], ll = left.far[row + at], r = right.near[row + at], rr = right.far[row + at];
    sides[0].push(l < 0 || at - l > 2 * APART ? null : { near: at - l, far: at - ll, cells: count[row + l] - count[row + ll] + 1 });
    sides[1].push(r < 0 || r - at > 2 * APART ? null : { near: r - at, far: rr - at, cells: count[row + rr] - count[row + r] + 1 });
    if (sides[0].at(-1) && sides[1].at(-1)) { both.push(y); if (room < WIDE) narrow++; }
  }
  return { path, sides, both, narrow };
}

/** The value that this much of a list stays below. */
const share = (list, part) => list.sort((a, b) => a - b)[Math.floor(list.length * part)] ?? 0;
const filled = (rows) => rows.filter(Boolean);

/** How wide the text on one side is, not counting the few lines that reach farthest. */
const widthOf = (rows) => share(filled(rows).map((r) => r.far), 0.8) - share(filled(rows).map((r) => r.near), 0.2);

/** Whether what stands on one side fills it: most rows reach all the way across. The cells of a table don't. */
const fills = (rows) => widthOf(rows) >= COLUMN && share(filled(rows).map((r) => r.far - r.near), 0.5) >= widthOf(rows) * 0.7;

/** Whether it's text and not a picture: line after line, with little or nothing in between. */
function isText(rows) {
  const full = share(filled(rows).map((r) => r.cells), 0.8);
  let lines = 0, tall = 0;
  for (let k = 0, height = 0; k <= rows.length; k++) {
    if (rows[k]?.cells > full / 2) { height++; continue; }
    if (height > 2) { lines++; if (height > BRIDGE) tall++; }
    height = 0;
  }
  return lines >= 5 && tall < lines / 5;
}

/** The row nearest to this one, in the given direction, that runs between two lines of text and not through the middle of one. */
function betweenLines({ cols, rows, ink }, y, direction) {
  let best = y, least = Infinity;
  for (let k = 0; k < 12; k++) {
    const row = y + k * direction;
    if (row < 0 || row >= rows) break;
    let n = 0;
    for (let i = row * cols; i < (row + 1) * cols; i++) n += ink[i];
    if (n < least) { least = n; best = row; }
    if (!n) break;
  }
  return best;
}

/** The best place to cut a picture into a left and a right half: { top, bottom, path }, or null if it's all one column. */
export function findCut(grid) {
  const lines = findLines(grid), middle = (s) => (s.left + s.right) >> 1;
  const strips = findStrips(grid).filter((s) => {
    const { both } = follow(grid, lines, s.top, s.bottom, middle(s));
    return both.length > 10 && both.at(-1) - both[0] > 20; // there are at least two lines on either side of it
  });
  for (const strip of strips) {
    const whole = { ...strip };
    for (const s of strips) { // together with those above and below that line up with it
      if (s.left < strip.right && s.right > strip.left && s.top <= whole.bottom + BRIDGE && s.bottom >= whole.top - BRIDGE) {
        whole.top = Math.min(whole.top, s.top);
        whole.bottom = Math.max(whole.bottom, s.bottom);
      }
    }
    const tall = TALL + 8 * Math.max(0, 2 * WIDE - (strip.right - strip.left)); // the gaps between words can line up by chance
    for (const { top, bottom } of [whole, strip]) {
      const { path, sides, both, narrow } = follow(grid, lines, top, bottom, middle(strip));
      if (both.length < tall / 2 || both.at(-1) - both[0] < tall || narrow > both.length * 0.15) continue;
      const main = sides.filter(fills), text = sides.filter(isText);
      const box = text.length === 2 && main.length === 1 && Math.min(...sides.map(widthOf)) >= BOX; // short lines beside full ones
      if (main.length < 2 && !box || !text.length) continue;
      // It ends where a line that goes all the way across gets in its way. The tall letters of that line already stand beside it.
      const from = top ? betweenLines(grid, top, 1) : 0, to = bottom < grid.rows ? betweenLines(grid, bottom, -1) : bottom;
      return { top: from, bottom: to, path: path.slice(from - top, to - top) };
    }
  }
  return null;
}

/**
 * Cuts a picture { left, top, width, height, pixels } into pictures of its columns, in reading order: what stands
 * above two columns, the left one, the right one, and what stands below. In each, whatever belongs to its neighbors
 * is left white. `beside` collects the columns that stand side by side, as [pictures on the left, pictures on the right].
 */
export function cutPage(picture, beside = []) {
  const grid = inkGrid(picture), cut = findCut(grid);
  if (!cut) return { pictures: [picture], beside };
  const { width, height, pixels } = picture, { unit, rows } = grid;
  const top = Math.round(cut.top * unit), bottom = cut.bottom === rows ? height : Math.round(cut.bottom * unit);
  const edge = (y) => Math.round(cut.path[Math.min(cut.path.length - 1, Math.max(0, Math.floor(y / unit) - cut.top))] * unit);
  const piece = (from, to, start, end) => { // the rows from `from` up to `to`, and in row y the pixels from start(y) up to end(y)
    const ends = Array.from({ length: to - from }, (_, k) => [start(from + k), end(from + k)]);
    const left = ends.reduce((n, [a]) => Math.min(n, a), width), wide = ends.reduce((n, [, b]) => Math.max(n, b), 0) - left;
    const out = new Uint8Array(wide * ends.length).fill(255);
    ends.forEach(([a, b], k) => out.set(pixels.subarray((from + k) * width + a, (from + k) * width + b), k * wide + a - left));
    return cutPage({ left: picture.left + left, top: picture.top + from, width: wide, height: to - from, pixels: out, stroke: unit * STROKE }, beside).pictures;
  };
  const all = [() => 0, () => width];
  const above = cut.top > WIDE ? piece(0, top, ...all) : [];
  const pair = [piece(top, bottom, all[0], edge), piece(top, bottom, edge, all[1])];
  const below = rows - cut.bottom > WIDE ? piece(bottom, height, ...all) : [];
  beside.push(pair);
  return { pictures: [...above, ...pair.flat(), ...below], beside };
}
