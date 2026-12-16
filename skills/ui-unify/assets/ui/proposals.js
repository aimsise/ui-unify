// The proposals page: compare the options for each item and answer.
(function () {
  'use strict';
  const { data, t, h, $, put, toast, createSync, attachments, openLightbox, imageSrc, statusWidget, meter, fatal } = window.UIU;
  if (!data || !data.proposals) {
    fatal(t('boot.nodata') === 'boot.nodata' ? 'This page has no data yet.' : t('boot.nodata'));
    return;
  }

  const VERDICTS = ['approve', 'revise', 'reject_all', 'later', 'revert'];
  const NEEDS_OPTION = new Set(['approve', 'revise']);
  const inventory = data.inventory || {};
  const decisions = data.decisions || { items: {} };
  const byId = new Map();
  for (const entry of inventory.items || []) byId.set(entry.id, entry);
  for (const list of Object.values(inventory.tokens || {})) for (const entry of list) byId.set(entry.id, entry);

  const ids = Object.keys(data.proposals.items || {});
  const proposalOf = (id) => data.proposals.items[id];
  const latestOf = (id) => {
    const rounds = proposalOf(id).rounds || [];
    return rounds[rounds.length - 1] || { round: 0, options: [] };
  };
  const isClosed = (id) => ['decided', 'reverted'].includes(proposalOf(id).status);
  let sync = null;
  let status = null;
  const sections = new Map();
  const summary = { meterSlot: h('div', { class: 'meter-slot' }), text: h('span', { class: 'progress-text' }), rail: new Map() };

  /** The answer for the round now on screen; an answer to an older round no longer counts. */
  const answerOf = (id) => {
    const answer = sync.doc.items && sync.doc.items[id];
    return answer && answer.round === latestOf(id).round ? answer : null;
  };
  function edit(id, mutate) {
    sync.change((doc) => {
      doc.items = doc.items || {};
      const round = latestOf(id).round;
      if (!doc.items[id] || doc.items[id].round !== round) doc.items[id] = { round, verdict: null, option: null, comment: '', references: [] };
      mutate(doc.items[id]);
    });
  }

  /** A finished change shown as before and after: there is one thing to approve, not several to choose from. */
  const isCompare = (id) => latestOf(id).options.some((o) => o.after);
  /** The words for an answer: a before/after check is answered in its own words, stored under the same names. */
  const verdictText = (id, verdict, suffix = '') => {
    const own = `verdict.${verdict}.compare${suffix}`;
    return isCompare(id) && t(own) !== own ? t(own) : t(`verdict.${verdict}${suffix}`);
  };

  function titleOf(id) {
    const proposal = proposalOf(id);
    if (proposal.title) return proposal.title;
    if (id === 'direction') return t('direction.item');
    const entry = byId.get(id);
    return (entry && (entry.name || entry.value)) || '';
  }

  function optionCard(id, round, option, context) {
    const pick = () => {
      edit(id, (a) => {
        a.option = option.id;
        if (round.round === latestOf(id).round) delete a.optionRound;
        else a.optionRound = round.round;
        if (!NEEDS_OPTION.has(a.verdict)) a.verdict = context.earlier ? 'revise' : a.verdict;
      });
      sections.get(id).refresh();
      refreshSummary();
    };
    const tags = [
      h('span', { class: `tag${option.behaviorChange ? ' tag-strong' : ''}`, text: option.behaviorChange ? t('tag.behavior') : t('tag.visual') }),
      option.affectedScreens !== undefined && option.affectedScreens !== null ? h('span', { class: 'tag', text: t('tag.screens', { n: option.affectedScreens }) }) : null,
    ];
    if (option.after) {
      // A finished change shown as two pictures: how the screen was, and how it is now.
      const pair = [
        ...(option.before ? [{ src: option.before, label: t('compare.before') }] : []),
        { src: option.after, label: t('compare.after') },
      ];
      return h(
        'article',
        { class: 'option option-wide', dataset: { option: option.id, round: String(round.round) } },
        h(
          'div',
          { class: 'compare' },
          pair.map((slide, index) =>
            h(
              'figure',
              {},
              h('figcaption', { text: slide.label }),
              h('button', { type: 'button', class: 'compare-shot', 'aria-label': t('enlarge'), on: { click: () => openLightbox(pair, index) } }, h('img', { src: slide.src, alt: slide.label, loading: 'lazy' })),
            ),
          ),
        ),
        h(
          'div',
          { class: 'option-body' },
          h('div', { class: 'option-title' }, h('span', { class: 'option-name', text: context.single ? '' : option.id }), h('span', { class: 'tags' }, tags)),
          h('p', { text: option.summary || '' }),
          // One pair on the table: the answer below is about it, so there is nothing to pick.
          context.single ? null : h('div', { class: 'attach-add' }, h('button', { type: 'button', class: 'btn', text: context.earlier ? t('option.back') : t('option.pick'), on: { click: pick } })),
        ),
      );
    }
    return h(
      'article',
      { class: 'option', dataset: { option: option.id, round: String(round.round) } },
      h('div', { class: 'option-view' }, h('iframe', { src: option.file, sandbox: 'allow-scripts', loading: 'lazy', title: t('option.title', { id: option.id }) })),
      h(
        'div',
        { class: 'option-body' },
        h('div', { class: 'option-title' }, h('span', { class: 'option-name', text: option.id }), h('span', { class: 'tags' }, tags)),
        h('p', { text: option.summary || '' }),
        h(
          'div',
          { class: 'attach-add' },
          h('button', { type: 'button', class: 'btn', text: context.earlier ? t('option.back') : t('option.pick'), on: { click: pick } }),
          h('button', { type: 'button', class: 'btn btn-quiet', text: t('enlarge'), on: { click: () => openLightbox(context.slides(), context.slides().findIndex((s) => s.frame === option.file)) } }),
          h('a', { class: 'btn btn-quiet', href: option.file, target: '_blank', rel: 'noopener', text: t('option.open') }),
        ),
      ),
    );
  }

  function buildItem(id) {
    const proposal = proposalOf(id);
    const entry = byId.get(id);
    const decision = decisions.items[id] || {};
    const latest = latestOf(id);
    const node = h('section', { class: 'item', id: `p-${id}`, dataset: { id } });
    const optionsBox = h('div', { class: 'options' });
    const verdictBox = h('div', { class: 'verdict', dataset: { pasteScope: '' } });
    const shots = (entry && entry.screenshots) || {};
    const nowShot = shots.element || shots.context;
    const scale = (inventory.capture && inventory.capture.deviceScaleFactor) || 1;

    const slides = (round) => () => [
      ...(shots.element ? [{ src: shots.element, label: t('item.now') }] : []),
      ...(shots.context ? [{ src: shots.context, label: t('shot.context') }] : []),
      ...round.options.filter((o) => o.file).map((o) => ({ frame: o.file, label: o.id, caption: o.summary })),
    ];

    const refs = decision.references || [];
    const request =
      decision.request || decision.note || refs.length || decision.auto
        ? h(
            'div',
            { class: 'item-request' },
            h('span', { class: 'meta-label', text: t('item.request') }),
            decision.request || decision.note ? h('p', { class: 'pre', text: decision.request || decision.note }) : null,
            decision.auto ? h('p', { class: 'hint', text: t('field.auto') }) : null,
            refs.length
              ? h(
                  'div',
                  { class: 'request-refs' },
                  refs.map((ref, index) =>
                    h(
                      'figure',
                      {},
                      h('img', {
                        src: imageSrc(ref),
                        alt: ref.note || '',
                        loading: 'lazy',
                        on: { click: () => openLightbox(refs.map((r, i) => ({ src: imageSrc(r), caption: r.note, label: String(i + 1) })), index) },
                      }),
                      h('figcaption', { text: ref.note || '' }),
                    ),
                  ),
                )
              : null,
          )
        : null;

    const earlier = (proposal.rounds || []).slice(0, -1).reverse();
    const earlierBox = earlier.length
      ? h(
          'details',
          { class: 'rounds' },
          h('summary', { text: t('rounds.earlier', { n: earlier.length }) }),
          ...earlier.map((round) => {
            const box = h('div', { class: 'round' }, h('h3', { text: t('round.n', { n: round.round }) }));
            if (round.feedback) {
              box.append(
                h('p', { class: 'hint', text: `${t('round.answer')} ${verdictText(id, round.feedback.verdict)}${round.feedback.option ? ` (${round.feedback.option})` : ''}${round.feedback.comment ? `: ${round.feedback.comment}` : ''}` }),
              );
            }
            return box;
          }),
        )
      : null;
    if (earlierBox) {
      // Earlier mock-ups load only when someone asks to see them.
      earlierBox.addEventListener(
        'toggle',
        () => {
          earlierBox.querySelectorAll('.round').forEach((box, index) => {
            const round = earlier[index];
            box.append(h('div', { class: 'options' }, round.options.map((o) => optionCard(id, round, o, { earlier: true, slides: slides(round) }))));
          });
        },
        { once: true },
      );
    }

    const nowImage = () => {
      const img = h('img', { src: nowShot, alt: t('item.now'), loading: 'lazy' });
      // Show the part at the size it has in the app.
      if (shots.element) img.addEventListener('load', () => (img.style.width = `${Math.round(img.naturalWidth / scale)}px`));
      return img;
    };

    function renderOptions() {
      const answer = answerOf(id);
      put(optionsBox, 
        nowShot && !latest.options.some((o) => o.after)
          ? h(
              'article',
              { class: 'option option-now' },
              h('div', { class: 'option-view', on: { click: () => openLightbox(slides(latest)(), 0) } }, nowImage()),
              h('div', { class: 'option-body' }, h('div', { class: 'option-title' }, h('span', { class: 'option-name', text: t('item.now') })), h('p', { class: 'hint', text: t('item.now.help') })),
            )
          : null,
        ...latest.options.map((o) => {
          const card = optionCard(id, latest, o, { earlier: false, slides: slides(latest), single: latest.options.length === 1 });
          if (answer && answer.option === o.id && !answer.optionRound) card.classList.add('is-picked');
          return card;
        }),
      );
    }

    function renderVerdict() {
      const answer = answerOf(id) || {};
      node.dataset.verdict = answer.verdict || 'none';
      const needsOption = NEEDS_OPTION.has(answer.verdict) && latest.options.length > 1;
      const picked = answer.option ? (answer.optionRound ? t('option.fromRound', { n: answer.optionRound, id: answer.option }) : answer.option) : null;
      const commentKey = answer.verdict === 'revise' ? 'revise' : answer.verdict === 'reject_all' ? 'reject_all' : 'other';
      put(verdictBox, 
        h('h3', { text: isClosed(id) ? t('verdict.title.closed') : t('verdict.title') }),
        h(
          'div',
          { class: 'verdicts', role: 'group', 'aria-label': t('verdict.title') },
          // "None of these" has no meaning for a single before/after pair; it stays visible only if it was chosen earlier.
          VERDICTS.filter((verdict) => !(verdict === 'reject_all' && isCompare(id) && answer.verdict !== 'reject_all')).map((verdict) =>
            h(
              'button',
              {
                type: 'button',
                class: `choice tone-${verdict}${answer.verdict === verdict ? ' is-on' : ''}`,
                'aria-pressed': answer.verdict === verdict ? 'true' : 'false',
                title: verdictText(id, verdict, '.help'),
                on: {
                  click: () => {
                    edit(id, (a) => {
                      a.verdict = a.verdict === verdict ? null : verdict;
                      // With one proposal on the table there is nothing to pick.
                      if (NEEDS_OPTION.has(a.verdict) && latest.options.length === 1 && !a.option) a.option = latest.options[0].id;
                    });
                    refresh();
                    refreshSummary();
                  },
                },
              },
              verdictText(id, verdict),
            ),
          ),
        ),
        answer.verdict ? h('p', { class: 'hint', text: verdictText(id, answer.verdict, '.help') }) : null,
        needsOption
          ? h(
              'div',
              { class: 'similar' },
              h('span', { class: 'meta-label', text: t('verdict.option') }),
              latest.options.map((o) =>
                h('button', {
                  type: 'button',
                  class: `chip${answer.option === o.id && !answer.optionRound ? ' is-on' : ''}`,
                  text: o.id,
                  on: {
                    click: () => {
                      edit(id, (a) => {
                        a.option = o.id;
                        delete a.optionRound;
                      });
                      refresh();
                    },
                  },
                }),
              ),
              answer.optionRound ? h('span', { class: 'chip is-on', text: picked }) : null,
            )
          : null,
        needsOption && !answer.option ? h('p', { class: 'problem', text: t('verdict.needsOption') }) : null,
        answer.verdict
          ? h(
              'label',
              { class: 'field-row' },
              h('span', { class: 'field-label', text: t(`comment.${commentKey}`) }),
              h('textarea', {
                class: 'field',
                rows: '3',
                // A finished change is commented on in other terms than a choice between proposals.
                placeholder: isCompare(id) && t(`comment.${commentKey}.compare.placeholder`) !== `comment.${commentKey}.compare.placeholder` ? t(`comment.${commentKey}.compare.placeholder`) : t(`comment.${commentKey}.placeholder`),
                value: answer.comment || '',
                on: { input: (event) => edit(id, (a) => (a.comment = event.target.value)) },
              }),
            )
          : null,
        answer.verdict
          ? attachments({
              sync,
              item: id,
              get: () => (answerOf(id) && answerOf(id).references) || [],
              add: (ref) => edit(id, (a) => (a.references = a.references || []).push(ref)),
              removeAt: (index) => edit(id, (a) => a.references.splice(index, 1)),
              setNote: (index, text) => edit(id, (a) => (a.references[index].note = text)),
            })
          : null,
      );
    }

    function refresh() {
      renderOptions();
      renderVerdict();
    }

    const decided = proposal.decided;
    put(
      node,
      h(
        'header',
        { class: 'item-head' },
        h('code', { class: 'card-id', text: id }),
        h('h2', { text: titleOf(id) }),
        h('span', { class: 'hint', text: t('round.n', { n: latest.round }) }),
        proposal.status === 'decided' && decided ? h('span', { class: 'tag', text: t('status.decided', { n: decided.round, id: decided.option }) }) : null,
        proposal.status === 'reverted' ? h('span', { class: 'tag', text: t('status.reverted') }) : null,
      ),
      request,
      latest.note ? h('p', { class: 'pre', text: latest.note }) : null,
      optionsBox,
      verdictBox,
      earlierBox,
    );
    refresh();
    return { node, refresh };
  }

  function refreshSummary() {
    const counts = Object.fromEntries(VERDICTS.map((v) => [v, 0]));
    const waiting = []; // open items without an answer
    const unpicked = []; // an answer that needs a proposal named, and none is
    for (const id of ids) {
      const answer = answerOf(id);
      const mark = summary.rail.get(id);
      if (answer && answer.verdict) {
        counts[answer.verdict]++;
        mark.count.textContent = verdictText(id, answer.verdict);
        if (NEEDS_OPTION.has(answer.verdict) && !answer.option) unpicked.push(id);
      } else {
        mark.count.textContent = isClosed(id) ? t('status.closed') : '';
        if (!isClosed(id)) waiting.push(id);
      }
    }
    const open = ids.filter((id) => !isClosed(id));
    const closed = ids.length - open.length;
    put(summary.meterSlot, meter(VERDICTS.map((v) => ({ tone: v, count: counts[v], label: t(`verdict.${v}`) })), ids.length));
    summary.text.textContent = t('proposals.progress', { done: open.length - waiting.length, open: open.length }) + (closed ? ` ${t('proposals.progress.closed', { n: closed })}` : '');
    if (finish) {
      const links = (list) => list.map((id) => h('a', { class: 'chip', href: `#p-${id}`, text: titleOf(id) || id }));
      put(
        finish,
        h('h2', { text: t('finish.title') }),
        waiting.length ? h('p', { class: 'similar' }, h('span', { text: t('finish.unanswered', { n: waiting.length }) }), ...links(waiting)) : open.length ? h('p', { text: t('finish.allAnswered') }) : null,
        unpicked.length ? h('p', { class: 'similar' }, h('span', { text: t('finish.unpicked', { n: unpicked.length }) }), ...links(unpicked)) : null,
        h('p', { class: 'finish-next', text: sync.mode === 'server' ? t('finish.tell.feedback') : t('finish.tell.file.feedback') }),
      );
    }
  }
  let finish = null;

  async function start() {
    const staleBanner = h('p', { class: 'notice notice-strong', hidden: true }, h('span', { text: t('stale') }), h('button', { type: 'button', class: 'link', text: t('reload'), on: { click: () => location.reload() } }));
    sync = await createSync({
      name: 'feedback',
      mapKeys: ['items'],
      onStatus: (value) => status && status.update(value),
      onStale: () => {
        staleBanner.hidden = false;
      },
      onRemote: (merged) => {
        for (const key of merged.remoteChanges) {
          const id = key.split('.')[1];
          const section = sections.get(id);
          if (section && !section.node.contains(document.activeElement)) section.refresh();
        }
        refreshSummary();
        if (merged.remoteChanges.length) toast(t('remote.updated', { n: merged.remoteChanges.length }));
      },
    }).init(data.feedback || { version: 1, revision: 0, items: {} });

    status = statusWidget(sync, t('export.help.feedback'));
    put($('#bar'), 
      h('div', { class: 'bar-row' }, h('div', { class: 'bar-title' }, h('h1', { text: t('proposals.title') })), h('div', { class: 'bar-progress' }, summary.text, summary.meterSlot), status.node),
    );
    status.update(sync.status);

    const main = $('#main');
    put(main, 
      h(
        'section',
        { class: 'intro' },
        h('p', { text: t('proposals.intro') }),
        h('p', { class: 'hint', text: t('privacy') }),
        sync.mode !== 'server' ? h('p', { class: 'notice', text: t('mode.file.feedback') }) : null,
        staleBanner,
        data.preferences && data.preferences.trim()
          ? h('details', { class: 'meta' }, h('summary', { text: t('preferences.title') }), h('p', { class: 'pre', text: data.preferences.trim() }))
          : null,
      ),
    );
    if (!ids.length) main.append(h('p', { class: 'panel', text: t('proposals.empty') }));

    const rail = $('#rail');
    const ordered = [...ids.filter((id) => !isClosed(id)), ...ids.filter(isClosed)];
    for (const id of ordered) {
      const built = buildItem(id);
      sections.set(id, built);
      main.append(built.node);
      const count = h('span', { class: 'rail-count' });
      summary.rail.set(id, { count });
      // People know the thing by its name; the ID stays on the item itself.
      rail.append(h('a', { href: `#p-${id}`, title: id }, h('span', { text: titleOf(id) || id }), count));
    }
    if (ids.length) {
      finish = h('section', { class: 'panel', id: 'finish' });
      main.append(finish);
    }
    rail.append(h('p', { class: 'rail-heading', text: t('rail.more') }), h('a', { href: 'review.html', text: t('review.title') }));
    refreshSummary();
    document.title = t('proposals.title');
  }

  start().catch((err) => fatal(`${t('boot.error')} ${err && err.message ? err.message : err}`));
})();
