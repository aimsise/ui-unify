// Code that runs inside the page under inspection. `installPageLib` is passed to
// the browser as a function, so it must not reference anything outside itself.

export function installPageLib() {
  if (window.__uiu) return;

  const SIDES = ['Top', 'Right', 'Bottom', 'Left'];
  const CORNERS = ['TopLeft', 'TopRight', 'BottomRight', 'BottomLeft'];
  const TEXT_INPUT_TYPES = new Set([
    'text', 'email', 'password', 'search', 'tel', 'url', 'number', 'date', 'datetime-local', 'month', 'time', 'week', '',
  ]);
  const BOX_SKIP_TAGS = new Set([
    'HTML', 'BODY', 'TR', 'TD', 'TH', 'THEAD', 'TBODY', 'TFOOT', 'COL', 'COLGROUP', 'OPTION', 'OPTGROUP',
    'SCRIPT', 'STYLE', 'TEMPLATE', 'NOSCRIPT', 'BR', 'HR', 'IMG', 'SVG', 'CANVAS', 'VIDEO', 'IFRAME', 'PICTURE',
  ]);

  const NOT_RENDERED = new Set([
    'SCRIPT', 'STYLE', 'TEMPLATE', 'NOSCRIPT', 'BR', 'OPTION', 'OPTGROUP', 'COL', 'COLGROUP', 'HEAD', 'META', 'LINK', 'TITLE',
  ]);
  const XHTML = 'http://www.w3.org/1999/xhtml';

  const round = (n) => Math.round(n * 2) / 2;
  const px = (v) => {
    const n = parseFloat(v);
    return Number.isFinite(n) ? round(n) : 0;
  };

  // ---- colors -----------------------------------------------------------
  const colorCache = new Map();
  let probe = null;
  const hex2 = (n) => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, '0');

  /** Computed color -> "#rrggbb" or "#rrggbbaa"; null when fully transparent. */
  function hex(css) {
    if (!css) return null;
    if (colorCache.has(css)) return colorCache.get(css);
    let out = null;
    const m = /^rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)(?:\s*[,/]\s*([\d.]+%?))?\s*\)$/.exec(css);
    if (m) {
      let a = m[4] === undefined ? 1 : m[4].endsWith('%') ? parseFloat(m[4]) / 100 : parseFloat(m[4]);
      a = Math.max(0, Math.min(1, a));
      if (a > 0) out = `#${hex2(+m[1])}${hex2(+m[2])}${hex2(+m[3])}${a < 1 ? hex2(a * 255) : ''}`;
    } else if (css !== 'transparent') {
      // Other color spaces: let the browser convert by painting one pixel.
      if (!probe) {
        const canvas = document.createElement('canvas');
        canvas.width = canvas.height = 1;
        probe = canvas.getContext('2d', { willReadFrequently: true });
      }
      probe.clearRect(0, 0, 1, 1);
      probe.fillStyle = '#000';
      probe.fillStyle = css;
      probe.fillRect(0, 0, 1, 1);
      const [r, g, b, a] = probe.getImageData(0, 0, 1, 1).data;
      if (a > 0) {
        // Canvas pixels are premultiplied on the way in; this is close enough for grouping.
        out = `#${hex2(r)}${hex2(g)}${hex2(b)}${a < 255 ? hex2(a) : ''}`;
      }
    }
    colorCache.set(css, out);
    return out;
  }

  // ---- visibility and structure ------------------------------------------
  function isVisible(el) {
    const r = el.getBoundingClientRect();
    if (r.width < 1 || r.height < 1) return false;
    // Parked beyond the top or the left edge of the page, where no scrolling reaches: a "skip to
    // content" link before it has the focus. It has a size and a style, but nobody sees it.
    if (r.bottom + window.scrollY <= 0 || r.right + window.scrollX <= 0) return false;
    // Text kept for screen readers only: a box of one pixel that cuts off what is inside.
    if (r.width <= 1.5 && r.height <= 1.5 && getComputedStyle(el).overflow !== 'visible') return false;
    if (typeof el.checkVisibility === 'function') {
      return el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true });
    }
    const cs = getComputedStyle(el);
    return cs.display !== 'none' && cs.visibility === 'visible' && parseFloat(cs.opacity) > 0;
  }

  function parentOf(node) {
    if (node.parentElement) return node.parentElement;
    const rootNode = node.getRootNode && node.getRootNode();
    return rootNode && rootNode.host ? rootNode.host : null;
  }

  function effectiveBackground(el) {
    let node = el;
    while (node) {
      const c = hex(getComputedStyle(node).backgroundColor);
      if (c && c.length === 7) return c;
      node = parentOf(node);
    }
    return '#ffffff';
  }

  function hasDirectText(el) {
    for (const node of el.childNodes) {
      if (node.nodeType === 3 && node.nodeValue.trim()) return true;
    }
    return false;
  }

  function hasBorder(cs) {
    return SIDES.some((s) => {
      const style = cs[`border${s}Style`];
      return px(cs[`border${s}Width`]) > 0 && style !== 'none' && style !== 'hidden' && hex(cs[`border${s}Color`]);
    });
  }

  /** True when the element paints a box of its own (border, shadow, or a fill unlike its parent). */
  function hasOwnBox(el, cs) {
    if (hasBorder(cs) || cs.boxShadow !== 'none' || cs.backgroundImage !== 'none') return true;
    const bg = hex(cs.backgroundColor);
    if (!bg) return false;
    const parent = parentOf(el);
    return !parent || bg !== effectiveBackground(parent);
  }

  // ---- selectors ----------------------------------------------------------
  // An ID made up when the page is drawn (a timestamp, a counter, a hash) is different on the
  // next visit, so a path that starts there would find nothing when the pictures are taken.
  const madeAtRunTime = (id) => /\d{4,}/.test(id) || /(^|[-_])(?=[0-9a-f]*\d)(?=[0-9a-f]*[a-f])[0-9a-f]{8,}($|[-_])/i.test(id) || /^(ember\d|radix-|headlessui-|react-select-|mui-\d|el-id-)/.test(id);
  function isUniqueId(el) {
    if (!el.id || !/^[A-Za-z][\w-]*$/.test(el.id) || madeAtRunTime(el.id)) return false;
    const rootNode = el.getRootNode();
    return rootNode.querySelectorAll(`#${CSS.escape(el.id)}`).length === 1;
  }

  /** A CSS path that finds this element again on the same page. */
  function cssPath(el) {
    const segments = [];
    let node = el;
    let joiner = '';
    while (node && node.nodeType === 1) {
      if (node === document.body) {
        segments.unshift(`body${joiner}`);
        break;
      }
      if (node === document.documentElement) break;
      if (isUniqueId(node) && node.getRootNode() === document) {
        segments.unshift(`#${CSS.escape(node.id)}${joiner}`);
        break;
      }
      let index = 1;
      let sibling = node;
      while ((sibling = sibling.previousElementSibling)) {
        if (sibling.tagName === node.tagName) index++;
      }
      segments.unshift(`${node.tagName.toLowerCase()}:nth-of-type(${index})${joiner}`);
      if (node.parentElement) {
        joiner = ' > ';
        node = node.parentElement;
      } else {
        // Crossing out of a shadow tree: a descendant combinator still matches there.
        const rootNode = node.getRootNode();
        joiner = ' ';
        node = rootNode && rootNode.host ? rootNode.host : null;
      }
    }
    return segments.join('');
  }

  // ---- classification -----------------------------------------------------
  /** A rough guess at what the element is. The person curating the inventory has the last word. */
  function kindOf(el) {
    const tag = el.tagName;
    const role = (el.getAttribute('role') || '').toLowerCase();
    const type = (el.getAttribute('type') || '').toLowerCase();
    if (tag === 'DIALOG' || role === 'dialog' || role === 'alertdialog' || el.getAttribute('aria-modal') === 'true') return 'dialog';
    if (tag === 'BUTTON' || role === 'button') return 'button';
    if (tag === 'INPUT') {
      if (type === 'button' || type === 'submit' || type === 'reset') return 'button';
      if (type === 'checkbox') return 'checkbox';
      if (type === 'radio') return 'radio';
      if (type === 'hidden') return null;
      return TEXT_INPUT_TYPES.has(type) ? 'input' : 'input-other';
    }
    if (tag === 'SELECT') return 'select';
    if (tag === 'TEXTAREA') return 'textarea';
    if (role === 'tab') return 'tab';
    if (role === 'alert' || role === 'status') return 'alert';
    if (tag === 'TABLE' || role === 'table' || role === 'grid') return 'table';
    if (tag === 'NAV' || role === 'navigation') return 'nav';
    if (tag === 'HEADER' || role === 'banner') return 'header';
    if (tag === 'FOOTER' || role === 'contentinfo') return 'footer';
    if (/^H[1-6]$/.test(tag) || role === 'heading') return 'heading';
    const cs = getComputedStyle(el);
    if (tag === 'A') {
      const padded = px(cs.paddingTop) + px(cs.paddingBottom) > 0 && px(cs.paddingLeft) + px(cs.paddingRight) > 0;
      return padded && (hasBorder(cs) || hex(cs.backgroundColor)) ? 'button' : 'link';
    }
    if (BOX_SKIP_TAGS.has(tag) || el.closest('svg')) return null;
    const clickable = el.hasAttribute('onclick') || (el.tabIndex >= 0 && cs.cursor === 'pointer');
    if (!hasOwnBox(el, cs)) return null;
    const r = el.getBoundingClientRect();
    if (r.width < 12 || r.height < 12) return null;
    if (clickable) return 'button';
    const text = (el.textContent || '').trim();
    const small = r.height <= 36 && r.width <= 220 && text.length > 0 && text.length <= 28;
    if (small && el.children.length <= 1) return 'badge';
    return 'box';
  }

  const CONTROL_KINDS = new Set(['button', 'input', 'select']);

  function radiusOf(cs) {
    const values = CORNERS.map((c) => cs[`border${c}Radius`]);
    return values.every((v) => v === values[0]) ? values[0] : values.join(' ');
  }

  function baseFingerprint(el, kind) {
    const cs = getComputedStyle(el);
    const fp = {
      color: hex(cs.color) || 'none',
      background: hex(cs.backgroundColor) || 'none',
      backgroundImage:
        cs.backgroundImage === 'none'
          ? 'none'
          : cs.backgroundImage.includes('gradient')
            ? cs.backgroundImage.replace(/url\([^)]*\)/g, 'url()')
            : 'image',
      radius: radiusOf(cs),
      shadow: cs.boxShadow,
      fontFamily: cs.fontFamily,
      fontSize: cs.fontSize,
      fontWeight: cs.fontWeight,
      fontStyle: cs.fontStyle,
      lineHeight: cs.lineHeight,
      letterSpacing: cs.letterSpacing,
      textTransform: cs.textTransform,
      textDecoration: cs.textDecorationLine,
      padding: SIDES.map((s) => `${px(cs[`padding${s}`])}px`).join(' '),
      opacity: cs.opacity,
    };
    for (const s of SIDES) {
      const width = px(cs[`border${s}Width`]);
      const style = cs[`border${s}Style`];
      const color = hex(cs[`border${s}Color`]);
      fp[`border${s}`] = width > 0 && style !== 'none' && style !== 'hidden' && color ? `${width}px ${style} ${color}` : 'none';
    }
    if (CONTROL_KINDS.has(kind)) fp.height = `${px(el.getBoundingClientRect().height)}px`;
    return fp;
  }

  /**
   * The look of an element as a flat record. Text, width and position are left
   * out on purpose, so two buttons with different labels still match.
   */
  function fingerprint(el, kind = kindOf(el)) {
    const fp = baseFingerprint(el, kind);
    if (kind === 'table') {
      const th = el.querySelector('th');
      const td = el.querySelector('tbody td') || el.querySelector('td');
      if (th) fp.headerCell = baseFingerprint(th, 'cell');
      if (td) fp.bodyCell = baseFingerprint(td, 'cell');
    }
    return fp;
  }

  function stable(value) {
    if (Array.isArray(value)) return `[${value.map(stable).join(',')}]`;
    if (value && typeof value === 'object') {
      return `{${Object.keys(value).sort().map((k) => `${JSON.stringify(k)}:${stable(value[k])}`).join(',')}}`;
    }
    return JSON.stringify(value);
  }

  function isDisabled(el) {
    return el.disabled === true || el.getAttribute('aria-disabled') === 'true';
  }

  function* walk(rootEl) {
    const stack = [rootEl];
    while (stack.length) {
      const el = stack.pop();
      yield el;
      if (el.shadowRoot) for (const child of [...el.shadowRoot.children].reverse()) stack.push(child);
      for (const child of [...el.children].reverse()) stack.push(child);
    }
  }

  // ---- the scan -------------------------------------------------------------
  /**
   * Walk every visible element under `scope` (default: body). Returns raw value
   * counts and clusters of elements that look the same.
   */
  function scan(scope) {
    const rootEl = scope ? document.querySelector(scope) : document.body;
    if (!rootEl) return { error: `scope not found: ${scope}` };

    const tokens = { color: {}, fontSize: {}, fontFamily: {}, spacing: {}, radius: {}, shadow: {} };
    const clusters = new Map();
    let elementCount = 0;

    const bump = (group, value, el, role, extra) => {
      const slot = (tokens[group][value] ||= { count: 0, roles: {}, sample: { selector: cssPath(el) } });
      slot.count++;
      if (role) slot.roles[role] = (slot.roles[role] || 0) + 1;
      if (extra) extra(slot);
    };

    for (const el of walk(rootEl)) {
      if (el.nodeType !== 1 || NOT_RENDERED.has(el.tagName) || el.namespaceURI !== XHTML) continue;
      if (!isVisible(el)) continue;
      elementCount++;
      const cs = getComputedStyle(el);
      const ownBox = hasOwnBox(el, cs);

      if (hasDirectText(el)) {
        const color = hex(cs.color);
        if (color) bump('color', color, el, 'text');
        bump('fontSize', cs.fontSize, el, null, (slot) => {
          slot.weights ||= {};
          slot.weights[cs.fontWeight] = (slot.weights[cs.fontWeight] || 0) + 1;
          slot.sample.text ||= el.textContent.trim().replace(/\s+/g, ' ').slice(0, 60);
        });
        bump('fontFamily', cs.fontFamily, el);
      }
      const background = hex(cs.backgroundColor);
      if (background) bump('color', background, el, 'background');
      const borderColors = new Set();
      for (const s of SIDES) {
        const style = cs[`border${s}Style`];
        if (px(cs[`border${s}Width`]) > 0 && style !== 'none' && style !== 'hidden') {
          const c = hex(cs[`border${s}Color`]);
          if (c) borderColors.add(c);
        }
      }
      for (const c of borderColors) bump('color', c, el, 'border');

      for (const s of SIDES) {
        const padding = px(cs[`padding${s}`]);
        if (padding > 0) bump('spacing', `${padding}px`, el, 'padding');
        const margin = px(cs[`margin${s}`]);
        // Large margins are usually auto-centering, not a chosen value.
        if (margin > 0 && margin <= 96) bump('spacing', `${margin}px`, el, 'margin');
      }
      if (cs.display.includes('flex') || cs.display.includes('grid')) {
        for (const prop of ['rowGap', 'columnGap']) {
          const gap = px(cs[prop]);
          if (gap > 0) bump('spacing', `${gap}px`, el, 'gap');
        }
      }
      const radius = radiusOf(cs);
      if (ownBox && radius !== '0px') bump('radius', radius, el);
      if (cs.boxShadow !== 'none') bump('shadow', cs.boxShadow, el);

      const kind = kindOf(el);
      if (!kind) continue;
      const fp = fingerprint(el, kind);
      const state = isDisabled(el) ? 'disabled' : 'default';
      const key = `${kind}|${state}|${stable(fp)}`;
      let cluster = clusters.get(key);
      if (!cluster) {
        cluster = { kind, state, style: fp, count: 0, tags: {}, classes: {}, samples: [], widths: [], heights: [] };
        clusters.set(key, cluster);
      }
      cluster.count++;
      const tag = el.tagName.toLowerCase();
      cluster.tags[tag] = (cluster.tags[tag] || 0) + 1;
      for (const name of el.classList) cluster.classes[name] = (cluster.classes[name] || 0) + 1;
      const r = el.getBoundingClientRect();
      if (cluster.widths.length < 50) {
        cluster.widths.push(Math.round(r.width));
        cluster.heights.push(Math.round(r.height));
      }
      // A sample that can be disabled goes first, so the disabled picture can be taken
      // even when most of the group are links dressed as buttons.
      const canDisable = 'disabled' in el;
      const promote = canDisable && cluster.samples.length > 0 && !cluster.samples[0].canDisable;
      if (cluster.samples.length < 3 || promote) {
        const sample = {
          selector: cssPath(el),
          text: (el.innerText || el.value || el.getAttribute('aria-label') || '').trim().replace(/\s+/g, ' ').slice(0, 60),
          width: Math.round(r.width),
          height: Math.round(r.height),
          // Taking a screenshot can leave an empty style attribute behind, so its presence alone says nothing.
          inlineStyle: Boolean((el.getAttribute('style') || '').trim()),
          canDisable,
        };
        if (promote) {
          cluster.samples.unshift(sample);
          cluster.samples.length = Math.min(cluster.samples.length, 3);
        } else {
          cluster.samples.push(sample);
        }
      }
    }

    return {
      elementCount,
      viewportWidth: document.documentElement.clientWidth,
      tokens,
      clusters: [...clusters.values()],
    };
  }

  /** Describe one element: its guessed kind, its look, and where it sits on the page. */
  function describe(el) {
    const kind = kindOf(el);
    const r = el.getBoundingClientRect();
    return {
      kind,
      style: fingerprint(el, kind),
      disabled: isDisabled(el),
      canDisable: 'disabled' in el,
      rect: { x: r.x, y: r.y, width: r.width, height: r.height },
    };
  }

  window.__uiu = { scan, describe, fingerprint, kindOf, cssPath, hex };
}
