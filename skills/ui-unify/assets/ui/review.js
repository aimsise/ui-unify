// The sorting page: every part and every value, each with one decision.
(function () {
  'use strict';
  const { data, t, h, $, put, toast, createSync, attachments, openLightbox, statusWidget, meter, fatal } = window.UIU;
  if (!data || !data.inventory) {
    fatal(t('boot.nodata') === 'boot.nodata' ? 'This page has no data yet.' : t('boot.nodata'));
    return;
  }

  const ACTIONS = ['adopt', 'adjust', 'redesign', 'merge', 'exception'];
  const TOKEN_GROUPS = ['color', 'type', 'spacing', 'radius', 'shadow'];
  const inventory = data.inventory;
  const scale = (inventory.capture && inventory.capture.deviceScaleFactor) || 1;
  /** Show a picture at the size it has in the app, so parts can be compared by size too. */
  const trueSize = (img) => {
    img.addEventListener('load', () => {
      img.style.width = `${Math.round(img.naturalWidth / scale)}px`;
    });
    return img;
  };
  const usageOf = (entry) => (entry.usageCount !== null && entry.usageCount !== undefined ? entry.usageCount : entry.renderedCount || 0);
  const label = (key, fallback) => (t(key) === key ? fallback : t(key));

  // ---- the list ---------------------------------------------------------------
  const entries = new Map(); // id -> { id, entry, group, token }
  const groups = []; // { key, title, token, ids }

  // Colors hardly anyone can tell apart are shown together: the most used one leads, and the others
  // follow it as its twins. Each twin stays an entry of its own; the page only offers to merge them in one go.
  const TWIN = 2; // the distance below which, as the hint over the colors says, people rarely see a difference
  const twinLeader = new Map(); // twin id -> { leader, distance }
  const twinsOf = new Map(); // leader id -> twin ids, nearest first
  function leadersFirst(list) {
    const distance = (a, b) => {
      const d = (a.similarity || {})[b.id];
      return d !== undefined ? d : (b.similarity || {})[a.id];
    };
    const order = [];
    list.forEach((entry, index) => {
      if (twinLeader.has(entry.id)) return;
      // Only colors used less than this one, and not already someone's twin, can follow it.
      // A color the inventory suggests to keep is nobody's twin: two colors that look alike can do
      // different jobs (a page and the cards on it), and one click must not undo that.
      const kept = (other) => ['adopt', 'adjust', 'exception'].includes(other.suggestion && other.suggestion.action);
      const mine = list
        .slice(index + 1)
        .filter((other) => !twinLeader.has(other.id) && !kept(other))
        .map((other) => ({ other, d: distance(entry, other) }))
        .filter((x) => x.d !== undefined && x.d < TWIN)
        .sort((a, b) => a.d - b.d);
      for (const { other, d } of mine) twinLeader.set(other.id, { leader: entry.id, distance: d });
      if (mine.length) twinsOf.set(entry.id, mine.map((x) => x.other.id));
      order.push(entry, ...mine.map((x) => x.other));
    });
    return order;
  }

  for (const key of TOKEN_GROUPS) {
    const list = (inventory.tokens && inventory.tokens[key]) || [];
    if (!list.length) continue;
    const byUse = [...list].sort((a, b) => usageOf(b) - usageOf(a));
    const ids = (key === 'color' ? leadersFirst(byUse) : byUse).map((entry) => {
      entries.set(entry.id, { id: entry.id, entry, group: `token-${key}`, token: key });
      return entry.id;
    });
    groups.push({ key: `token-${key}`, title: t(`group.${key}`), token: key, ids });
  }
  const byKind = new Map();
  for (const entry of inventory.items || []) {
    if (!byKind.has(entry.kind)) byKind.set(entry.kind, []);
    byKind.get(entry.kind).push(entry);
  }
  // Kinds with the most variants come first: that is where the mess is.
  const kindGroups = [...byKind.entries()]
    .map(([kind, list]) => ({ kind, list, total: list.reduce((n, e) => n + usageOf(e), 0) }))
    .sort((a, b) => b.list.length - a.list.length || b.total - a.total);
  for (const { kind, list } of kindGroups) {
    const ids = [...list].sort((a, b) => usageOf(b) - usageOf(a)).map((entry) => {
      entries.set(entry.id, { id: entry.id, entry, group: `kind-${kind}`, token: null });
      return entry.id;
    });
    const custom = inventory.kinds && inventory.kinds[kind] && inventory.kinds[kind].label;
    groups.push({ key: `kind-${kind}`, title: custom || label(`kind.${kind}`, kind), token: null, ids });
  }

  const cards = new Map(); // id -> { node, refresh }
  const groupNodes = new Map(); // key -> { node, refresh }
  let filter = 'all';
  let query = '';
  let sync = null;
  let status = null;

  const decisionOf = (id) => (sync.doc.items && sync.doc.items[id]) || {};
  const HAS_CONTENT = ['note', 'request', 'mergeInto', 'auto'];
  function tidy(doc, id) {
    const d = doc.items[id];
    if (!d || d.action) return;
    const empty = HAS_CONTENT.every((k) => !d[k]) && !(d.references || []).length && !(d.urls || []).length;
    if (empty) delete doc.items[id];
  }
  function edit(id, mutate) {
    sync.change((doc) => {
      doc.items = doc.items || {};
      doc.items[id] = doc.items[id] || { action: null };
      mutate(doc.items[id], doc);
      // "Retire it" is an answer to "merge / retire" only: it does not outlive a change of mind.
      if (doc.items[id].action !== 'merge') delete doc.items[id].retire;
      tidy(doc, id);
    });
    queueFinish();
  }

  function mergeProblem(id) {
    const d = decisionOf(id);
    if (d.action !== 'merge') return null;
    // "Merge / retire" with neither a target nor the word "retire" is half an answer.
    if (!d.mergeInto) return d.retire ? null : t('merge.unset');
    const self = entries.get(id);
    const target = entries.get(d.mergeInto);
    if (d.mergeInto === id) return t('merge.self');
    if (!target) return t('merge.unknown', { id: d.mergeInto });
    if (Boolean(target.token) !== Boolean(self.token) || (self.token && target.token !== self.token)) return t('merge.kind', { id: d.mergeInto });
    const targetAction = decisionOf(d.mergeInto).action;
    if (targetAction === 'merge' || targetAction === 'exception') return t('merge.targetGone', { id: d.mergeInto, action: t(`action.${targetAction}`) });
    return null;
  }

  /**
   * Where a merge ends when its target has itself been merged: the entry that stays.
   * Null when the chain ends in nothing that stays (an exception, something retired, a loop).
   */
  function mergeEnd(id) {
    const seen = new Set([id]);
    let at = decisionOf(id).mergeInto;
    for (;;) {
      if (!at || seen.has(at) || !entries.has(at)) return null;
      seen.add(at);
      const d = decisionOf(at);
      if (d.action === 'exception') return null;
      if (d.action !== 'merge') return at;
      if (!d.mergeInto) return null;
      at = d.mergeInto;
    }
  }

  // A change to one card can make another card's merge target wrong (or right again),
  // so every visible warning is checked again whenever anything changes.
  const mergeWarnings = new Map(); // id -> the function that shows or hides the warning on its card
  const twinButtons = new Map(); // leader id -> the function that redraws its "merge the twins" button

  /** The twins of a leader that still wait for a decision. None when the leader itself is going away. */
  function openTwins(leader) {
    const action = decisionOf(leader).action;
    if (action === 'merge' || action === 'exception') return [];
    return (twinsOf.get(leader) || []).filter((id) => !decisionOf(id).action);
  }
  function mergeTwins(leaders) {
    bulkChange(
      leaders.flatMap(openTwins),
      (id) => {
        edit(id, (d) => {
          d.action = 'merge';
          d.mergeInto = twinLeader.get(id).leader;
          delete d.retire;
        });
        return true;
      },
      (n) => t('bulk.done', { n }),
    );
  }

  /** A small picture of an entry, for places where it is named as a merge target. */
  function thumb(info) {
    const box = h('span', { class: 'thumb' });
    if (info.token) box.append(tokenVisual(info));
    else if (info.entry.screenshots && info.entry.screenshots.element) box.append(h('img', { src: info.entry.screenshots.element, alt: '', loading: 'lazy', decoding: 'async' }));
    return box;
  }
  const nameOf = (info) => (info.token ? info.entry.value : info.entry.name || '');

  // ---- choosing a merge target from pictures --------------------------------------------
  const picker = h('dialog', { class: 'lightbox picker' });
  document.body.append(picker);
  function openPicker(id, onPick) {
    const self = entries.get(id);
    const group = groups.find((g) => g.key === self.group);
    // What looks alike comes first: that is where a target is most likely to be.
    const near = (self.entry.similarTo || []).filter((other) => other !== id && group.ids.includes(other));
    const order = [...near, ...group.ids.filter((other) => other !== id && !near.includes(other))];
    const list = h('div', { class: 'picker-list' });
    const pick = (other) => {
      picker.close();
      onPick(other);
    };
    const row = (other) => {
      const info = entries.get(other);
      const action = decisionOf(other).action;
      // Something that is itself merged away or left alone cannot take others in.
      const gone = action === 'merge' || action === 'exception';
      const facts = [];
      if (info.entry.renderedCount !== null && info.entry.renderedCount !== undefined) facts.push(t('count.screen', { n: info.entry.renderedCount }));
      if (near.includes(other)) facts.push(self.entry.similarity && self.entry.similarity[other] !== undefined ? `${t('similar')} (${self.entry.similarity[other]})` : t('similar'));
      if (action) facts.push(describeDecision(decisionOf(other)));
      return h(
        'button',
        { type: 'button', class: 'picker-row', disabled: gone, dataset: { id: other }, on: { click: () => pick(other) } },
        thumb(info),
        h('span', { class: 'picker-text' }, h('span', {}, h('code', { class: 'card-id', text: other }), ' ', h('span', { text: nameOf(info) })), h('span', { class: 'hint', text: facts.join(' \u00B7 ') })),
      );
    };
    const draw = (query) => {
      const shown = order.filter((other) => !query || `${other} ${nameOf(entries.get(other))}`.toLowerCase().includes(query));
      put(list, ...(shown.length ? shown.map(row) : [h('p', { class: 'hint picker-none', text: t('filter.none') })]));
    };
    const search = h('input', {
      type: 'search',
      class: 'field',
      placeholder: t('picker.search'),
      'aria-label': t('picker.search'),
      on: {
        input: (event) => draw(event.target.value.trim().toLowerCase()),
        keydown: (event) => {
          if (event.key !== 'Enter') return;
          const first = list.querySelector('.picker-row:not([disabled])');
          if (first) pick(first.dataset.id);
          event.preventDefault();
        },
      },
    });
    put(
      picker,
      h('div', { class: 'lightbox-head' }, h('h2', { text: t('picker.title', { id }) }), h('button', { type: 'button', class: 'btn', text: t('close'), on: { click: () => picker.close() } })),
      h('div', { class: 'picker-tools' }, search),
      list,
    );
    draw('');
    if (!picker.open) picker.showModal();
    search.focus();
  }

  // ---- pictures and samples ---------------------------------------------------------
  function slidesFor(entry) {
    const shots = entry.screenshots;
    if (!shots) return [];
    const slides = [];
    if (shots.element) slides.push({ src: shots.element, label: t('shot.default') });
    for (const state of ['hover', 'focus', 'disabled']) {
      if (shots.states && shots.states[state]) slides.push({ src: shots.states[state], label: t(`shot.${state}`) });
    }
    if (shots.context) slides.push({ src: shots.context, label: t('shot.context') });
    return slides;
  }

  function tokenVisual(info) {
    const { entry, token } = info;
    const box = h('div', { class: `sample sample-${token}` });
    if (token === 'color') {
      const chip = h('span', { class: 'swatch' });
      chip.style.backgroundColor = entry.value;
      box.append(chip);
    } else if (token === 'type') {
      const text = h('span', { class: 'sample-text', text: entry.sample || t('sample.text') });
      if (entry.property === 'font-family') text.style.fontFamily = entry.value;
      else text.style.fontSize = entry.value;
      box.append(text);
    } else if (token === 'spacing') {
      const bar = h('span', { class: 'sample-bar' });
      bar.style.width = `${Math.min(parseFloat(entry.value) || 0, 220)}px`;
      box.append(bar);
    } else if (token === 'radius') {
      const shape = h('span', { class: 'sample-shape' });
      shape.style.borderRadius = entry.value;
      box.append(shape);
    } else if (token === 'shadow') {
      const shape = h('span', { class: 'sample-shape sample-shape-plain' });
      shape.style.boxShadow = entry.value;
      box.append(shape);
    }
    return box;
  }

  function figure(info) {
    const { id, entry } = info;
    if (info.token) return tokenVisual(info);
    const slides = slidesFor(entry);
    if (!slides.length) {
      const mine = () => (sync.doc.captures || []).map((c, i) => ({ c, i })).filter((x) => x.c.itemId === id);
      return h(
        'div',
        { class: 'shot shot-missing', dataset: { pasteScope: '' } },
        h('p', { class: 'shot-missing-title', text: t('shot.missing') }),
        entry.captureNote ? h('p', { class: 'hint', text: entry.captureNote }) : null,
        attachments({
          sync,
          item: `capture-${id}`,
          label: t('shot.paste'),
          get: () => mine().map((x) => x.c),
          add: (ref) => sync.change((doc) => (doc.captures = doc.captures || []).push({ itemId: id, ...ref })),
          removeAt: (index) => sync.change((doc) => doc.captures.splice(mine()[index].i, 1)),
          setNote: (index, text) =>
            sync.change((doc) => {
              doc.captures[mine()[index].i].note = text;
            }),
        }),
      );
    }
    const states = slides.slice(1).filter((s) => s.label !== t('shot.context'));
    return h(
      'div',
      { class: 'shot-wrap' },
      h(
        'button',
        { type: 'button', class: 'shot', 'aria-label': t('enlarge'), on: { click: () => openLightbox(slides, 0) } },
        trueSize(h('img', { src: slides[0].src, alt: `${id} ${entry.name || ''}`.trim(), loading: 'lazy', decoding: 'async' })),
      ),
      states.length
        ? h(
            'div',
            { class: 'shot-states' },
            states.map((slide) =>
              h(
                'button',
                { type: 'button', class: 'shot-state', on: { click: () => openLightbox(slides, slides.indexOf(slide)) } },
                h('img', { src: slide.src, alt: slide.label, loading: 'lazy', decoding: 'async' }),
                h('span', { text: slide.label }),
              ),
            ),
          )
        : null,
    );
  }

  // ---- one card -----------------------------------------------------------------------
  function describeDecision(d) {
    if (!d || !d.action) return t('undecided');
    if (d.action !== 'merge') return t(`action.${d.action}`);
    return d.mergeInto ? t('merge.into', { id: d.mergeInto }) : d.retire ? t('merge.retire') : t('merge.unset.short');
  }

  function suggestionLine(info) {
    const s = info.entry.suggestion;
    if (!s || !s.action) return null;
    const what = s.action === 'merge' ? (s.mergeInto ? t('merge.into', { id: s.mergeInto }) : t('merge.retire')) : t(`action.${s.action}`);
    return h(
      'p',
      { class: 'suggestion' },
      h('span', { class: 'suggestion-what', text: t('suggestion', { what }) }),
      s.reason ? h('span', { class: 'suggestion-why', text: s.reason }) : null,
    );
  }

  function applySuggestion(id) {
    const s = entries.get(id).entry.suggestion;
    if (!s || !s.action) return false;
    edit(id, (d, doc) => {
      d.action = s.action;
      if (s.action === 'merge') {
        d.mergeInto = s.mergeInto || '';
        if (s.mergeInto) delete d.retire;
        else d.retire = true;
      }
      // "Adjust" and "redesign" need words. The suggestion came with its reason, so taking it
      // takes those words too; they stand in the field for the user to change.
      if (s.action === 'adjust' && !d.note && s.reason) d.note = s.reason;
      if (s.action === 'redesign' && !d.request && !d.auto && s.reason) d.request = s.reason;
      if (doc.needsReview) delete doc.needsReview[id];
    });
    // The suggestion was written before anything was decided. If its target has been merged
    // since, follow that to the entry that stays, so one click never builds a chain.
    const end = mergeEnd(id);
    if (end && end !== decisionOf(id).mergeInto) edit(id, (d) => (d.mergeInto = end));
    return true;
  }

  function buildCard(info) {
    const { id, entry } = info;
    const node = h('article', { class: `card${info.token ? ' card-token' : ''}`, tabindex: '0', id: `c-${id}`, dataset: { id } });
    const notices = h('div', { class: 'notices' });
    const choices = h('div', { class: 'choices', role: 'group', 'aria-label': t('choices.label', { id }) });
    const form = h('div', { class: 'card-form', dataset: { pasteScope: '' } });

    const counts = [];
    if (entry.usageCount !== null && entry.usageCount !== undefined) counts.push(t('count.code', { n: entry.usageCount }));
    if (entry.renderedCount !== null && entry.renderedCount !== undefined) counts.push(t('count.screen', { n: entry.renderedCount }));
    // What a value is used for: a white used as text is another decision than a white used as a background.
    const roles = Object.entries(entry.roles || {}).sort((a, b) => b[1] - a[1]);
    const where = [];
    if ((entry.files || []).length) where.push(h('div', {}, h('span', { class: 'meta-label', text: t('meta.files') }), h('ul', {}, entry.files.map((f) => h('li', {}, h('code', { text: f }))))));
    if ((entry.urls || []).length) where.push(h('div', {}, h('span', { class: 'meta-label', text: t('meta.screens') }), h('ul', {}, entry.urls.map((u) => h('li', {}, h('code', { text: u }))))));
    const chipFor = (other) =>
      h('button', {
        type: 'button',
        class: 'chip',
        text: entry.similarity && entry.similarity[other] !== undefined ? `${other} (${entry.similarity[other]})` : other,
        on: { click: () => reveal(other) },
      });
    const near = entry.similarTo || [];
    const similar = near.slice(0, 3).map(chipFor);
    if (near.length > 3) {
      // The nearest three are enough at a glance; the rest open on request.
      const more = h('button', {
        type: 'button',
        class: 'chip chip-more',
        text: `+${near.length - 3}`,
        on: { click: () => more.replaceWith(...near.slice(3).map(chipFor)) },
      });
      similar.push(more);
    }
    const stateNotes = Object.entries(entry.stateNotes || {}).filter(([, v]) => v !== 'not applicable');
    const twin = twinLeader.get(id);
    const twinLine = twinsOf.has(id) ? h('p', { class: 'twins', hidden: true }) : null;
    if (twinLine) {
      twinButtons.set(id, () => {
        const open = openTwins(id).length;
        twinLine.hidden = open === 0;
        put(twinLine, open ? h('button', { type: 'button', class: 'btn', text: t('twins.merge', { n: open }), on: { click: () => mergeTwins([id]) } }) : null);
      });
    }

    node.append(
      figure(info),
      h(
        'div',
        { class: 'card-body' },
        h(
          'header',
          { class: 'card-head' },
          h('code', { class: 'card-id', text: id }),
          h('span', { class: 'card-name', text: info.token ? entry.value : entry.name || '' }),
        ),
        info.token && entry.property ? h('p', { class: 'hint', text: entry.property }) : null,
        counts.length ? h('p', { class: 'counts' }, counts.map((c) => h('span', { text: c }))) : null,
        roles.length ? h('p', { class: 'counts roles' }, roles.map(([role, n]) => h('span', { text: `${label(`role.${role}`, role)} ${n}` }))) : null,
        entry.countNote ? h('p', { class: 'hint', text: entry.countNote }) : null,
        stateNotes.length
          ? h('p', { class: 'hint', text: stateNotes.map(([k, v]) => `${label(`shot.${k}`, k)}: ${label(`state.${v}`, v)}`).join('; ') })
          : null,
        twin ? h('p', { class: 'hint', text: t('twins.of', { id: twin.leader, d: twin.distance }) }) : null,
        similar.length ? h('p', { class: 'similar' }, h('span', { class: 'meta-label', text: t('similar') }), similar) : null,
        twinLine,
        (entry.overlaps || []).length
          ? h('p', { class: 'similar' }, h('span', { class: 'meta-label', text: t('overlaps') }), entry.overlaps.map((other) => h('button', { type: 'button', class: 'chip', text: other, on: { click: () => reveal(other) } })))
          : null,
        where.length ? h('details', { class: 'meta' }, h('summary', { text: t('meta.where') }), where) : null,
        suggestionLine(info),
        notices,
        choices,
        form,
      ),
    );

    const noteField = (key, labelKey, placeholderKey, rows) =>
      h(
        'label',
        { class: 'field-row' },
        h('span', { class: 'field-label', text: t(labelKey) }),
        h('textarea', {
          class: 'field',
          rows: String(rows || 2),
          placeholder: placeholderKey ? t(placeholderKey) : null,
          value: decisionOf(id)[key] || '',
          on: { input: (event) => edit(id, (d) => (d[key] = event.target.value)) },
        }),
      );
    const pictures = () =>
      attachments({
        sync,
        item: id,
        get: () => decisionOf(id).references || [],
        add: (ref) => edit(id, (d) => (d.references = d.references || []).push(ref)),
        removeAt: (index) => edit(id, (d) => d.references.splice(index, 1)),
        setNote: (index, text) => edit(id, (d) => (d.references[index].note = text)),
      });

    function renderForm() {
      const d = decisionOf(id);
      put(form);
      if (!d.action) return;
      form.append(h('p', { class: 'hint choice-help', text: t(`action.${d.action}.help`) }));
      if (d.action === 'adopt' || d.action === 'exception') {
        form.append(noteField('note', 'field.note', null, 1));
      } else if (d.action === 'adjust') {
        form.append(noteField('note', 'field.adjust', 'field.adjust.placeholder', 2), pictures());
      } else if (d.action === 'redesign') {
        form.append(
          noteField('request', 'field.request', 'field.request.placeholder', 3),
          h(
            'label',
            { class: 'check' },
            h('input', { type: 'checkbox', checked: Boolean(d.auto), on: { change: (event) => edit(id, (x) => (x.auto = event.target.checked)) } }),
            h('span', { text: t('field.auto') }),
          ),
          h(
            'label',
            { class: 'field-row' },
            h('span', { class: 'field-label', text: t('field.urls') }),
            h('textarea', {
              class: 'field',
              rows: '1',
              placeholder: 'https://',
              value: (d.urls || []).join('\n'),
              on: { input: (event) => edit(id, (x) => (x.urls = event.target.value.split('\n').map((s) => s.trim()).filter(Boolean))) },
            }),
          ),
          pictures(),
        );
      } else if (d.action === 'merge') {
        const problem = h('p', { class: 'problem' });
        const target = h('div', { class: 'merge-target' });
        const showProblem = () => {
          const text = mergeProblem(id);
          problem.textContent = text || '';
          problem.hidden = !text;
        };
        const setTarget = (value) => {
          edit(id, (x) => {
            x.mergeInto = value;
            if (value) delete x.retire;
            else x.retire = true;
          });
          showTarget();
          refreshSummary();
          target.querySelector('.pick-target').focus();
        };
        const showTarget = () => {
          const now = decisionOf(id);
          const other = now.mergeInto ? entries.get(now.mergeInto) : null;
          put(
            target,
            h('span', { class: 'field-label', text: t('field.mergeInto') }),
            now.mergeInto
              ? h('span', { class: 'merge-chosen' }, other ? thumb(other) : null, h('code', { class: 'card-id', text: now.mergeInto }), other ? h('span', { text: nameOf(other) }) : null)
              : h('span', { class: 'merge-chosen', text: now.retire ? t('merge.retire.long') : t('merge.none') }),
            h(
              'span',
              { class: 'merge-buttons' },
              h('button', { type: 'button', class: 'btn pick-target', text: now.mergeInto ? t('merge.change') : t('merge.pick'), on: { click: () => openPicker(id, setTarget) } }),
              now.retire && !now.mergeInto ? null : h('button', { type: 'button', class: 'btn retire', text: t('merge.retire.do'), on: { click: () => setTarget('') } }),
            ),
          );
          showProblem();
        };
        form.append(target, problem, noteField('note', 'field.note', null, 1));
        mergeWarnings.set(id, showProblem);
        showTarget();
      }
    }

    function renderChoices() {
      const d = decisionOf(id);
      node.dataset.action = d.action || 'none';
      put(choices, 
        ...ACTIONS.map((action, index) =>
          h(
            'button',
            {
              type: 'button',
              class: `choice tone-${action}${d.action === action ? ' is-on' : ''}`,
              'aria-pressed': d.action === action ? 'true' : 'false',
              title: `${t(`action.${action}.help`)} (${index + 1})`,
              on: { click: () => choose(id, action) },
            },
            t(`action.${action}`),
          ),
        ),
      );
    }

    function renderNotices() {
      put(notices);
      const review = sync.doc.needsReview && sync.doc.needsReview[id];
      if (review) {
        notices.append(h('p', { class: 'notice', text: t('notice.changed', { was: describeDecision(review.previous) }) }));
      }
      const conflict = sync.conflicts[`items.${id}`];
      if (conflict !== undefined) {
        notices.append(
          h(
            'p',
            { class: 'notice notice-strong' },
            h('span', { text: t('notice.conflict', { theirs: describeDecision(conflict) }) }),
            h('button', { type: 'button', class: 'link', text: t('conflict.mine'), on: { click: () => settle('mine') } }),
            h('button', { type: 'button', class: 'link', text: t('conflict.theirs'), on: { click: () => settle('theirs') } }),
          ),
        );
      }
    }
    function settle(keep) {
      sync.resolveConflict(`items.${id}`, keep);
      refresh();
      refreshSummary();
    }

    function refresh() {
      renderNotices();
      renderChoices();
      renderForm();
    }
    refresh();
    return { node, refresh };
  }

  function choose(id, action) {
    edit(id, (d, doc) => {
      d.action = d.action === action ? null : action;
      if (d.action === 'merge' && d.mergeInto === undefined) {
        const s = entries.get(id).entry.suggestion;
        d.mergeInto = (s && s.action === 'merge' && s.mergeInto) || '';
        if (s && s.action === 'merge' && !s.mergeInto) d.retire = true;
      }
      if (doc.needsReview) delete doc.needsReview[id];
    });
    cards.get(id).refresh();
    refreshSummary();
  }

  function reveal(id) {
    const card = cards.get(id);
    if (!card) return;
    const fold = card.node.closest('details');
    if (fold) fold.open = true;
    card.node.hidden = false;
    card.node.scrollIntoView({ block: 'center' });
    card.node.focus({ preventScroll: true });
    card.node.classList.add('is-flash');
    setTimeout(() => card.node.classList.remove('is-flash'), 1200);
  }

  // ---- groups ---------------------------------------------------------------------------
  function buildGroup(group) {
    const common = [];
    const rare = [];
    for (const id of group.ids) (usageOf(entries.get(id).entry) <= 1 ? rare : common).push(id);
    // A group where everything is used once has nothing to fold away.
    const folded = common.length ? rare : [];
    const shown = common.length ? common : rare;

    const makeCard = (id) => {
      const card = buildCard(entries.get(id));
      cards.set(id, card);
      return card.node;
    };
    const count = h('span', { class: 'group-count' });
    const bulk = h('button', { type: 'button', class: 'btn bulk-suggestions', on: { click: () => useSuggestions(group) } });
    const leaders = group.ids.filter((id) => twinsOf.has(id));
    const twins = leaders.length ? h('button', { type: 'button', class: 'btn bulk-twins', on: { click: () => mergeTwins(leaders) } }) : null;
    const node = h(
      'section',
      { class: 'group', id: `g-${group.key}` },
      h('header', { class: 'group-head' }, h('h2', { text: group.title }), count, twins, bulk),
      group.token ? h('p', { class: 'hint group-hint', text: t(`group.${group.token}.hint`) }) : null,
      h('div', { class: 'cards' }, shown.map(makeCard)),
      folded.length
        ? h(
            'details',
            { class: 'fold' },
            h('summary', { text: t('fold.once', { n: folded.length }) }),
            h('p', {}, h('button', { type: 'button', class: 'btn', text: t('fold.exception'), on: { click: () => exceptAll(folded) } })),
            h('div', { class: 'cards' }, folded.map(makeCard)),
          )
        : null,
    );
    const refresh = () => {
      // Never leave something that needs attention folded away.
      const fold = node.querySelector('details.fold');
      const flagged = (id) => (sync.doc.needsReview && sync.doc.needsReview[id]) || sync.conflicts[`items.${id}`] !== undefined;
      if (fold && folded.some(flagged)) fold.open = true;
      const decided = group.ids.filter((id) => decisionOf(id).action).length;
      count.textContent = t('progress', { done: decided, total: group.ids.length });
      const open = group.ids.filter((id) => !decisionOf(id).action && entries.get(id).entry.suggestion && entries.get(id).entry.suggestion.action).length;
      bulk.hidden = open === 0;
      bulk.textContent = t('bulk.suggestions', { n: open });
      if (twins) {
        const waiting = leaders.reduce((n, id) => n + openTwins(id).length, 0);
        twins.hidden = waiting === 0;
        twins.textContent = t('twins.mergeAll', { n: waiting });
      }
    };
    return { node, refresh };
  }

  function bulkChange(ids, apply, message, settle) {
    const before = new Map(ids.map((id) => [id, sync.doc.items[id] ? JSON.parse(JSON.stringify(sync.doc.items[id])) : undefined]));
    let changed = ids.filter((id) => apply(id));
    if (settle) changed = settle(changed, before);
    if (!changed.length) return;
    changed.forEach((id) => cards.get(id).refresh());
    refreshSummary();
    toast(message(changed.length), {
      action: {
        label: t('undo'),
        run: () => {
          sync.change((doc) => {
            for (const id of changed) {
              if (before.get(id) === undefined) delete doc.items[id];
              else doc.items[id] = before.get(id);
            }
          });
          changed.forEach((id) => cards.get(id).refresh());
          refreshSummary();
        },
      },
    });
  }
  function useSuggestions(group) {
    bulkChange(
      group.ids.filter((id) => !decisionOf(id).action),
      applySuggestion,
      (n) => t('bulk.done', { n }),
      // Suggestions can point at each other. Once all are in, send every merge to where it
      // ends; one that ends in nothing that stays is left for the user to decide by hand.
      (changed, before) =>
        changed.filter((id) => {
          const d = decisionOf(id);
          if (d.action !== 'merge' || !d.mergeInto) return true;
          const end = mergeEnd(id);
          if (end) {
            if (end !== d.mergeInto) edit(id, (x) => (x.mergeInto = end));
            return true;
          }
          sync.change((doc) => {
            if (before.get(id) === undefined) delete doc.items[id];
            else doc.items[id] = before.get(id);
          });
          cards.get(id).refresh();
          return false;
        }),
    );
  }
  function exceptAll(ids) {
    bulkChange(
      ids.filter((id) => !decisionOf(id).action),
      (id) => {
        edit(id, (d) => (d.action = 'exception'));
        return true;
      },
      (n) => t('bulk.done', { n }),
    );
  }

  // ---- sections around the list -----------------------------------------------------------
  function directionSection() {
    const node = h('section', { class: 'panel', id: 'direction' });
    const render = () => {
      const current = sync.doc.direction || null;
      // What each choice leads to stands at the choice itself, for both at once, so they can be compared
      // before choosing: what becomes of the sorting, what the agent does next, what there will be to look at.
      const option = (value) =>
        h(
          'label',
          { class: `pick${current === value ? ' is-on' : ''}` },
          h('input', {
            type: 'radio',
            name: 'direction',
            value,
            checked: current === value,
            // The name stays the title alone; the rest is read as the description.
            'aria-labelledby': `direction-${value}-title`,
            'aria-describedby': `direction-${value}-text direction-${value}-next`,
            on: {
              change: () => {
                sync.change((doc) => (doc.direction = value));
                render();
                refreshSummary();
              },
            },
          }),
          h('span', { class: 'pick-title', id: `direction-${value}-title`, text: t(`direction.${value}`) }),
          h('span', { class: 'pick-text', id: `direction-${value}-text`, text: t(`direction.${value}.help`) }),
          h(
            'span',
            { class: 'pick-next', id: `direction-${value}-next`, dataset: { direction: value } },
            ['sorting', 'next', 'look'].map((part) =>
              h('span', { class: 'pick-line', dataset: { part } }, h('span', { class: 'pick-lead', text: t(`direction.lead.${part}`) }), h('span', { class: 'pick-then', text: t(`direction.${value}.${part}`) })),
            ),
          ),
        );
      put(node, 
        h('h2', { text: t('direction.title') }),
        h('p', { class: 'hint', text: t('direction.why') }),
        h('div', { class: 'picks' }, option('keep'), option('renew')),
        h('p', { class: 'hint direction-change', text: t('direction.change') }),
        current === 'renew' ? h('p', { class: 'notice', text: t('direction.renew.note') }) : null,
      );
    };
    render();
    return { node, refresh: render };
  }

  function listSection(id, key, fields) {
    // A small editable list: parts to add, or notes about the inventory itself.
    const node = h('section', { class: 'panel', id });
    const render = () => {
      const rows = sync.doc[key] || [];
      put(node, 
        h('h2', { text: t(`${key}.title`) }),
        h('p', { class: 'hint', text: t(`${key}.help`) }),
        ...rows.map((row, index) =>
          h(
            'div',
            { class: 'row', dataset: { pasteScope: '' } },
            ...fields.map((field) =>
              h(
                'label',
                { class: 'field-row' },
                h('span', { class: 'field-label', text: t(`${key}.${field.name}`) }),
                h(field.long ? 'textarea' : 'input', {
                  class: 'field',
                  type: field.long ? null : 'text',
                  rows: field.long ? '2' : null,
                  value: row[field.name] || '',
                  on: { input: (event) => sync.change((doc) => (doc[key][index][field.name] = event.target.value)) },
                }),
              ),
            ),
            key === 'additions'
              ? attachments({
                  sync,
                  item: 'addition',
                  get: () => (sync.doc[key][index] && sync.doc[key][index].references) || [],
                  add: (ref) => sync.change((doc) => (doc[key][index].references = doc[key][index].references || []).push(ref)),
                  removeAt: (i) => sync.change((doc) => doc[key][index].references.splice(i, 1)),
                  setNote: (i, text) => sync.change((doc) => (doc[key][index].references[i].note = text)),
                })
              : null,
            h('button', {
              type: 'button',
              class: 'btn btn-quiet',
              text: t('remove'),
              on: {
                click: () => {
                  sync.change((doc) => doc[key].splice(index, 1));
                  render();
                },
              },
            }),
          ),
        ),
        h('button', {
          type: 'button',
          class: 'btn',
          text: t(`${key}.add`),
          on: {
            click: () => {
              sync.change((doc) => (doc[key] = doc[key] || []).push(Object.fromEntries(fields.map((f) => [f.name, '']))));
              render();
              const inputs = node.querySelectorAll('.row:last-of-type .field');
              if (inputs.length) inputs[0].focus();
            },
          },
        }),
      );
    };
    render();
    return { node, refresh: render };
  }

  // ---- before the user leaves -------------------------------------------------------------
  const LISTED = 12; // more than this many entries are counted, not named
  function finishSection() {
    const node = h('section', { class: 'panel', id: 'finish' });
    const chips = (ids) => [
      ...ids.slice(0, LISTED).map((id) => h('button', { type: 'button', class: 'chip', text: id, on: { click: () => reveal(id) } })),
      ids.length > LISTED ? h('span', { class: 'hint', text: t('finish.more', { n: ids.length - LISTED }) }) : null,
    ];
    const line = (key, ids) => (ids.length ? h('li', {}, h('span', { text: t(key, { n: ids.length }) }), ...chips(ids)) : null);
    const refresh = () => {
      const undecided = [];
      const open = { adjust: [], redesign: [], target: [], waiting: [], retired: [] };
      for (const id of entries.keys()) {
        const d = decisionOf(id);
        if (!d.action) {
          undecided.push(id);
          continue;
        }
        const said = Boolean(d.note || d.request || (d.references || []).length || (d.urls || []).length);
        if (d.action === 'adjust' && !said) open.adjust.push(id);
        if (d.action === 'redesign' && !said && !d.auto) open.redesign.push(id);
        if (d.action === 'merge') {
          if (mergeProblem(id)) open.target.push(id);
          else if (!d.mergeInto) open.retired.push(id);
          else if (!decisionOf(d.mergeInto).action) open.waiting.push(id);
        }
      }
      const checks = [
        sync.doc.direction ? null : h('li', {}, h('span', { text: t('finish.direction') }), h('a', { class: 'chip', href: '#direction', text: t('direction.title') })),
        line('finish.target', open.target),
        line('finish.adjust', open.adjust),
        line('finish.redesign', open.redesign),
        line('finish.waiting', open.waiting),
        line('finish.retired', open.retired),
      ].filter(Boolean);
      put(
        node,
        h('h2', { text: t('finish.title') }),
        undecided.length
          ? h(
              'p',
              { class: 'similar' },
              h('span', { text: t('finish.undecided', { n: undecided.length }) }),
              ...chips(undecided),
              h('button', {
                type: 'button',
                class: 'btn btn-quiet',
                text: t('finish.showUndecided'),
                on: {
                  click: () => {
                    clearFilter();
                    tools.chips.querySelectorAll('.chip')[1].click();
                    $('#main .tools').scrollIntoView({ block: 'start' });
                  },
                },
              }),
            )
          : h('p', { text: t('finish.allDecided') }),
        checks.length ? h('div', { class: 'finish-checks' }, h('p', { class: 'meta-label', text: t('finish.checks') }), h('ul', {}, checks)) : null,
        h('p', { class: 'finish-next', text: sync.mode === 'server' ? t('finish.tell') : t('finish.tell.file') }),
      );
    };
    return { node, refresh };
  }
  let finish = null;
  // Typing a note changes what the closing panel has to say; it is redrawn a moment after the last key.
  let finishTimer = null;
  function queueFinish() {
    if (!finish) return;
    clearTimeout(finishTimer);
    finishTimer = setTimeout(() => finish.refresh(), 200);
  }

  // ---- summary, filter, rail ---------------------------------------------------------------
  const summary = { meterSlot: h('div', { class: 'meter-slot' }), text: h('span', { class: 'progress-text' }), rail: new Map() };

  function refreshSummary() {
    const counts = Object.fromEntries(ACTIONS.map((a) => [a, 0]));
    let problems = 0;
    for (const id of entries.keys()) {
      const action = decisionOf(id).action;
      if (action) counts[action]++;
      if (mergeProblem(id)) problems++;
    }
    const decided = ACTIONS.reduce((n, a) => n + counts[a], 0);
    put(summary.meterSlot, 
      meter(ACTIONS.map((a) => ({ tone: a, count: counts[a], label: t(`action.${a}`) })), entries.size),
    );
    summary.text.textContent = t('progress', { done: decided, total: entries.size }) + (problems ? ` ${t('problems', { n: problems })}` : '');
    for (const show of mergeWarnings.values()) show();
    for (const draw of twinButtons.values()) draw();
    for (const group of groups) {
      groupNodes.get(group.key).refresh();
      const done = group.ids.filter((id) => decisionOf(id).action).length;
      const item = summary.rail.get(group.key);
      item.count.textContent = `${done}/${group.ids.length}`;
      item.link.classList.toggle('is-done', done === group.ids.length);
    }
    if (finish) finish.refresh();
    applyFilter();
  }

  function matches(id) {
    const info = entries.get(id);
    const action = decisionOf(id).action || null;
    if (filter === 'undecided' && action) return false;
    if (filter !== 'all' && filter !== 'undecided' && action !== filter) return false;
    if (!query) return true;
    const text = `${id} ${info.entry.name || ''} ${info.entry.value || ''} ${(info.entry.files || []).join(' ')}`.toLowerCase();
    return text.includes(query);
  }
  const tools = { chips: null, search: null, none: null };
  function clearFilter() {
    filter = 'all';
    query = '';
    tools.search.value = '';
    tools.chips.querySelectorAll('.chip').forEach((chip, index) => chip.classList.toggle('is-on', index === 0));
    applyFilter();
  }
  function applyFilter() {
    const narrowed = filter !== 'all' || Boolean(query);
    let shown = 0;
    for (const group of groups) {
      let visible = 0;
      for (const id of group.ids) {
        const show = matches(id);
        cards.get(id).node.hidden = !show;
        if (show) visible++;
      }
      shown += visible;
      const node = groupNodes.get(group.key).node;
      node.hidden = visible === 0;
      const fold = node.querySelector('details.fold');
      if (fold && narrowed) fold.open = true;
    }
    if (tools.none) tools.none.hidden = shown > 0;
  }

  function buildBar() {
    status = statusWidget(sync, t('export.help'));
    const coverage = inventory.coverage;
    const missed = coverage && coverage.missed && coverage.missed.length
      ? h(
          'details',
          { class: 'coverage-missed' },
          h('summary', { text: t('coverage.missed', { n: coverage.missed.length }) }),
          h('ul', {}, coverage.missed.map((m) => h('li', {}, h('code', { text: m.url }), ` ${m.reason || ''}`))),
        )
      : null;
    const leftOut = (data.leftOut || []).length
      ? h(
          'details',
          { class: 'coverage-missed' },
          h('summary', { text: t('coverage.leftOut', { n: data.leftOut.length }) }),
          h('ul', {}, data.leftOut.map((x) => h('li', {}, h('strong', { text: x.name || x.url }), x.reason ? ` ${x.reason}` : ''))),
        )
      : null;
    put($('#bar'), 
      h(
        'div',
        { class: 'bar-row' },
        h(
          'div',
          { class: 'bar-title' },
          h('h1', { text: t('review.title') }),
          coverage ? h('p', { class: 'coverage' }, t('coverage', { done: coverage.screensCaptured, total: coverage.screensTotal }), missed, leftOut) : null,
        ),
        h('div', { class: 'bar-progress' }, summary.text, summary.meterSlot),
        status.node,
      ),
    );
  }

  function buildFilter() {
    const options = ['all', 'undecided', ...ACTIONS];
    const select = h(
      'div',
      { class: 'filter', role: 'group', 'aria-label': t('filter.label') },
      options.map((value) =>
        h('button', {
          type: 'button',
          class: `chip${value === filter ? ' is-on' : ''}`,
          text: value === 'all' ? t('filter.all') : value === 'undecided' ? t('undecided') : t(`action.${value}`),
          on: {
            click: (event) => {
              filter = value;
              select.querySelectorAll('.chip').forEach((chip) => chip.classList.toggle('is-on', chip === event.currentTarget));
              applyFilter();
            },
          },
        }),
      ),
    );
    const search = h('input', {
      type: 'search',
      class: 'field search',
      placeholder: t('filter.search'),
      'aria-label': t('filter.search'),
      on: {
        input: (event) => {
          query = event.target.value.trim().toLowerCase();
          applyFilter();
        },
      },
    });
    // The five choices are explained once, here, and again on a card when one is chosen.
    const legend = h(
      'ul',
      { class: 'legend', 'aria-label': t('legend.label') },
      ACTIONS.map((action) => h('li', { class: `tone-${action}` }, h('span', { class: 'legend-mark' }), h('strong', { text: t(`action.${action}`) }), h('span', { text: t(`action.${action}.help`) }))),
    );
    tools.chips = select;
    tools.search = search;
    tools.none = h('p', { class: 'panel filter-none', hidden: true }, h('span', { text: t('filter.none') }), h('button', { type: 'button', class: 'btn', text: t('filter.clear'), on: { click: clearFilter } }));
    return h('div', { class: 'tools' }, legend, select, search, h('p', { class: 'hint keys', text: t('keys.help') }), tools.none);
  }

  function buildRail(extra) {
    const rail = $('#rail');
    const links = [];
    for (const section of extra) links.push(h('a', { href: `#${section.id}`, text: section.title }));
    let lastToken = undefined;
    for (const group of groups) {
      const isToken = Boolean(group.token);
      if (isToken !== lastToken) {
        links.push(h('p', { class: 'rail-heading', text: isToken ? t('rail.values') : t('rail.parts') }));
        lastToken = isToken;
      }
      const count = h('span', { class: 'rail-count' });
      const link = h('a', { href: `#g-${group.key}` }, h('span', { text: group.title }), count);
      summary.rail.set(group.key, { link, count });
      links.push(link);
    }
    put(rail, ...links);
  }

  // ---- keyboard -------------------------------------------------------------------------------
  function visibleCards() {
    return [...document.querySelectorAll('.card')].filter((node) => !node.hidden && node.offsetParent !== null);
  }
  document.addEventListener('keydown', (event) => {
    if (event.metaKey || event.ctrlKey || event.altKey) return;
    const target = event.target;
    if (/^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName) || target.isContentEditable) return;
    if (target.closest && target.closest('dialog')) return;
    const card = target.closest && target.closest('.card');
    if (event.key === 'j' || event.key === 'k') {
      const list = visibleCards();
      if (!list.length) return;
      const index = card ? list.indexOf(card) : -1;
      const next = list[Math.max(0, Math.min(list.length - 1, index + (event.key === 'j' ? 1 : -1)))];
      next.focus();
      next.scrollIntoView({ block: 'nearest' });
      event.preventDefault();
      return;
    }
    if (!card || $('#lightbox').open) return;
    const id = card.dataset.id;
    if (/^[1-5]$/.test(event.key)) {
      choose(id, ACTIONS[Number(event.key) - 1]);
      card.focus();
      event.preventDefault();
    } else if (event.key === '0') {
      const current = decisionOf(id).action;
      if (current) choose(id, current);
      card.focus();
      event.preventDefault();
    } else if (event.key === 's') {
      if (applySuggestion(id)) {
        cards.get(id).refresh();
        refreshSummary();
      }
      event.preventDefault();
    }
  });

  // ---- start -------------------------------------------------------------------------------------
  async function start() {
    const staleBanner = h('p', { class: 'notice notice-strong', hidden: true }, h('span', { text: t('stale') }), h('button', { type: 'button', class: 'link', text: t('reload'), on: { click: () => location.reload() } }));
    let sections = null;
    sync = await createSync({
      name: 'decisions',
      mapKeys: ['items', 'needsReview', 'removed'],
      onStatus: (value) => status && status.update(value),
      onStale: () => {
        staleBanner.hidden = false;
      },
      onRemote: (merged) => {
        const touched = new Set();
        for (const key of [...merged.remoteChanges, ...Object.keys(merged.conflicts)]) {
          const [group, id] = key.split('.');
          if ((group === 'items' || group === 'needsReview') && cards.has(id)) touched.add(id);
          else if (sections && sections[group] && !sections[group].node.contains(document.activeElement)) sections[group].refresh();
        }
        for (const id of touched) {
          const card = cards.get(id);
          // Do not redraw the card someone is typing in; its notice will show on the next change.
          if (!card.node.contains(document.activeElement) || sync.conflicts[`items.${id}`] !== undefined) card.refresh();
        }
        refreshSummary();
        if (merged.remoteChanges.length) toast(t('remote.updated', { n: merged.remoteChanges.length }));
      },
    }).init(data.decisions);

    buildBar();
    status.update(sync.status);

    const direction = directionSection();
    const additions = listSection('additions', 'additions', [{ name: 'name' }, { name: 'request', long: true }]);
    const notes = listSection('inventory-notes', 'inventoryNotes', [{ name: 'note', long: true }]);
    sections = { direction, additions, inventoryNotes: notes };
    finish = finishSection();

    const main = $('#main');
    put(main, 
      h(
        'section',
        { class: 'intro' },
        h('p', { text: t('review.intro') }),
        h('p', { class: 'hint', text: t('privacy') }),
        sync.mode !== 'server' ? h('p', { class: 'notice', text: t('mode.file') }) : null,
        window.UIU.store.isBroken() ? h('p', { class: 'notice notice-strong', text: t('storage.broken') }) : null,
        staleBanner,
      ),
      direction.node,
      buildFilter(),
    );
    for (const group of groups) {
      const built = buildGroup(group);
      groupNodes.set(group.key, built);
      main.append(built.node);
    }
    main.append(additions.node, notes.node, finish.node);
    buildRail([{ id: 'direction', title: t('direction.title') }]);
    $('#rail').append(h('p', { class: 'rail-heading', text: t('rail.more') }), h('a', { href: '#additions', text: t('additions.title') }), h('a', { href: '#inventory-notes', text: t('inventoryNotes.title') }), h('a', { href: '#finish', text: t('finish.title') }));
    if (data.hasProposals) $('#rail').append(h('a', { href: 'proposals.html', text: t('proposals.title') }));
    refreshSummary();
    document.title = t('review.title');
  }

  start().catch((err) => fatal(`${t('boot.error')} ${err && err.message ? err.message : err}`));
})();
