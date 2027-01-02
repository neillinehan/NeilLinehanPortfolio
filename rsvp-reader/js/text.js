// Plain text: tidying characters, decoding files, and finding paragraphs.
//
// Every importer produces the same thing, a list of blocks:
//   { t, text }  where t is 'p' a paragraph, 'li' a bulleted item, 'n' a numbered
//                item (its number is in the text), 'q' a quotation, or
//                'h' a heading, with its level in l, or
//                'x' something that only makes sense as a whole, such as a table.
//                The RSVP view shows its label instead, for example "[table]".

const LIGATURES = { 'ﬀ': 'ff', 'ﬁ': 'fi', 'ﬂ': 'fl', 'ﬃ': 'ffi', 'ﬄ': 'ffl', 'ﬅ': 'st', 'ﬆ': 'st' };

/** Letters of scripts that are written without spaces between the words. */
export const NO_SPACES = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}\p{Script=Lao}\p{Script=Khmer}\p{Script=Myanmar}]/u;

/** Removes invisible characters and runs of spaces. Line breaks are kept. */
export function tidy(s) {
  return s
    .replace(/[\u00AD\u200B\u2060\uFEFF\u0000-\u0008\u000E-\u001F]/g, '') // soft hyphens, zero-width marks
    .replace(/[ﬀ-ﬆ]/g, (c) => LIGATURES[c])
    .replace(/[^\S\n]+/g, ' ')
    .replace(/ ?\n ?/g, '\n')
    .trim();
}

/** Turns a file's bytes into text, whatever it was saved as. */
export function decode(buffer) {
  const b = new Uint8Array(buffer);
  if (b[0] === 0xFF && b[1] === 0xFE) return new TextDecoder('utf-16le').decode(b);
  if (b[0] === 0xFE && b[1] === 0xFF) return new TextDecoder('utf-16be').decode(b);
  try { return new TextDecoder('utf-8', { fatal: true }).decode(b); }
  catch { return new TextDecoder('windows-1252').decode(b); }
}

const CHAPTER = /^(?:chapter|book|part|volume|section|act|scene|canto)\b[\s.:]*(?:[\divxlc]+|one|two|three|four|five|six|seven|eight|nine|ten|the)\b/i;
const HEADING = /^(?:prologue|epilogue|introduction|preface|foreword|afterword|contents)\.?$|^[IVXLC]{1,7}\.?$/i;
export const capitals = (s) => /^[\p{L}\p{N}“"]/u.test(s) && /\p{Lu}{2}/u.test(s) && !/\p{Ll}/u.test(s) && !/[.,;:]$/.test(s);
function looksLikeHeading(s) {
  const [line, name, more] = s.split('\n');
  if (s.length > 80 || more !== undefined) return false;
  if (name !== undefined) return CHAPTER.test(line) && line.length <= 24; // "CHAPTER I." and its name on the next line
  return CHAPTER.test(s) || HEADING.test(s) || capitals(s);
}

/**
 * Finds the paragraphs in plain text.
 *
 * Some files put each paragraph on one long line. Others break every line at a
 * fixed width. The two are told apart by asking, at each line end, whether the
 * next word would still have fitted: if it would, someone broke the line there
 * on purpose; if not, it was only wrapped.
 */
export function plainToBlocks(raw) {
  const lines = raw.replace(/\r\n?|\u2028|\u2029/g, '\n').replace(/\f/g, '\n\n').split('\n').map((l) => l.trimEnd());
  const widths = lines.filter((l) => l.trim()).map((l) => l.length).sort((a, b) => a - b);
  const width = widths[Math.floor(widths.length * 0.97)] ?? 0;
  const middle = widths[Math.floor(widths.length / 2)] ?? 0;
  const wrapped = width >= 40 && width <= 120 && middle >= width * 0.5;
  const spaced = lines.some((l, i) => i > 0 && !l.trim() && lines[i - 1].trim());

  const blocks = [];
  let text = '', previous = '';
  const flush = () => {
    const s = tidy(text).replace(/(^|[\s“"‘'(—-])_([^_\n]+)_(?=$|[\s.,;:!?”"’')—-])/g, '$1$2'); // _italics_
    if (s) blocks.push(looksLikeHeading(s) ? { t: 'h', l: 2, text: s } : { t: 'p', text: s });
    text = '';
  };
  for (const line of lines) {
    if (!line.trim()) { flush(); previous = ''; continue; }
    if (previous) {
      const nextWord = line.trimStart().match(/^\S+/)[0].length;
      const fits = previous.length + 1 + nextWord <= width;
      const indented = /^(?:\s{2,}|\t)/.test(line) && !/^(?:\s{2,}|\t)/.test(previous);
      if (wrapped && !fits && !indented) text += /[^\s-]-$/.test(previous) ? '' : ' ';
      else if (spaced && !indented) text += '\n';
      else flush();
    }
    text += line.trimStart();
    previous = line;
  }
  flush();
  return blocks;
}

/** A name for text that has none: its first line, cut at a word. */
export function titleFrom(blocks) {
  const line = (blocks.find((b) => b.t === 'h') ?? blocks[0])?.text.split('\n')[0] ?? '';
  return line.length <= 70 ? line : line.slice(0, 70).replace(/\s+\S*$/, '') + '…';
}

/** Chapters: the given list, or the headings if there are enough to be useful. */
export function contents(blocks, given) {
  if (given?.length > 1) return given;
  const heads = blocks.flatMap((b, block) => (b.t === 'h' ? [{ title: b.text.replace(/\n/g, ' '), block, level: b.l ?? 2 }] : []));
  const levels = [...new Set(heads.map((h) => h.level))].sort((a, b) => a - b), count = (l) => heads.filter((h) => h.level === l).length;
  const main = Math.max(0, levels.findIndex((l) => count(l) > 2)); // above the chapters, there can be a title or the parts of a book
  const parts = levels.slice(0, main).some((l) => count(l) > 1) ? 1 : 0;
  const list = heads.filter((h) => h.level <= (levels[main + 1] ?? levels[main]))
    .map(({ title, block, level }) => ({ title, block, depth: level < levels[main] ? 0 : level === levels[main] ? parts : parts + 1 }));
  return list.length > 2 ? list : [];
}
