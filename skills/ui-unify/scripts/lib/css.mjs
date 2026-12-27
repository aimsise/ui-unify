// Plain CSS, read without a parser library: the name a token has as a custom property, where
// the declarations of a style sheet are, what a value is made of, and how a literal reads once
// the browser has computed it (the spelling the scan writes and design/migration.json is keyed by).

const kebab = (text) =>
  String(text)
    .replace(/([a-z0-9])([A-Z])/g, '$1-$2')
    .replace(/[^A-Za-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .toLowerCase();

/**
 * The custom property a token is written as: ["color", "brandPrimary"] -> --color-brand-primary.
 * `prefix` is the --prefix argument as given: "app" gives --app-color-brand-primary.
 */
export function customPropertyName(segments, prefix) {
  return `--${typeof prefix === 'string' ? `${prefix}-` : ''}${segments.filter((s) => s !== '$root').map(kebab).join('-')}`;
}

/**
 * The custom properties of a generated file: name -> value as written, and `valueOf(name)` with
 * references to other properties followed (null when the file has no such property).
 */
export function customPropertiesOf(css) {
  const properties = new Map([...css.matchAll(/(--[\w-]+)\s*:\s*([^;}]+)/g)].map((m) => [m[1], m[2].trim()]));
  const resolved = (text, depth = 0) => (depth > 8 ? text : text.replace(/var\((--[\w-]+)[^)]*\)/g, (_, name) => resolved(properties.get(name) || '', depth + 1)));
  return { properties, valueOf: (name) => (properties.has(name) ? resolved(properties.get(name)) : null) };
}

// ---- where things end ---------------------------------------------------------------------
/** `i` is at a quote: the index after the closing one. A string left open ends with its line. */
function endOfString(text, i) {
  const quote = text[i];
  for (let j = i + 1; j < text.length; j++) {
    const c = text[j];
    if (c === '\\') j++;
    else if (c === quote) return j + 1;
    else if (c === '\n') return j;
  }
  return text.length;
}
function endOfComment(text, i) {
  const end = text.indexOf('*/', i + 2);
  return end === -1 ? text.length : end + 2;
}
/** `i` is at "(": the index after the ")" that closes it. An address in url(...) without quotes is taken as it stands. */
function endOfParens(text, i) {
  if (/url$/i.test(text.slice(Math.max(0, i - 3), i))) {
    let j = i + 1;
    while (j < text.length && /\s/.test(text[j])) j++;
    if (text[j] !== '"' && text[j] !== "'") {
      for (; j < text.length; j++) {
        if (text[j] === '\\') j++;
        else if (text[j] === ')') return j + 1;
      }
      return text.length;
    }
  }
  for (let j = i + 1; j < text.length; j++) {
    const c = text[j];
    if (c === '\\') j++;
    else if (c === '"' || c === "'") j = endOfString(text, j) - 1;
    else if (c === '/' && text[j + 1] === '*') j = endOfComment(text, j) - 1;
    else if (c === '(') j = endOfParens(text, j) - 1;
    else if (c === ')') return j + 1;
  }
  return text.length;
}

const tidy = (text) => text.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/\s+/g, ' ').trim();

// ---- the declarations of a style sheet --------------------------------------------------------
// At-rules whose blocks hold descriptors, not the style of an element: a reference to a custom
// property means nothing there.
const DESCRIPTORS = /^@(?:-\w+-)?(?:font-face|page|counter-style|property|font-feature-values|font-palette-values|viewport|color-profile|position-try)\b/i;

const LEAD = /^(?:\s|\/\*[\s\S]*?\*\/)*/;

/**
 * A style sheet as its parts, each in the order of the text:
 *   declarations  { property, start, valueStart, valueEnd, selector, within, descriptor, block }
 *   blocks        { start, open, end, parent }: where its selector starts, its "{" and its "}"
 *   comments      { start, end }, those inside parentheses left out
 * A declaration's `selector` is what the block it sits in opens with, `within` what the blocks
 * around that one open with (an @media, the rule a nested rule sits in), outermost first.
 * Comments, strings, url(...) and the text before a "{" are never read as declarations.
 */
export function sheetOf(text) {
  const declarations = [];
  const blocks = [];
  const comments = [];
  const open = []; // { block, prelude } of the blocks the scanner is inside
  let start = 0;
  const declaration = (end) => {
    if (!open.length) return;
    const m = /^(?:\s|\/\*[\s\S]*?\*\/)*([-\w]+)(?:\s|\/\*[\s\S]*?\*\/)*:/.exec(text.slice(start, end));
    if (!m) return;
    declarations.push({
      property: m[1],
      start: start + m[0].indexOf(m[1], LEAD.exec(m[0])[0].length),
      valueStart: start + m[0].length,
      valueEnd: end,
      selector: open[open.length - 1].prelude,
      within: open.slice(0, -1).map((o) => o.prelude),
      descriptor: open.some((o) => DESCRIPTORS.test(o.prelude)),
      block: open[open.length - 1].block,
    });
  };
  let i = 0;
  while (i < text.length) {
    const c = text[i];
    if (c === '/' && text[i + 1] === '*') {
      const end = endOfComment(text, i);
      comments.push({ start: i, end });
      i = end;
    } else if (c === '"' || c === "'") i = endOfString(text, i);
    else if (c === '\\') i += 2;
    else if (c === '(') i = endOfParens(text, i);
    else if (c === '{') {
      const block = { start: start + LEAD.exec(text.slice(start, i))[0].length, open: i, end: text.length, parent: open.length ? open[open.length - 1].block : null };
      blocks.push(block);
      open.push({ block, prelude: tidy(text.slice(start, i)) });
      start = ++i;
    } else if (c === ';') {
      declaration(i);
      start = ++i;
    } else if (c === '}') {
      declaration(i);
      const closed = open.pop();
      if (closed) closed.block.end = i;
      start = ++i;
    } else i++;
  }
  declaration(text.length); // a file that ends inside a rule
  return { declarations, blocks, comments };
}

/** Every declaration inside a block, in the order of the text (see sheetOf). */
export function declarationsOf(text) {
  return sheetOf(text).declarations;
}

/**
 * What the comments with `word` in them mark as left alone on purpose: { blocks, declarations },
 * two sets. One mark covers one thing, the first of these that there is:
 *   - the rule that starts right after it on the same line;
 *   - the rule it sits in, when that rule starts on the same line (the mark is on its first line);
 *   - the declaration that starts right after it on the same line;
 *   - with something before it on its line: the rule that starts on that line, or else the
 *     declaration on that line, or else the rule that closes on it;
 *   - alone on its line: what starts on the line below (further comments may sit between, an
 *     empty line may not).
 * A marked block covers everything inside it.
 */
export function marksOf(text, sheet, word = 'ui-exception:') {
  const marked = { blocks: new Set(), declarations: new Set() };
  const marks = sheet.comments.filter((c) => text.slice(c.start, c.end).includes(word));
  if (!marks.length) return marked;
  // Everything that can carry a mark, by where it starts.
  const things = [...sheet.blocks.map((block) => ({ start: block.start, block })), ...sheet.declarations.map((declaration) => ({ start: declaration.start, declaration }))].sort((a, b) => a.start - b.start);
  const take = (thing) => (thing.block ? marked.blocks.add(thing.block) : marked.declarations.add(thing.declaration));
  const lastBefore = (list, limit, from, key) => {
    let found = null;
    for (const item of list) if (item[key] >= from && item[key] < limit && (!found || item[key] > found[key])) found = item;
    return found;
  };
  for (const mark of marks) {
    const lineStart = text.lastIndexOf('\n', mark.start - 1) + 1;
    const inside = sheet.declarations.find((d) => d.start <= mark.start && mark.start < d.valueEnd);
    // The first thing that starts after the mark, when nothing but space and comments lies between.
    let low = 0;
    let high = things.length;
    while (low < high) {
      const middle = (low + high) >> 1;
      if (things[middle].start < mark.end) low = middle + 1;
      else high = middle;
    }
    const gap = things[low] ? text.slice(mark.end, things[low].start) : null;
    const next = gap !== null && !tidy(gap) ? things[low] : null;
    const rightAfter = !inside && next && !gap.includes('\n') ? next : null;
    // The innermost block the mark sits in, its selector included.
    let around = null;
    for (const block of sheet.blocks) if (block.start < mark.start && mark.start < block.end && (!around || block.start > around.start)) around = block;
    if (rightAfter?.block) {
      marked.blocks.add(rightAfter.block);
    } else if (around && around.start >= lineStart) {
      marked.blocks.add(around);
    } else if (rightAfter) {
      take(rightAfter);
    } else if (text.slice(lineStart, mark.start).trim()) {
      const rule = lastBefore(sheet.blocks, mark.start, lineStart, 'start');
      const declaration = inside || lastBefore(sheet.declarations, mark.start, lineStart, 'start');
      const closed = lastBefore(sheet.blocks, mark.start, lineStart, 'end');
      const ending = lastBefore(sheet.declarations, mark.start + 1, lineStart, 'valueEnd');
      if (rule) marked.blocks.add(rule);
      else if (declaration) marked.declarations.add(declaration);
      else if (closed) marked.blocks.add(closed);
      else if (ending) marked.declarations.add(ending);
    } else if (!inside && next && !/\n[ \t\r]*\n/.test(gap)) {
      take(next);
    } else if (inside) {
      marked.declarations.add(inside); // on a line of its own in the middle of a value
    }
  }
  return marked;
}

/** True when a declaration, or a block around it, is in what marksOf found. */
export function isMarked(declaration, marked) {
  if (marked.declarations.has(declaration)) return true;
  for (let block = declaration.block; block; block = block.parent) if (marked.blocks.has(block)) return true;
  return false;
}

/** For a text, a function from an offset to its { line, column }, both counted from 1. */
export function locator(text) {
  const starts = [0];
  for (let i = text.indexOf('\n'); i !== -1; i = text.indexOf('\n', i + 1)) starts.push(i + 1);
  return (offset) => {
    let low = 0;
    let high = starts.length - 1;
    while (low < high) {
      const middle = (low + high + 1) >> 1;
      if (starts[middle] <= offset) low = middle;
      else high = middle - 1;
    }
    return { line: low + 1, column: offset - starts[low] + 1 };
  };
}

// ---- what a property takes ------------------------------------------------------------------
const OTHER_COLOR_PROPERTIES = new Set([
  'fill', 'stroke', 'caret-color', 'accent-color', 'text-decoration', 'text-decoration-color', 'column-rule', 'column-rule-color',
  'text-emphasis', 'text-emphasis-color', 'text-fill-color', 'text-stroke', 'text-stroke-color', 'tap-highlight-color',
  'scrollbar-color', 'stop-color', 'flood-color', 'lighting-color',
]);

/**
 * What the literals of a property are, in the words of the migration map: { group, role }.
 * `role` is null in a group that has none; `shadow: true` marks a property whose colors are
 * reported and never rewritten, `first: true` one where only the first length counts.
 * null for a property this script leaves alone.
 */
export function jobOf(property) {
  const name = property.toLowerCase().replace(/^-(?:webkit|moz|ms|o)-/, '');
  if (/^border-(?:(?:top|bottom|start|end)-(?:left|right|start|end)-)?radius$/.test(name)) return { group: 'radius', role: null };
  if (name === 'box-shadow' || name === 'text-shadow') return { group: 'color', role: '*', shadow: true };
  if (name === 'color') return { group: 'color', role: 'text' };
  if (name === 'background' || name === 'background-color' || name === 'background-image') return { group: 'color', role: 'background' };
  if (/^(?:border|outline)(?:-|$)/.test(name)) return { group: 'color', role: 'border' };
  if (OTHER_COLOR_PROPERTIES.has(name)) return { group: 'color', role: '*' };
  if (name === 'font-size') return { group: 'type', role: null };
  if (name === 'font') return { group: 'type', role: null, first: true }; // the size is the first length; what follows a slash is the line height
  if (/^padding(?:-|$)/.test(name)) return { group: 'spacing', role: 'padding' };
  if (/^margin(?:-|$)/.test(name)) return { group: 'spacing', role: 'margin' };
  if (/^(?:grid-)?(?:row-|column-)?gap$/.test(name)) return { group: 'spacing', role: 'gap' };
  return null;
}

// ---- the parts of a value --------------------------------------------------------------------
/**
 * A declaration's value, cut into its parts: { kind, start, end } with `kind` one of "word",
 * "hash" (#fff), "function" (with `name`, `innerStart`, `innerEnd`), "string" and "separator"
 * (a comma or a slash). Offsets count from the start of the value. Comments are passed over,
 * and everything from "!" on (!important) is left out.
 */
export function partsOf(value) {
  const parts = [];
  let i = 0;
  while (i < value.length) {
    const c = value[i];
    if (c === '!') break;
    if (/\s/.test(c) || c === ')') i++;
    else if (c === '/' && value[i + 1] === '*') i = endOfComment(value, i);
    else if (c === '"' || c === "'") {
      const end = endOfString(value, i);
      parts.push({ kind: 'string', start: i, end });
      i = end;
    } else if (c === ',' || c === '/') {
      parts.push({ kind: 'separator', start: i, end: i + 1 });
      i++;
    } else if (c === '#') {
      let j = i + 1;
      while (j < value.length && /[\w-]/.test(value[j])) j++;
      parts.push({ kind: 'hash', start: i, end: j });
      i = j;
    } else {
      let j = i;
      while (j < value.length && !/[\s,/()#"'!;]/.test(value[j])) j += value[j] === '\\' ? 2 : 1;
      if (value[j] === '(') {
        const end = endOfParens(value, j);
        parts.push({ kind: 'function', name: value.slice(i, j).toLowerCase(), start: i, end, innerStart: j + 1, innerEnd: value[end - 1] === ')' ? end - 1 : end });
        i = end;
      } else {
        j = Math.max(j, i + 1);
        parts.push({ kind: 'word', start: i, end: j });
        i = j;
      }
    }
  }
  return parts;
}

// ---- colors ------------------------------------------------------------------------------
// The color names of CSS, each followed by its value.
const NAMED_COLORS = `
aliceblue f0f8ff antiquewhite faebd7 aqua 00ffff aquamarine 7fffd4 azure f0ffff beige f5f5dc bisque ffe4c4 black 000000
blanchedalmond ffebcd blue 0000ff blueviolet 8a2be2 brown a52a2a burlywood deb887 cadetblue 5f9ea0 chartreuse 7fff00
chocolate d2691e coral ff7f50 cornflowerblue 6495ed cornsilk fff8dc crimson dc143c cyan 00ffff darkblue 00008b darkcyan 008b8b
darkgoldenrod b8860b darkgray a9a9a9 darkgreen 006400 darkgrey a9a9a9 darkkhaki bdb76b darkmagenta 8b008b darkolivegreen 556b2f
darkorange ff8c00 darkorchid 9932cc darkred 8b0000 darksalmon e9967a darkseagreen 8fbc8f darkslateblue 483d8b darkslategray 2f4f4f
darkslategrey 2f4f4f darkturquoise 00ced1 darkviolet 9400d3 deeppink ff1493 deepskyblue 00bfff dimgray 696969 dimgrey 696969
dodgerblue 1e90ff firebrick b22222 floralwhite fffaf0 forestgreen 228b22 fuchsia ff00ff gainsboro dcdcdc ghostwhite f8f8ff
gold ffd700 goldenrod daa520 gray 808080 green 008000 greenyellow adff2f grey 808080 honeydew f0fff0 hotpink ff69b4
indianred cd5c5c indigo 4b0082 ivory fffff0 khaki f0e68c lavender e6e6fa lavenderblush fff0f5 lawngreen 7cfc00
lemonchiffon fffacd lightblue add8e6 lightcoral f08080 lightcyan e0ffff lightgoldenrodyellow fafad2 lightgray d3d3d3
lightgreen 90ee90 lightgrey d3d3d3 lightpink ffb6c1 lightsalmon ffa07a lightseagreen 20b2aa lightskyblue 87cefa
lightslategray 778899 lightslategrey 778899 lightsteelblue b0c4de lightyellow ffffe0 lime 00ff00 limegreen 32cd32 linen faf0e6
magenta ff00ff maroon 800000 mediumaquamarine 66cdaa mediumblue 0000cd mediumorchid ba55d3 mediumpurple 9370db
mediumseagreen 3cb371 mediumslateblue 7b68ee mediumspringgreen 00fa9a mediumturquoise 48d1cc mediumvioletred c71585
midnightblue 191970 mintcream f5fffa mistyrose ffe4e1 moccasin ffe4b5 navajowhite ffdead navy 000080 oldlace fdf5e6
olive 808000 olivedrab 6b8e23 orange ffa500 orangered ff4500 orchid da70d6 palegoldenrod eee8aa palegreen 98fb98
paleturquoise afeeee palevioletred db7093 papayawhip ffefd5 peachpuff ffdab9 peru cd853f pink ffc0cb plum dda0dd
powderblue b0e0e6 purple 800080 rebeccapurple 663399 red ff0000 rosybrown bc8f8f royalblue 4169e1 saddlebrown 8b4513
salmon fa8072 sandybrown f4a460 seagreen 2e8b57 seashell fff5ee sienna a0522d silver c0c0c0 skyblue 87ceeb slateblue 6a5acd
slategray 708090 slategrey 708090 snow fffafa springgreen 00ff7f steelblue 4682b4 tan d2b48c teal 008080 thistle d8bfd8
tomato ff6347 turquoise 40e0d0 violet ee82ee wheat f5deb3 white ffffff whitesmoke f5f5f5 yellow ffff00 yellowgreen 9acd32`;
const NAMED = Object.fromEntries(NAMED_COLORS.trim().split(/\s+/).reduce((pairs, word, i, all) => (i % 2 ? pairs : [...pairs, [word, `#${all[i + 1]}`]]), []));
const UNREAD_COLOR_FUNCTIONS = new Set(['hwb', 'lab', 'lch', 'oklab', 'oklch', 'color', 'color-mix', 'light-dark']);
const hex2 = (n) => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, '0');
const NUMBER = /^[-+]?\d*\.?\d+(?:e[-+]?\d+)?$/i;
/** "12", "50%" or "none" as a number, a percentage being that share of `whole`. NaN for anything else. */
const amount = (text, whole) => (text === 'none' ? 0 : text.endsWith('%') && NUMBER.test(text.slice(0, -1)) ? (parseFloat(text) / 100) * whole : NUMBER.test(text) ? parseFloat(text) : NaN);
const degrees = (text) => {
  const m = /^([-+]?\d*\.?\d+)(deg|grad|rad|turn)?$/i.exec(text);
  if (!m) return text === 'none' ? 0 : NaN;
  return Number(m[1]) * { deg: 1, grad: 0.9, rad: 180 / Math.PI, turn: 360 }[(m[2] || 'deg').toLowerCase()];
};
// The scan writes "#rrggbb", "#rrggbbaa" when the color lets something through, and nothing at all when it cannot be seen.
// A browser keeps the transparency in 256 steps, so .999 is solid to it and .001 is nothing.
const written = (r, g, b, alpha) => {
  const a = hex2(Math.max(0, Math.min(1, alpha)) * 255);
  return a === '00' ? null : `#${hex2(r)}${hex2(g)}${hex2(b)}${a === 'ff' ? '' : a}`;
};

/**
 * A part of a value as a color: { value: "#rrggbb" or "#rrggbbaa" }, { unread: text } for a
 * color function this script does not convert, or null: not a color, a color nobody sees
 * (transparent), or one that is worked out from something else (var(), calc()).
 */
export function colorOf(part, value) {
  const text = value.slice(part.start, part.end);
  if (part.kind === 'hash') {
    const digits = text.slice(1).toLowerCase();
    if (!/^(?:[0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/.test(digits)) return null;
    const wide = digits.length <= 4 ? [...digits].map((c) => c + c).join('') : digits;
    if (wide.length === 6) return { value: `#${wide}` };
    if (wide.endsWith('00')) return null;
    return { value: wide.endsWith('ff') ? `#${wide.slice(0, 6)}` : `#${wide}` };
  }
  if (part.kind === 'word') {
    const named = NAMED[text.toLowerCase()];
    return named ? { value: named } : null;
  }
  if (part.kind !== 'function') return null;
  if (UNREAD_COLOR_FUNCTIONS.has(part.name)) return { unread: tidy(text).toLowerCase() };
  if (!/^(?:rgb|hsl)a?$/.test(part.name)) return null;
  const inner = tidy(value.slice(part.innerStart, part.innerEnd)).toLowerCase();
  if (/\(|^from\s/.test(inner)) return null;
  const list = inner.split(/[\s,/]+/).filter(Boolean);
  if (list.length !== 3 && list.length !== 4) return null;
  const alpha = list[3] === undefined ? 1 : amount(list[3], 1);
  let channels;
  if (part.name.startsWith('rgb')) channels = list.slice(0, 3).map((t) => amount(t, 255));
  else {
    const hue = ((degrees(list[0]) % 360) + 360) % 360;
    const [s, l] = [list[1], list[2]].map((t) => Math.max(0, Math.min(1, amount(t.endsWith('%') || t === 'none' ? t : `${t}%`, 1))));
    const spread = s * Math.min(l, 1 - l);
    channels = [0, 8, 4].map((n) => {
      const k = (n + hue / 30) % 12;
      return (l - spread * Math.max(-1, Math.min(k - 3, 9 - k, 1))) * 255;
    });
  }
  if ([...channels, alpha].some((n) => !Number.isFinite(n))) return null;
  const hex = written(...channels, alpha);
  return hex ? { value: hex } : null;
}

/**
 * The colors written in a value, in order: { start, end, value } or { start, end, unread }.
 * Looks inside gradients and nowhere else: not into var(), calc() or url().
 */
export function colorsIn(value, from = 0, to = value.length) {
  const out = [];
  const piece = value.slice(from, to);
  for (const part of partsOf(piece)) {
    if (part.kind === 'function' && part.name.endsWith('gradient')) {
      out.push(...colorsIn(value, from + part.innerStart, from + part.innerEnd));
      continue;
    }
    const color = colorOf(part, piece);
    if (color) out.push({ start: from + part.start, end: from + part.end, ...color });
  }
  return out;
}

// ---- lengths -----------------------------------------------------------------------------
/** "12px" or ".75rem" in px. null for anything else: zero, a negative value, em, %, a keyword. */
export function pxOf(word, rootPx = 16) {
  const m = /^(\d*\.?\d+)(px|rem)$/i.exec(word);
  if (!m) return null;
  const n = Number(m[1]) * (m[2].toLowerCase() === 'rem' ? rootPx : 1);
  return n > 0 ? n : null;
}
/** A length as the browser reports a font size or a radius: "13.6px". */
export const pxText = (n) => `${Number(n.toFixed(3))}px`;
/** A length as the scan counts padding, margins and gaps: rounded to half a pixel. */
export const halfPxText = (n) => `${Math.round(n * 2) / 2}px`;

/** The lengths written at the top level of a value: { start, end, px }, with "0" as 0 when `zero` is set. */
export function lengthsIn(value, rootPx = 16, zero = false) {
  const out = [];
  for (const part of partsOf(value)) {
    if (part.kind !== 'word') continue;
    const text = value.slice(part.start, part.end);
    const px = zero && /^0*\.?0+(?:px|rem)?$/i.test(text) ? 0 : pxOf(text, rootPx);
    if (px !== null) out.push({ start: part.start, end: part.end, px });
  }
  return out;
}

/**
 * The radii of the four corners as the scan writes them: one value when all are the same,
 * else all four, top left first. Takes one to four values, as the border-radius shorthand does.
 */
export function cornersText(list) {
  const [a, b = a, c = a, d = b] = list;
  return a === b && b === c && c === d ? a : [a, b, c, d].join(' ');
}

/** A key of the migration map in one spelling: lower case, a color with every digit, a length trimmed. */
export function keyText(group, key) {
  const text = String(key).trim().toLowerCase();
  if (group === 'color') {
    const short = /^#([0-9a-f]{3,4})$/.exec(text);
    return short ? `#${[...short[1]].map((c) => c + c).join('')}` : text;
  }
  return text
    .split(/\s+/)
    .map((part) => {
      const m = /^(-?\d*\.?\d+)px$/.exec(part);
      return m ? pxText(Number(m[1])) : part;
    })
    .join(' ');
}

/**
 * The value of a custom property in the spelling of the scan, for a group of the map: a color
 * as "#rrggbb", lengths in px. null when it is neither (calc(), 50%, a font list).
 */
export function readValue(group, text, rootPx = 16) {
  if (group === 'color') {
    const colors = colorsIn(text);
    return partsOf(text).length === 1 && colors.length === 1 && colors[0].value ? colors[0].value : null;
  }
  const parts = partsOf(text);
  const lengths = lengthsIn(text, rootPx, true);
  if (!parts.length || lengths.length !== parts.length) return null;
  const list = lengths.map((l) => pxText(l.px));
  return group === 'radius' && list.length <= 4 ? cornersText(list) : list.join(' ');
}
