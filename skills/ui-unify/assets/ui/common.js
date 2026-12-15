// Shared by review.html and proposals.html. Plain script, no dependencies, works from file:// too.
(function () {
  'use strict';

  const parseEmbedded = (id) => {
    try {
      return JSON.parse(document.getElementById(id).textContent);
    } catch {
      return null;
    }
  };
  const data = parseEmbedded('uiu-data');
  const locale = parseEmbedded('uiu-locale') || {};

  // ---- text ------------------------------------------------------------------
  function t(key, vars) {
    let text = locale[key];
    if (text === undefined) return key;
    if (vars) text = text.replace(/\{(\w+)\}/g, (match, name) => (vars[name] !== undefined ? String(vars[name]) : match));
    return text;
  }

  // ---- DOM -------------------------------------------------------------------
  function h(tag, attrs, ...children) {
    const el = document.createElement(tag);
    for (const [key, value] of Object.entries(attrs || {})) {
      if (value === null || value === undefined || value === false) continue;
      if (key === 'class') el.className = value;
      else if (key === 'text') el.textContent = value;
      else if (key === 'dataset') Object.assign(el.dataset, value);
      else if (key === 'on') for (const [name, fn] of Object.entries(value)) el.addEventListener(name, fn);
      else if (key === 'value') el.value = value;
      else if (key === 'checked') el.checked = Boolean(value);
      else el.setAttribute(key, value === true ? '' : value);
    }
    const add = (child) => {
      if (child === null || child === undefined || child === false) return;
      if (Array.isArray(child)) child.forEach(add);
      else el.append(child.nodeType ? child : document.createTextNode(String(child)));
    };
    children.forEach(add);
    return el;
  }
  const $ = (selector, scope) => (scope || document).querySelector(selector);
  /** Replace the children of `node`. Unlike replaceChildren, null and false are skipped and arrays are flattened. */
  function put(node, ...children) {
    node.replaceChildren(...children.flat(Infinity).filter((c) => c !== null && c !== undefined && c !== false));
    return node;
  }
  const clone = (value) => (value === undefined ? undefined : JSON.parse(JSON.stringify(value)));

  function stable(value) {
    if (Array.isArray(value)) return `[${value.map(stable).join(',')}]`;
    if (value && typeof value === 'object') {
      return `{${Object.keys(value).sort().map((k) => `${JSON.stringify(k)}:${stable(value[k])}`).join(',')}}`;
    }
    return JSON.stringify(value) || 'null';
  }
  const same = (a, b) => stable(a) === stable(b);

  // ---- toasts ----------------------------------------------------------------
  function toast(message, options) {
    const box = $('#toasts');
    const node = h('div', { class: 'toast' }, h('span', { text: message }));
    const close = () => node.remove();
    if (options && options.action) {
      node.append(
        h('button', {
          type: 'button',
          class: 'link',
          text: options.action.label,
          on: {
            click: () => {
              options.action.run();
              close();
            },
          },
        }),
      );
    }
    box.append(node);
    setTimeout(close, (options && options.timeout) || 6000);
  }

  // ---- storage in this browser -----------------------------------------------
  const store = (function () {
    const memory = new Map();
    let opening = null;
    let broken = false;
    const open = () => {
      if (!opening) {
        opening = new Promise((resolve, reject) => {
          const request = indexedDB.open('ui-unify', 1);
          request.onupgradeneeded = () => request.result.createObjectStore('kv');
          request.onsuccess = () => resolve(request.result);
          request.onerror = () => reject(request.error);
        });
      }
      return opening;
    };
    const run = async (mode, work) => {
      const db = await open();
      return new Promise((resolve, reject) => {
        const request = work(db.transaction('kv', mode).objectStore('kv'));
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
    };
    const key = (name) => `${(data && data.projectId) || 'project'}:${name}`;
    return {
      async get(name) {
        if (broken) return memory.get(name);
        try {
          return await run('readonly', (s) => s.get(key(name)));
        } catch {
          broken = true;
          return memory.get(name);
        }
      },
      async set(name, value) {
        memory.set(name, value);
        if (broken) return;
        try {
          await run('readwrite', (s) => s.put(value, key(name)));
        } catch {
          broken = true;
        }
      },
      isBroken: () => broken,
    };
  })();

  // ---- three-way merge ----------------------------------------------------------
  /**
   * Combine my copy with the copy now on disk, using the copy we both started
   * from. Entries under `mapKeys` are merged one by one. When both sides changed
   * the same entry, mine is kept and theirs is reported in `conflicts`.
   */
  function merge3(base, mine, theirs, mapKeys) {
    const out = clone(theirs) || {};
    const conflicts = {};
    const remoteChanges = [];
    const keys = new Set([...Object.keys(base || {}), ...Object.keys(mine || {}), ...Object.keys(theirs || {})]);
    for (const key of keys) {
      if (key === 'revision' || key === 'version') continue;
      if (mapKeys.includes(key)) {
        const b = (base && base[key]) || {};
        const m = (mine && mine[key]) || {};
        const r = (theirs && theirs[key]) || {};
        const merged = {};
        for (const id of new Set([...Object.keys(b), ...Object.keys(m), ...Object.keys(r)])) {
          const iChanged = !same(m[id], b[id]);
          const theyChanged = !same(r[id], b[id]);
          let value;
          if (!iChanged) {
            value = r[id];
            if (theyChanged) remoteChanges.push(`${key}.${id}`);
          } else if (!theyChanged || same(m[id], r[id])) {
            value = m[id];
          } else {
            value = m[id];
            conflicts[`${key}.${id}`] = r[id] === undefined ? null : r[id];
          }
          if (value !== undefined) merged[id] = value;
        }
        out[key] = merged;
      } else {
        const iChanged = !same(mine && mine[key], base && base[key]);
        const theyChanged = !same(theirs && theirs[key], base && base[key]);
        if (!iChanged) {
          if (theyChanged) remoteChanges.push(key);
        } else if (!theyChanged || same(mine[key], theirs && theirs[key])) {
          if (mine[key] === undefined) delete out[key];
          else out[key] = clone(mine[key]);
        } else {
          out[key] = clone(mine[key]);
          conflicts[key] = theirs[key] === undefined ? null : theirs[key];
        }
      }
    }
    return { doc: out, conflicts, remoteChanges };
  }

  // ---- images -------------------------------------------------------------------
  const MAX_SIDE = 2000;

  function blobToDataUrl(blob) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.onerror = () => reject(reader.error);
      reader.readAsDataURL(blob);
    });
  }

  function dataUrlToBlob(dataUrl) {
    const [head, body] = dataUrl.split(',');
    const type = /data:([^;]+)/.exec(head)[1];
    const binary = atob(body);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    return new Blob([bytes], { type });
  }

  /** Shrink very large pictures; keep small PNG and JPEG files as they are. */
  async function prepareImage(file) {
    if (!file.type.startsWith('image/')) throw new Error('not an image');
    const bitmap = await createImageBitmap(file);
    const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height));
    const keep = scale === 1 && (file.type === 'image/png' || file.type === 'image/jpeg') && file.size < 4 * 1024 * 1024;
    if (keep) return file;
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const type = file.type === 'image/jpeg' ? 'image/jpeg' : 'image/png';
    return new Promise((resolve, reject) => canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('could not encode'))), type, 0.9));
  }

  const imageSrc = (ref) => ref.file || ref.dataUrl || '';

  // ---- lightbox -------------------------------------------------------------------
  /** slides: [{ src, caption }] for pictures or [{ frame, caption }] for live mock-ups. */
  function openLightbox(slides, start) {
    const dialog = $('#lightbox');
    let index = start || 0;
    const show = () => {
      const slide = slides[index];
      put(dialog,
        h(
          'div',
          { class: 'lightbox-head' },
          h('div', { class: 'lightbox-tabs' }, slides.map((s, i) =>
            h('button', {
              type: 'button',
              class: `chip${i === index ? ' is-on' : ''}`,
              text: s.label || String(i + 1),
              on: {
                click: () => {
                  index = i;
                  show();
                },
              },
            }),
          )),
          h('button', { type: 'button', class: 'btn', text: t('close'), on: { click: () => dialog.close() } }),
        ),
        slide.frame
          ? h('iframe', { class: 'lightbox-frame', src: slide.frame, sandbox: 'allow-scripts', title: slide.label || '' })
          : h('div', { class: 'lightbox-stage' }, h('img', { src: slide.src, alt: slide.caption || slide.label || '' })),
        slide.caption ? h('p', { class: 'lightbox-caption', text: slide.caption }) : null,
      );
    };
    dialog.onkeydown = (event) => {
      if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') {
        index = (index + (event.key === 'ArrowRight' ? 1 : slides.length - 1)) % slides.length;
        show();
      }
    };
    show();
    if (!dialog.open) dialog.showModal();
  }

  // ---- saving ---------------------------------------------------------------------
  /**
   * Keeps one document (decisions or feedback) in step with the file in the
   * workspace when the local server is running, and with this browser's storage
   * always. Nothing typed is thrown away: when the file changed elsewhere the
   * two copies are merged entry by entry.
   */
  function createSync(options) {
    const { name, mapKeys, onRemote, onStatus, onStale } = options;
    const api = {
      doc: null,
      mode: 'file',
      status: 'file',
      conflicts: {},
      savedAt: null,
    };
    let base = null;
    let etag = null;
    let saving = false;
    let timer = null;
    let draftTimer = null;
    let firstMeta = null;
    let embeddedDoc = null;

    const withoutRevision = (doc) => {
      const copy = { ...doc };
      delete copy.revision;
      return copy;
    };
    const isDirty = () => !same(withoutRevision(api.doc), withoutRevision(base));
    const setStatus = (status) => {
      api.status = status;
      onStatus(status);
    };
    const persist = () => {
      clearTimeout(draftTimer);
      draftTimer = setTimeout(() => store.set(name, { doc: api.doc, base, dirty: isDirty(), embedded: embeddedDoc }), 150);
    };

    function pendingImages(node, hint, out) {
      if (Array.isArray(node)) node.forEach((child) => pendingImages(child, hint, out));
      else if (node && typeof node === 'object') {
        const here = node.itemId ? `capture-${node.itemId}` : hint;
        if (typeof node.dataUrl === 'string' && !node.file) out.push({ ref: node, item: here });
        for (const [key, value] of Object.entries(node)) {
          if (value && typeof value === 'object') pendingImages(value, key === 'references' || key === 'captures' ? here : key, out);
        }
      }
      return out;
    }

    async function upload(blob, item) {
      const response = await fetch(`api/image?item=${encodeURIComponent(item || 'note')}`, {
        method: 'POST',
        headers: { 'Content-Type': blob.type || 'application/octet-stream' },
        body: blob,
      });
      if (!response.ok) throw new Error(`upload failed: ${response.status}`);
      return (await response.json()).file;
    }

    function applyRemote(remoteDoc, remoteEtag) {
      const merged = merge3(base, api.doc, remoteDoc, mapKeys);
      base = clone(remoteDoc);
      etag = remoteEtag;
      api.doc = merged.doc;
      Object.assign(api.conflicts, merged.conflicts);
      persist();
      onRemote(merged);
    }

    async function save(attempt = 0) {
      if (api.mode !== 'server' || saving) return;
      if (!isDirty()) {
        setStatus('saved');
        return;
      }
      saving = true;
      let retry = false;
      setStatus('saving');
      try {
        for (const { ref, item } of pendingImages(api.doc, 'note', [])) {
          ref.file = await upload(dataUrlToBlob(ref.dataUrl), item);
          delete ref.dataUrl;
        }
        const sent = clone(api.doc);
        const response = await fetch(`api/doc/${name}`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json', 'If-Match': etag },
          body: JSON.stringify(sent),
        });
        if (response.status === 412) {
          // The file changed since this page read it: merge, then try again.
          const current = await response.json();
          applyRemote(current.doc, current.etag);
          retry = attempt < 3;
          setStatus('pending');
        } else if (response.status === 401) {
          setStatus('signedout');
        } else if (!response.ok) {
          throw new Error(`save failed: ${response.status}`);
        } else {
          const result = await response.json();
          etag = result.etag;
          sent.revision = result.revision;
          base = sent;
          api.doc.revision = result.revision;
          api.savedAt = new Date();
          persist();
          setStatus(isDirty() ? 'pending' : 'saved');
        }
      } catch {
        setStatus('offline');
        clearTimeout(timer);
        timer = setTimeout(() => save(), 5000);
      } finally {
        saving = false;
      }
      if (retry) return save(attempt + 1);
      if (api.status === 'pending') schedule();
    }

    function schedule() {
      clearTimeout(timer);
      timer = setTimeout(() => save(), 700);
    }

    async function poll() {
      if (api.mode !== 'server' || saving || document.hidden) return;
      try {
        const response = await fetch('api/meta', { cache: 'no-store' });
        if (response.status === 401) return setStatus('signedout');
        if (!response.ok) return;
        const meta = await response.json();
        if (api.status === 'offline' || api.status === 'signedout') setStatus(isDirty() ? 'pending' : 'saved');
        if (!firstMeta) firstMeta = meta;
        else if (meta.inventory !== firstMeta.inventory || meta.proposals !== firstMeta.proposals) {
          firstMeta = meta;
          if (onStale) onStale();
        }
        if (meta.docs[name] !== etag) {
          const current = await (await fetch(`api/doc/${name}`, { cache: 'no-store' })).json();
          applyRemote(current.doc, current.etag);
          if (isDirty()) schedule();
        } else if (isDirty() && api.status !== 'saving') schedule();
      } catch {
        if (isDirty()) setStatus('offline');
      }
    }

    api.init = async function (embedded) {
      const draft = await store.get(name);
      let remote = null;
      if (location.protocol !== 'file:') {
        try {
          const response = await fetch(`api/doc/${name}`, { cache: 'no-store' });
          if (response.ok) remote = await response.json();
          else if (response.status === 401) api.mode = 'signedout';
        } catch {
          remote = null;
        }
      }
      if (remote) {
        api.mode = 'server';
        base = clone(remote.doc);
        etag = remote.etag;
        api.doc = clone(remote.doc);
        if (draft && draft.dirty) {
          const merged = merge3(draft.base || remote.doc, draft.doc, remote.doc, mapKeys);
          api.doc = merged.doc;
          api.conflicts = merged.conflicts;
        }
        setStatus(isDirty() ? 'pending' : 'saved');
        if (isDirty()) schedule();
        // Remember what the other files looked like when this page was drawn,
        // so a later change to them can be pointed out.
        try {
          firstMeta = await (await fetch('api/meta', { cache: 'no-store' })).json();
        } catch {
          firstMeta = null;
        }
        setInterval(poll, 4000);
        document.addEventListener('visibilitychange', poll);
      } else {
        // Opened as a file (or the server is gone): keep everything in this browser and export at the end.
        embeddedDoc = clone(embedded);
        base = clone(embedded);
        api.doc = clone(embedded);
        if (draft && draft.embedded && same(draft.embedded, embedded)) {
          // Same page as last time: carry on where the user left off.
          api.doc = draft.doc;
          base = draft.base || base;
        } else if (draft) {
          // The page was rebuilt with newer data: keep what the user changed since, take the rest from the page.
          const merged = merge3(draft.base || draft.embedded || embedded, draft.doc, embedded, mapKeys);
          api.doc = merged.doc;
          api.conflicts = merged.conflicts;
        }
        setStatus(api.mode === 'signedout' ? 'signedout' : 'file');
      }
      return api;
    };

    /** Change the document. `mutate` receives the live document. */
    api.change = function (mutate) {
      mutate(api.doc);
      persist();
      if (api.mode === 'server') {
        setStatus('pending');
        schedule();
      }
    };

    api.saveNow = () => save();

    /** Add a picture: uploaded at once when the server is there, kept in the browser otherwise. */
    api.addImage = async function (file, item) {
      const blob = await prepareImage(file);
      if (api.mode === 'server') {
        try {
          return { file: await upload(blob, item), note: '' };
        } catch {
          setStatus('offline');
        }
      }
      return { dataUrl: await blobToDataUrl(blob), note: '' };
    };

    api.resolveConflict = function (key, keep) {
      const theirs = api.conflicts[key];
      delete api.conflicts[key];
      if (keep !== 'theirs') return;
      api.change((doc) => {
        const [group, id] = key.split('.');
        if (id === undefined) {
          if (theirs === null) delete doc[group];
          else doc[group] = theirs;
        } else if (theirs === null) delete doc[group][id];
        else doc[group][id] = theirs;
      });
    };

    api.exportFile = function () {
      const blob = new Blob([`${JSON.stringify(api.doc, null, 2)}\n`], { type: 'application/json' });
      const link = h('a', { href: URL.createObjectURL(blob), download: `${name}.json` });
      document.body.append(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(link.href), 2000);
      if (api.mode !== 'server') {
        // What was exported becomes the starting point for the next merge.
        base = clone(api.doc);
        persist();
      }
    };

    return api;
  }

  // ---- picture attachments ----------------------------------------------------------
  /**
   * A list of pictures with a note each. Accepts paste, drop and file choice.
   * The caller owns the data: get() returns the current list, and add(ref),
   * removeAt(index) and setNote(index, text) change it.
   */
  function attachments(options) {
    const { sync, item, get, add, removeAt, setNote, label } = options;
    const thumbs = h('div', { class: 'attach-list' });
    const input = h('input', { type: 'file', accept: 'image/*', multiple: true, class: 'visually-hidden', tabindex: '-1' });
    const zone = h(
      'div',
      { class: 'attach', dataset: { attach: '' } },
      thumbs,
      h(
        'div',
        { class: 'attach-add' },
        h('button', { type: 'button', class: 'btn btn-quiet', text: label || t('attach.add'), on: { click: () => input.click() } }),
        h('span', { class: 'hint', text: t('attach.hint') }),
        input,
      ),
    );

    const render = () => {
      const refs = get();
      put(thumbs,
        ...refs.map((ref, index) =>
          h(
            'div',
            { class: 'attach-item' },
            h(
              'button',
              {
                type: 'button',
                class: 'attach-thumb',
                'aria-label': t('enlarge'),
                on: { click: () => openLightbox(get().map((r, i) => ({ src: imageSrc(r), caption: r.note, label: String(i + 1) })), index) },
              },
              h('img', { src: imageSrc(ref), alt: ref.note || '' }),
            ),
            h('input', {
              type: 'text',
              class: 'field',
              placeholder: t('attach.note'),
              'aria-label': t('attach.note'),
              value: ref.note || '',
              on: { input: (event) => setNote(index, event.target.value) },
            }),
            h('button', {
              type: 'button',
              class: 'btn btn-quiet',
              text: t('remove'),
              on: {
                click: () => {
                  removeAt(index);
                  render();
                },
              },
            }),
          ),
        ),
      );
    };

    const addFiles = async (files) => {
      let refused = false;
      for (const file of files) {
        // Something that is not a picture (a document dropped by mistake) is refused out loud.
        if (!file.type.startsWith('image/')) {
          refused = true;
          continue;
        }
        try {
          add(await sync.addImage(file, item));
        } catch {
          refused = true;
        }
      }
      if (refused) toast(t('attach.failed'));
      render();
    };
    input.addEventListener('change', () => {
      addFiles([...input.files]);
      input.value = '';
    });
    zone.addEventListener('dragover', (event) => {
      event.preventDefault();
      zone.classList.add('is-over');
    });
    zone.addEventListener('dragleave', () => zone.classList.remove('is-over'));
    zone.addEventListener('drop', (event) => {
      event.preventDefault();
      zone.classList.remove('is-over');
      addFiles([...event.dataTransfer.files]);
    });
    zone.uiuAddFiles = addFiles;
    render();
    return zone;
  }

  // One paste handler for the page: the picture goes to the attachment area that
  // belongs to wherever the cursor is.
  document.addEventListener('paste', (event) => {
    const files = [...((event.clipboardData && event.clipboardData.files) || [])].filter((f) => f.type.startsWith('image/'));
    if (!files.length) return;
    const active = document.activeElement;
    const scope = active && active.closest('[data-paste-scope]');
    const zone = (scope && scope.querySelector('[data-attach]')) || (active && active.closest('[data-attach]'));
    if (!zone || !zone.uiuAddFiles) {
      toast(t('attach.nowhere'));
      return;
    }
    event.preventDefault();
    zone.uiuAddFiles(files);
  });

  // ---- the bar at the top --------------------------------------------------------------
  const STATUS_TEXT = {
    saved: 'status.saved',
    saving: 'status.saving',
    pending: 'status.pending',
    offline: 'status.offline',
    file: 'status.file',
    signedout: 'status.signedout',
  };

  function statusWidget(sync, exportHelp) {
    const text = h('span', { class: 'status-text' });
    const saveButton = h('button', { type: 'button', class: 'btn', text: t('save'), on: { click: () => sync.saveNow() } });
    const exportButton = h('button', {
      type: 'button',
      class: 'btn',
      text: t('export'),
      title: exportHelp,
      on: {
        click: () => {
          sync.exportFile();
          toast(exportHelp, { timeout: 12000 });
        },
      },
    });
    const node = h('div', { class: 'status', dataset: { status: 'file' } }, text, saveButton, exportButton);
    const update = (status) => {
      node.dataset.status = status;
      text.textContent = t(STATUS_TEXT[status] || 'status.file');
      saveButton.hidden = sync.mode !== 'server';
      exportButton.classList.toggle('btn-primary', sync.mode !== 'server');
    };
    return { node, update };
  }

  /** A thin stacked bar: how the whole list is sorted so far. */
  function meter(segments, total) {
    const bar = h('div', { class: 'meter', role: 'img' });
    const sum = segments.reduce((n, s) => n + s.count, 0);
    bar.setAttribute('aria-label', segments.map((s) => `${s.label}: ${s.count}`).join(', '));
    for (const segment of segments) {
      if (!segment.count) continue;
      const part = h('span', { class: `meter-part tone-${segment.tone}`, title: `${segment.label}: ${segment.count}` });
      part.style.flexGrow = String(segment.count);
      bar.append(part);
    }
    if (total > sum) {
      const rest = h('span', { class: 'meter-part tone-none' });
      rest.style.flexGrow = String(total - sum);
      bar.append(rest);
    }
    return bar;
  }

  function fatal(message) {
    put($('#main'), h('p', { class: 'boot', text: message }));
  }

  if (locale.$lang) document.documentElement.lang = locale.$lang;
  if (locale.$dir) document.documentElement.dir = locale.$dir;

  window.UIU = { data, t, h, $, put, clone, same, toast, store, merge3, createSync, attachments, openLightbox, imageSrc, statusWidget, meter, fatal };
})();
