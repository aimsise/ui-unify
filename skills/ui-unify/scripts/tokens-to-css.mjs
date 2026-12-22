#!/usr/bin/env node
// Turn a design tokens file (Design Tokens Format Module 2025.10) into CSS custom properties.
//   color.brand.primary  ->  --color-brand-primary
// A reference to another token becomes var(--that-token), so the relation survives in the CSS.
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { contrastRatio, parseHex } from './lib/color.mjs';
import { fail, parseArgs, readJson } from './lib/common.mjs';
import { customPropertyName } from './lib/css.mjs';

const HELP = `Usage: node tokens-to-css.mjs <design.tokens.json> [--out <file.css>] [--selector <css>] [--prefix <text>]
       node tokens-to-css.mjs <design.tokens.json> --contrast <text.token>:<background.token>[,...]

  --out        write here instead of printing
  --selector   where the properties are declared (default ":root")
  --prefix     put this before every name, e.g. "app" gives --app-color-brand-primary
  --contrast   report the WCAG contrast ratio of token pairs instead of printing CSS;
               with --out the file is written first and the report follows
               (4.5 or more for text, 3 or more for large text and for the edges of controls)
`;

const args = parseArgs(process.argv.slice(2));
if (args.help || !args._[0]) {
  process.stdout.write(HELP);
  process.exit(args.help ? 0 : 1);
}
const source = path.resolve(args._[0]);
const tree = await readJson(source);
const problems = [];

// The naming rule lives in lib/css.mjs: design.mjs writes the same names into style sheets.
const varName = (segments) => customPropertyName(segments, args.prefix);
const isToken = (node) => node && typeof node === 'object' && !Array.isArray(node) && ('$value' in node || '$ref' in node);

// ---- collect tokens ----------------------------------------------------------------
const tokens = new Map(); // "a.b.c" -> { path, type, node }
(function walk(node, trail, inheritedType) {
  const type = node.$type || inheritedType;
  if (isToken(node)) {
    tokens.set(trail.join('.'), { path: trail, type, node });
    // Anything nested under a token would be lost without a word, so it is an error.
    const inner = Object.keys(node).filter((key) => !key.startsWith('$') && node[key] && typeof node[key] === 'object');
    if (inner.length) {
      problems.push(
        `${trail.join('.')}: a token cannot hold other tokens (${inner.join(', ')}). ` +
          `Make "${trail.join('.')}" a group and move its own value into a token named "$root" inside it; ` +
          `"{${trail.join('.')}}" and the CSS name stay the same.`,
      );
    }
    return;
  }
  for (const [key, child] of Object.entries(node)) {
    if (key.startsWith('$') && key !== '$root') continue;
    if (child && typeof child === 'object' && !Array.isArray(child)) walk(child, [...trail, key], type);
  }
})(tree, [], undefined);

const aliasOf = (value) => (typeof value === 'string' ? /^\{([^{}]+)\}$/.exec(value)?.[1] : null);
const pointerOf = (value) => (value && typeof value === 'object' && typeof value.$ref === 'string' ? value.$ref : null);

function lookup(dotted) {
  return tokens.get(dotted) || tokens.get(`${dotted}.$root`) || null;
}
function typeOf(token, seen = new Set()) {
  if (token.type) return token.type;
  const alias = aliasOf(token.node.$value);
  if (!alias || seen.has(alias)) return undefined;
  seen.add(alias);
  const target = lookup(alias);
  return target ? typeOf(target, seen) : undefined;
}
/** Follow a JSON Pointer such as "#/color/brand/primary" or one into a value. */
function resolvePointer(pointer) {
  const parts = pointer.replace(/^#\/?/, '').split('/').filter(Boolean).map((p) => p.replace(/~1/g, '/').replace(/~0/g, '~'));
  const cut = parts.indexOf('$value');
  const tokenPath = (cut === -1 ? parts : parts.slice(0, cut)).join('.');
  const token = lookup(tokenPath);
  if (!token) return { missing: tokenPath };
  if (cut === -1 || cut === parts.length - 1) return { token };
  let value = token.node.$value;
  for (const key of parts.slice(cut + 1)) value = value?.[key];
  return { value };
}

// ---- references that never end -----------------------------------------------------------
const keyOf = (dotted) => (tokens.has(dotted) ? dotted : tokens.has(`${dotted}.$root`) ? `${dotted}.$root` : null);
function referencesOf(token) {
  const out = [];
  (function visit(value) {
    const alias = aliasOf(value);
    const pointer = alias ? null : pointerOf(value);
    if (alias) out.push(keyOf(alias));
    else if (pointer) {
      const parts = pointer.replace(/^#\/?/, '').split('/').filter(Boolean);
      const cut = parts.indexOf('$value');
      out.push(keyOf((cut === -1 ? parts : parts.slice(0, cut)).join('.')));
    } else if (Array.isArray(value)) value.forEach(visit);
    else if (value && typeof value === 'object') Object.values(value).forEach(visit);
  })('$ref' in token.node && !('$value' in token.node) ? { $ref: token.node.$ref } : token.node.$value);
  return out.filter(Boolean);
}
{
  const state = new Map(); // key -> 'open' while its references are being followed, 'done' after
  const reported = new Set();
  const follow = (key, trail) => {
    if (state.get(key) === 'done') return;
    if (state.get(key) === 'open') {
      const loop = trail.slice(trail.indexOf(key));
      const id = [...loop].sort().join('|');
      if (!reported.has(id)) problems.push(`${[...loop, key].join(' -> ')}: these references form a loop`);
      reported.add(id);
      return;
    }
    state.set(key, 'open');
    for (const next of referencesOf(tokens.get(key))) follow(next, [...trail, key]);
    state.set(key, 'done');
  };
  for (const key of tokens.keys()) follow(key, []);
}
// Both mistakes would give CSS that looks fine and does not work, so nothing is written or compared.
if (problems.length) fail(`The tokens file has problems:\n  ${problems.join('\n  ')}`);

// ---- values to CSS -------------------------------------------------------------------
const num = (n) => String(Math.round(n * 10000) / 10000);

function ref(value, where) {
  const alias = aliasOf(value);
  if (alias) {
    const target = lookup(alias);
    if (!target) problems.push(`${where}: unknown reference {${alias}}`);
    return `var(${varName(alias.split('.'))})`;
  }
  const pointer = pointerOf(value);
  if (pointer) {
    const found = resolvePointer(pointer);
    if (found.missing !== undefined) {
      problems.push(`${where}: unknown reference ${pointer}`);
      return 'initial';
    }
    if (found.token) return `var(${varName(found.token.path)})`;
    return { resolved: found.value };
  }
  return null;
}

function color(value, where) {
  const r = ref(value, where);
  if (typeof r === 'string') return r;
  if (r) value = r.resolved;
  if (typeof value === 'string') return value; // older files write colors as plain CSS text
  if (!value || typeof value !== 'object' || !Array.isArray(value.components)) {
    problems.push(`${where}: a color needs colorSpace and components`);
    return 'initial';
  }
  const alpha = value.alpha === undefined ? 1 : value.alpha;
  const parts = value.components.map((c) => (c === 'none' ? 'none' : num(c)));
  const tail = alpha < 1 ? ` / ${num(alpha)}` : '';
  switch (value.colorSpace) {
    case 'srgb': {
      if (alpha === 1 && typeof value.hex === 'string') return value.hex.toLowerCase();
      const to255 = value.components.map((c) => (c === 'none' ? 0 : Math.round(Math.max(0, Math.min(1, c)) * 255)));
      if (alpha === 1) return `#${to255.map((c) => c.toString(16).padStart(2, '0')).join('')}`;
      return `rgb(${to255.join(' ')}${tail})`;
    }
    case 'hsl':
      return `hsl(${parts[0]} ${parts[1]}% ${parts[2]}%${tail})`;
    case 'hwb':
      return `hwb(${parts[0]} ${parts[1]}% ${parts[2]}%${tail})`;
    case 'lab':
    case 'lch':
    case 'oklab':
    case 'oklch':
      return `${value.colorSpace}(${parts.join(' ')}${tail})`;
    default:
      return `color(${value.colorSpace} ${parts.join(' ')}${tail})`;
  }
}

function dimension(value, where) {
  const r = ref(value, where);
  if (typeof r === 'string') return r;
  if (r) value = r.resolved;
  if (typeof value === 'string' || typeof value === 'number') return String(value);
  if (value && typeof value.value === 'number' && typeof value.unit === 'string') return `${num(value.value)}${value.unit}`; // the unit stays even for 0: times need it
  problems.push(`${where}: a dimension needs { value, unit }`);
  return 'initial';
}

function fontFamily(value, where) {
  const r = ref(value, where);
  if (typeof r === 'string') return r;
  if (r) value = r.resolved;
  const generic = new Set(['serif', 'sans-serif', 'monospace', 'cursive', 'fantasy', 'system-ui', 'ui-serif', 'ui-sans-serif', 'ui-monospace', 'ui-rounded', 'math', 'emoji', 'fangsong']);
  // A string with commas is a font list as CSS writes it: it passes through as it is.
  if (typeof value === 'string' && value.includes(',')) return value.trim();
  return (Array.isArray(value) ? value : [value])
    .map((name) => (generic.has(name) || /^[A-Za-z-]+$/.test(name) ? name : `"${String(name).replace(/"/g, '\\"')}"`))
    .join(', ');
}

const WEIGHTS = { thin: 100, hairline: 100, 'extra-light': 200, 'ultra-light': 200, light: 300, normal: 400, regular: 400, book: 400, medium: 500, 'semi-bold': 600, 'demi-bold': 600, bold: 700, 'extra-bold': 800, 'ultra-bold': 800, black: 900, heavy: 900, 'extra-black': 950, 'ultra-black': 950 };
function simple(value, where, map) {
  const r = ref(value, where);
  if (typeof r === 'string') return r;
  if (r) value = r.resolved;
  return map ? map(value) : String(value);
}
const fontWeight = (value, where) => simple(value, where, (v) => String(WEIGHTS[v] ?? v));
const cubicBezier = (value, where) => simple(value, where, (v) => `cubic-bezier(${v.map(num).join(', ')})`);
const strokeStyle = (value, where) =>
  simple(value, where, (v) => {
    if (typeof v === 'string') return v;
    problems.push(`${where}: a dash pattern has no CSS equivalent; "dashed" is used`);
    return 'dashed';
  });

function shadow(value, where) {
  const r = ref(value, where);
  if (typeof r === 'string') return r;
  if (r) value = r.resolved;
  // A string with commas is a font list as CSS writes it: it passes through as it is.
  if (typeof value === 'string' && value.includes(',')) return value.trim();
  return (Array.isArray(value) ? value : [value])
    .map((layer, index) => {
      const at = `${where}[${index}]`;
      const single = ref(layer, at);
      if (typeof single === 'string') return single;
      const s = single ? single.resolved : layer;
      return `${s.inset ? 'inset ' : ''}${dimension(s.offsetX, at)} ${dimension(s.offsetY, at)} ${dimension(s.blur ?? { value: 0, unit: 'px' }, at)} ${dimension(s.spread ?? { value: 0, unit: 'px' }, at)} ${color(s.color, at)}`;
    })
    .join(', ');
}

function declarationsFor(token) {
  const where = token.path.join('.');
  const name = varName(token.path);
  const value = '$ref' in token.node && !('$value' in token.node) ? { $ref: token.node.$ref } : token.node.$value;
  const whole = ref(value, where);
  if (typeof whole === 'string') return [[name, whole]];
  const type = typeOf(token);
  switch (type) {
    case 'color':
      return [[name, color(value, where)]];
    case 'dimension':
    case 'duration':
      return [[name, dimension(value, where)]];
    case 'fontFamily':
      return [[name, fontFamily(value, where)]];
    case 'fontWeight':
      return [[name, fontWeight(value, where)]];
    case 'number':
      return [[name, simple(value, where)]];
    case 'cubicBezier':
      return [[name, cubicBezier(value, where)]];
    case 'strokeStyle':
      return [[name, strokeStyle(value, where)]];
    case 'shadow':
      return [[name, shadow(value, where)]];
    case 'border':
      return [[name, `${dimension(value.width, where)} ${strokeStyle(value.style, where)} ${color(value.color, where)}`]];
    case 'transition':
      return [[name, `${dimension(value.duration, where)} ${cubicBezier(value.timingFunction, where)} ${dimension(value.delay ?? { value: 0, unit: 'ms' }, where)}`]];
    case 'gradient':
      return [[name, value.map((stop, i) => `${color(stop.color, `${where}[${i}]`)} ${num(simple(stop.position, where, Number) * 100)}%`).join(', ')]];
    case 'typography': {
      // One property per part, because the "font" shorthand cannot carry letter spacing.
      const family = fontFamily(value.fontFamily, where);
      const size = dimension(value.fontSize, where);
      const weight = fontWeight(value.fontWeight, where);
      const height = simple(value.lineHeight, where);
      return [
        [`${name}-font-family`, family],
        [`${name}-font-size`, size],
        [`${name}-font-weight`, weight],
        [`${name}-line-height`, height],
        [`${name}-letter-spacing`, dimension(value.letterSpacing, where)],
        [name, `var(${name}-font-weight) var(${name}-font-size)/var(${name}-line-height) var(${name}-font-family)`],
      ];
    }
    default:
      if (typeof value === 'string' || typeof value === 'number') return [[name, String(value)]];
      problems.push(`${where}: no $type, so the value cannot be written`);
      return [];
  }
}

// ---- contrast report ---------------------------------------------------------------------
function hexOf(dotted, seen = new Set()) {
  const token = lookup(dotted);
  if (!token || seen.has(dotted)) return null;
  seen.add(dotted);
  const value = token.node.$value;
  const alias = aliasOf(value);
  if (alias) return hexOf(alias, seen);
  if (typeof value === 'string') return value;
  if (value?.colorSpace === 'srgb' && (value.alpha ?? 1) === 1) return color(value, dotted);
  return null;
}

/** A token name, or a hex color written out, as something to measure; or why it cannot be measured. */
function measurable(name) {
  const token = lookup(name);
  const value = token ? hexOf(name) : name;
  const parsed = value ? parseHex(value) : null;
  if (parsed && parsed.a === 1) return { value };
  if (token) return { why: `${name} is not an opaque sRGB color` };
  return { why: parseHex(name) ? `${name} is not opaque` : `there is no token named ${name}` };
}

function reportContrast() {
  let failed = 0;
  for (const pair of args.contrast.split(',')) {
    const [fg, bg] = pair.split(':').map((s) => s.trim());
    const sides = [measurable(fg), measurable(bg ?? '')];
    const ratio = sides.every((side) => side.value) ? contrastRatio(sides[0].value, sides[1].value) : null;
    if (ratio === null) {
      process.stdout.write(`${fg} on ${bg}: cannot compare (${sides.filter((side) => side.why).map((side) => side.why).join('; ') || 'both must be opaque sRGB colors'})\n`);
      failed++;
      continue;
    }
    const verdict = ratio >= 4.5 ? 'passes for text' : ratio >= 3 ? 'only for large text and control edges' : 'fails';
    if (ratio < 4.5) failed++;
    process.stdout.write(`${fg} on ${bg}: ${Math.floor(ratio * 100) / 100}:1  ${verdict}\n`);
  }
  process.exit(failed ? 2 : 0);
}
if (typeof args.contrast === 'string' && typeof args.out !== 'string') reportContrast();

// ---- write the CSS -------------------------------------------------------------------------
const selector = typeof args.selector === 'string' ? args.selector : ':root';
const lines = [`/* Generated from ${path.basename(source)}. Change the tokens file, not this file. */`, `${selector} {`];
for (const token of tokens.values()) {
  const note = [token.node.$deprecated ? `deprecated${typeof token.node.$deprecated === 'string' ? `: ${token.node.$deprecated}` : ''}` : '', token.node.$description || ''].filter(Boolean).join('. ');
  if (note) lines.push(`  /* ${note.replace(/\*\//g, '* /')} */`);
  for (const [name, value] of declarationsFor(token)) lines.push(`  ${name}: ${value};`);
}
lines.push('}', '');
if (problems.length) fail(`The tokens file has problems:\n  ${problems.join('\n  ')}`);
const css = lines.join('\n');
if (typeof args.out === 'string') {
  await fs.writeFile(path.resolve(args.out), css);
  process.stdout.write(`Wrote ${tokens.size} tokens to ${path.resolve(args.out)}\n`);
  if (typeof args.contrast === 'string') reportContrast();
} else {
  process.stdout.write(css);
}
