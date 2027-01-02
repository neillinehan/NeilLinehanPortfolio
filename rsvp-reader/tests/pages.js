// Makes pages for the tests: pages of a PDF, as pdf.js describes them, and pictures of pages, as a scanner would.

/** A scrap of text at a spot on the page. Every letter is half as wide as the text is large. */
export const scrap = (str, x, y, { size = 10, width = str.length * size / 2, bold = false } = {}) => ({ str, width, bold, transform: [size, 0, 0, size, x, y] });

/** Sets text in lines of up to `wide` letters, from the top of a page down. Returns the scraps, and how far down the last one is. */
export function typeset(paragraphs, { left = 50, top = 700, wide = 60, size = 10, lead = 12, indent = 15, bold, gap = 0 } = {}) {
  const scraps = [];
  let y = top;
  for (const text of paragraphs) {
    let line = '', x = left + indent;
    const put = () => { scraps.push(scrap(line, x, y, { size, bold })); y -= lead; line = ''; x = left; };
    for (const word of text.split(' ')) {
      if (line && (x - left) / (size / 2) + line.length + 1 + word.length > wide) put();
      line += (line ? ' ' : '') + word;
    }
    put();
    y -= gap;
  }
  return { scraps, y };
}

const SHAPES = [[0, 1], [0, 1], [0, 1.5], [0, 1], [0, 1.5], [0, 1], [0.45, 1], [0, 1], [0, 1.5], [0, 1]]; // how far letters reach below the line, and above it

/**
 * Draws something that looks like text from afar, and gives it as a picture { pixels, width, height }, one byte for each dot.
 * `columns` are [left, right, top, bottom], `small` is the height of a small letter, `lean` is in degrees. `turn(x, y)` may move each dot.
 */
export function drawText({ width, height, columns, small = 18, lead = small * 2.6, lean = 0, turned = 0, fewer }) {
  const pixels = new Uint8Array(width * height).fill(255), slope = Math.tan(lean * Math.PI / 180), stroke = Math.max(1, Math.round(small / 6));
  const fill = (x, y, w, h) => {
    for (let v = Math.round(y); v < y + h; v++) for (let u = Math.round(x); u < x + w; u++) {
      const at = Math.round(v + (u - width / 2) * slope);
      if (u >= 0 && u < width && at >= 0 && at < height) pixels[at * width + u] = 0;
    }
  };
  let k = 0;
  for (const [left, right, top, bottom] of columns) {
    let n = 0;
    for (let y = top + small * 1.6; y < bottom; y += lead, n++) {
      const end = fewer?.(n, left) ?? right;
      for (let x = left, letter = 0; x + small < end; letter++) {
        const [below, above] = SHAPES[(k++ * 7 + n) % SHAPES.length], h = small * (above + below), w = small * 0.7;
        fill(x, y - small * above, stroke, h);            // the left stroke
        fill(x + w - stroke, y - small, stroke, small);   // the right one
        fill(x, y - small, w, stroke);                    // and what joins them, as in an "n"
        x += w + stroke + (letter % 6 === 5 ? small * 0.6 : 0);
      }
    }
  }
  if (!turned) return { pixels, width, height };
  const [w, h] = turned % 180 ? [height, width] : [width, height], out = new Uint8Array(pixels.length);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { // (x, y) in the turned picture is this spot in the first one
    const [u, v] = turned === 90 ? [y, height - 1 - x] : turned === 180 ? [width - 1 - x, height - 1 - y] : [width - 1 - y, x];
    out[y * w + x] = pixels[v * width + u];
  }
  return { pixels: out, width: w, height: h };
}
