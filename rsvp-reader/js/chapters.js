// Finds where the chapters of a PDF begin.
//
// Many PDFs carry a list of their chapters, the one that other readers show at the
// side. If there is none, there may be a printed page with the contents, and then
// each of its lines is looked for among the headings in the text. That works even if
// the page numbers on it, or a few of the letters, were misread.
//
// Nothing here touches the screen, so all of it can be tested with Node.

import { NO_SPACES } from './text.js';

const plain = (s) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
const median = (list) => [...list].sort((a, b) => a - b)[list.length >> 1];

// ---- The list in the file ---------------------------------------------------

const ONLY_A_NUMBER = /^[\W_]*(?:p(?:age|p|g)?|seite|scan|img|image|file)?[\W_]*(?:\d+|[ivxlcdm]+)[\W_]*(?:\.\w{2,4})?$/i;

/** Some files list every page, such as "p. 73" or "scan0073.tif". That says nothing about chapters. */
const listsPages = (outline) => outline.filter((e) => ONLY_A_NUMBER.test(e.title)).length > Math.max(3, outline.length * 0.6);

/**
 * Finds where the chapters in a PDF's own list begin: [{ title, page, x, y, depth }] becomes [{ title, block, depth }].
 * Many lists only name the page, or a spot near the heading. So a heading on that page that says the same comes first.
 */
export function placeChapters(outline, blocks) {
  if (listsPages(outline)) return [];
  return outline.flatMap(({ title, page, x, y, depth }) => {
    const on = blocks.flatMap((b, k) => (b.page === page ? [k] : [])), name = plain(title);
    const alike = (k) => { // from 0, nothing in common, to 1, the same
      const text = plain(blocks[k].text.slice(0, 300)), [short, long] = text.length < name.length ? [text, name] : [name, text];
      return short.length > 3 && long.includes(short) ? short.length / long.length : 0;
    };
    const best = (list, least) => list.filter((k) => alike(k) >= least).sort((a, b) => alike(b) - alike(a))[0];
    const away = (k) => { // how far below that spot the block begins; one in another column is further
      const fall = y - blocks[k].y;
      return fall < -4 ? Infinity : fall + (x && Math.abs(blocks[k].x - x) > 60 ? 100 : 0);
    };
    let block = best(on.filter((k) => blocks[k].t === 'h'), 0.5) ?? best(on, 0.7);
    if (block === undefined && y !== null) block = on.filter((k) => away(k) < Infinity).sort((a, b) => away(a) - away(b))[0];
    block ??= y === null && on.length ? on[0] : blocks.findIndex((b) => b.page > page);
    return block < 0 ? [] : [{ title, block, depth }];
  });
}

// ---- The list that is printed -----------------------------------------------

const TITLE = /^(?:(?:table of )?contents|inhalt(?:sverzeichnis)?|sommaire|table des mati[èe]res|[íi]ndice|contenido|sum[áa]rio|inhoud(?:sopgave)?|inneh[åa]ll|indhold|spis tre[śs]ci|содержание|оглавление|目\s*[录錄次]|차례|목차)[.:]?(?:\s*\(?cont(?:inue)?d\.?\)?)?$/i;
const GAP = '\uE000'; // see pdftext.js
const LEADERS = /[\s.,·•…_~*"'⁻₋\uE000–—-]*$/; // the dots between a title and its page number
const NUMBER = /^(.*?)((?:^|[\s.,·…_~*"'⁻₋\uE000–—-])+)([\d₀-₉]{1,4}|[ivxlc]{1,7}|[Il]{1,2})$/;
const WELL_APART = /\uE000|[.·…_~⁻₋]\s?[.·…_~⁻₋]|[-–—]\s?[-–—]/; // dots, or a wide gap
const NAMED = /(?:^|\s)(?:chapter|part|book|section|volume|act|scene|lecture|lesson|unit|appendix|kapitel|teil|chapitre|partie|cap[íi]tulo|parte)$/i; // the number in "Part I" is not a page
const NUMBERED = /^(?:\d{1,2}(?:\.\d{1,2})*|[A-Z](?:\.\d{1,2})+)\.?\s/; // "3.2 Results"
const BEGINS = /^(?:\d{1,3}(?:\.\d{1,2})*|[IVXLC]{1,7}|[A-Z])[.)]?\s/; // a number or letter that only the first line of an entry has
const GOES_ON = /(?:[,:&–-]|\b(?:and|or|of|the|an?|in|on|for|to|with|from|by|und|der|die|das|et|de|la|le|y)|[({[][^)}\]]*)$/i;
const SOONEST = 40; // the contents begin on one of the first pages
const LONGEST = 30; // and take up no more pages than this

/** Reads the first printed contents from a page on: { from, entries: [{ title, paged, number, left, size, column, page }] }. `paged` says whether there's a page number, `number` is that, if it's a readable one. */
function readContents(pages, start) {
  const entries = [];
  let from = -1;
  for (let k = start; k < pages.length && k < (from < 0 ? SOONEST : from + LONGEST); k++) {
    const isTitle = (l) => l.text.split(GAP).some((s) => TITLE.test(s.trim())), all = pages[k].lines ?? [];
    const at = all.findIndex(isTitle), titled = at >= 0, lines = all.filter((l, i) => i > (from < 0 ? at : -1) && !isTitle(l)).map((l) => ({ ...l }));
    for (const n of lines.filter((l) => /^[\s.·…_~⁻₋-]*(?:\d{1,4}|[ivxlc]{1,7})$/.test(l.text))) { // a page number that stands apart from its title
      const beside = lines.filter((l) => l !== n && l.text && l.right < n.left && Math.abs(l.y - n.y) < l.size * 0.6).sort((a, b) => b.right - a.right)[0];
      if (!beside) continue;
      if (!NUMBER.test(beside.text)) Object.assign(beside, { text: beside.text + GAP + n.text, right: n.right });
      n.text = '';
    }
    const edges = lines.flatMap(({ text, right }) => (WELL_APART.test(text.match(NUMBER)?.[2] ?? '') ? [right] : [])); // where the page numbers end
    let column = 0, last;
    const found = lines.flatMap(({ text, left, right, size, y }) => {
      let [, name, space, number] = text.match(NUMBER) ?? [];
      const atEdge = edges.some((e) => Math.abs(e - right) < size), cells = text.split(GAP);
      if (number === undefined && atEdge && cells.length > 1 && cells.at(-1).length < 6) [name, space, number] = [cells.slice(0, -1).join(GAP), GAP, '?']; // misread, such as "$7"
      const paged = number !== undefined && !NAMED.test(name) && (WELL_APART.test(space) || atEdge);
      const title = (paged ? name : text).replace(LEADERS, '').replaceAll(GAP, ' ').trim();
      if (!/\p{L}{2}/u.test(title) || title.length > 160) return [];
      if (last && (y > last.y + size || right < last.left || left > last.right)) column++;
      last = { y, left, right };
      return [{ title, paged, number: paged && /^\d+$/.test(number) ? +number : undefined, left, size, column: `${k} ${column}`, page: k, y }];
    });
    const numbers = found.filter((e) => e.number !== undefined).map((e) => e.number), rising = numbers.filter((n, i) => n >= (numbers[i - 1] ?? 0)).length;
    if (from < 0) { // does it begin here? Then the page says so, or nearly every line ends with a number, and those only go up
      if (!titled && !(numbers.length > 5 && numbers.length > found.length * 0.6 && rising > numbers.length * 0.85)) continue;
      from = k;
    } else if (!titled && found.filter((e) => e.paged || NUMBERED.test(e.title)).length < Math.max(3, found.length * 0.4)) break; // it's over
    entries.push(...found);
  }
  const end = entries.findLastIndex((e) => e.paged) + 1; // the lines after that are something else, if most of those before it have a page number
  return { from, entries: entries.length > end + 3 && entries.slice(0, end).filter((e) => e.paged).length > end * 0.4 ? entries.slice(0, end) : entries };
}

/** Puts two lines of a title together. */
const join = (a, b) => (/\p{Ll}-$/u.test(a) && /^\p{Ll}/u.test(b) ? a.slice(0, -1) + b : `${a} ${b}`);

/** The pairs of letters in a text. If one occurs again, it gets a number, so that "banana" has "an" and "an2". */
function pairsOf(text) {
  const times = new Map(), out = [];
  for (let i = 1; i < text.length; i++) {
    const p = text.slice(i - 1, i + 1), n = (times.get(p) ?? 0) + 1;
    times.set(p, n);
    out.push(n > 1 ? p + n : p);
  }
  return out;
}

/** What may be a heading, with an index of the pairs of letters, which makes it quick to find those that are like a title. One that stands on two lines can be two blocks. */
function indexHeads(blocks) {
  const heads = [], index = new Map();
  const add = (first, until, text) => {
    const name = plain(text);
    for (const p of pairsOf(name)) index.has(p) ? index.get(p).push(heads.length) : index.set(p, [heads.length]);
    heads.push({ first, until, page: blocks[first].page, y: blocks[first].y, length: name.length, sure: blocks[until].t === 'h' });
  };
  blocks.forEach((b, k) => {
    const next = blocks[k + 1];
    if (b.waiting || b.t === 'x' || b.text.length > 200) return;
    add(k, k, b.text);
    if (next?.t === 'h' && next.page === b.page && (b.t === 'h' || b.text.length < 30)) add(k, k + 1, b.text + next.text);
  });
  return { heads, index };
}

/** How much each heading has in common with a title, from 0 to 1. Words that only one of them has count little, as long as it isn't more than half. */
function likeness(title, { heads, index }) {
  const name = plain(title), common = new Uint16Array(heads.length), out = new Map();
  for (const p of pairsOf(name)) for (const h of index.get(p) ?? []) common[h]++;
  heads.forEach(({ length, sure }, h) => {
    const short = Math.min(length, name.length), long = Math.max(length, name.length), part = common[h] / (short - 1);
    if (part > 0.72 && short > long * 0.4 && (short > 4 || short === long || NO_SPACES.test(title))) out.set(h, part * (0.8 + 0.2 * short / long) * (sure ? 1 : 0.9));
  });
  return out;
}

/** Of all the ways to match the lines of the contents to headings that come in the same order, finds the one with the most in common. */
function matchInOrder(options, { heads }, count) {
  const best = []; // best[i] is the best way to end with one of the blocks that i stands for (a "Fenwick tree")
  const upTo = (i) => { let b; for (; i > 0; i -= i & -i) if (best[i] && !(b?.sum >= best[i].sum)) b = best[i]; return b; };
  const size = Math.max(0, ...heads.map((h) => h.until)) + 2, byStart = Map.groupBy(options, (o) => o.from), byEnd = Map.groupBy(options, (o) => o.to);
  let most;
  for (let k = 0; k <= count; k++) {
    for (const o of byEnd.get(k) ?? []) for (let i = heads[o.head].until + 1; i < size; i += i & -i) if (!(best[i]?.sum >= o.sum)) best[i] = o;
    for (const o of byStart.get(k) ?? []) {
      o.before = upTo(heads[o.head].first);
      o.sum = o.worth + (o.before?.sum ?? 0);
      if (!(most?.sum >= o.sum)) most = o;
    }
  }
  const found = [];
  for (; most; most = most.before) found.unshift(most);
  return found;
}

/** Finds the headings that the lines of a printed contents page speak of: [{ title, block, depth }], or nothing if that's too few. */
function findEntries(entries, blocks, known) {
  const last = entries.at(-1), { heads } = known, after = (h) => h.page > last.page || h.page === last.page && h.y < last.y - last.size;
  const alike = (title) => {
    const all = likeness(title, known), [, short] = title.match(/^(.*?\p{L}{2}.*?)\s*[({[]/u) ?? []; // the contents may say more, such as where something first appeared
    if (short) for (const [h, worth] of likeness(short, known)) if (!(all.get(h) > worth)) all.set(h, worth);
    return all;
  };
  const options = [];
  entries.forEach((e, k) => {
    let title = e.title;
    for (let to = k + 1; to < k + 5; to++) { // a long title can take up a few lines, with the page number on the last one
      for (const [head, worth] of alike(title)) {
        if (after(heads[head]) && (to === k + 1 || entries.slice(k, to).every((e) => isPart(e.title, blocks, heads[head])))) options.push({ from: k, to, head, title, worth: worth * (to - k) * (to > k + 1 ? 0.98 : 1) });
      }
      const line = entries[to - 1], next = entries[to];
      if (!next || line.paged || next.column !== e.column || BEGINS.test(next.title)) break;
      title = join(title, next.title);
    }
  });
  let found = matchInOrder(options, known, entries.length);
  // If the page numbers of those agree on where page 1 is, that helps to tell headings apart that say the same.
  const number = (o) => entries[o.to - 1].number, offs = found.filter((o) => number(o) !== undefined).map((o) => heads[o.head].page - number(o)), off = median(offs);
  if (offs.length > 2 && offs.filter((n) => Math.abs(n - off) < 2).length > offs.length * 0.6) {
    for (const o of options) o.worth += [0.3, 0.2][Math.abs(heads[o.head].page - number(o) - off)] ?? 0;
    found = matchInOrder(options, known, entries.length);
  }
  const chapters = found.map((o) => ({ ...entries[o.from], title: o.title, from: o.from, to: o.to, block: heads[o.head].first, number: number(o), at: heads[o.head].page }));
  placeByNumber(chapters, entries, blocks);
  if (chapters.length < 3 || chapters.length < entries.filter((e) => e.number !== undefined).length * 0.5) return [];
  return withDepths(chapters);
}

/** Whether a line of a longer title is in a heading. */
function isPart(title, blocks, { first, until }) {
  const has = new Set(pairsOf(plain(blocks.slice(first, until + 1).map((b) => b.text).join('')))), own = pairsOf(plain(title));
  return own.filter((p) => has.has(p)).length > own.length * 0.72;
}

/** Entries whose heading wasn't found can still be placed by their page number, if it lies between those of the ones around it. */
function placeByNumber(chapters, entries, blocks) {
  const wraps = (k) => k > 0 && !entries[k - 1].paged && entries[k - 1].column === entries[k].column && !BEGINS.test(entries[k].title) && (GOES_ON.test(entries[k - 1].title) || /^[\p{Ll}(]/u.test(entries[k].title));
  const anchors = chapters.filter((c) => c.number !== undefined).filter((c, i, all) => (!i || c.number >= all[i - 1].number) && (i === all.length - 1 || c.number <= all[i + 1].number));
  entries.forEach((e, k) => {
    if (e.number === undefined || chapters.some((c) => c.from <= k && k < c.to)) return;
    const same = wraps(k) && chapters.find((c) => c.to === k);
    if (same) return Object.assign(same, { title: join(same.title, e.title), to: k + 1, number: e.number }); // the rest of its title
    const before = anchors.findLast((c) => c.to <= k), after = anchors.find((c) => c.from > k);
    if (!before || !after || e.number < before.number || e.number > after.number) return;
    const page = before.at + Math.round((e.number - before.number) * (after.at - before.at) / (after.number - before.number || 1));
    const low = Math.max(0, ...chapters.filter((c) => c.from < k).map((c) => c.block + 1)), high = Math.min(...chapters.filter((c) => c.from > k).map((c) => c.block));
    const on = blocks.flatMap((b, i) => (b.page === page && i >= low && i < high ? [i] : []));
    if (!on.length) return;
    let from = k;
    while (wraps(from) && !chapters.some((c) => c.to === from)) from--;
    chapters.push({ ...entries[from], title: entries.slice(from, k + 1).map((x) => x.title).reduce(join), from, to: k + 1, block: on.find((i) => blocks[i].t === 'h') ?? on[0], number: e.number, at: page });
    chapters.sort((a, b) => a.from - b.from);
  });
}

/** How deep each chapter is, by its number ("3.2.1"), or else by how far it's set in from the margin. */
function withDepths(chapters) {
  const byNumber = chapters.filter((c) => NUMBERED.test(c.title)).length > chapters.length * 0.7, size = median(chapters.map((c) => c.size));
  const edge = new Map(), insets = new Map();
  for (const { column, left } of chapters) edge.set(column, Math.min(left, edge.get(column) ?? Infinity));
  for (const c of chapters) { // numbers can be set to the right, so that "I." begins further in than "XVIII."
    c.inset = c.left - edge.get(c.column);
    c.kind = /^[ivxlc]{1,8}[.)]\s/i.test(c.title) ? 'I' : /^\d+[.)]?\s/.test(c.title) ? '1' : '';
    if (c.kind) insets.set(c.kind, [...insets.get(c.kind) ?? [], c.inset]);
  }
  for (const c of chapters) if (c.kind && Math.abs(c.inset - median(insets.get(c.kind))) < size * 2.5) c.inset = median(insets.get(c.kind));
  const steps = [];
  for (const n of chapters.map((c) => c.inset).sort((a, b) => a - b)) if (steps.length && n - steps.at(-1) < size * 0.9) steps[steps.length - 1] = n; else steps.push(n);
  return chapters.map(({ title, block, inset }) => ({
    title, block, depth: byNumber ? title.match(NUMBERED)?.[0].match(/[.](?=\w)/g)?.length ?? 0 : steps.findIndex((to) => inset <= to),
  }));
}

/** Finds the chapters with the help of a printed contents page: [{ title, block, depth }], or an empty list if there is none or too little of it turns up in the text. */
export function findPrinted(pages, blocks) {
  let known;
  for (let start = 0; ;) {
    const { from, entries } = readContents(pages, start);
    if (from < 0) return [];
    const chapters = entries.length > 2 ? findEntries(entries, blocks, known ??= indexHeads(blocks)) : [];
    if (chapters.length) return chapters;
    start = from + 1;
  }
}
