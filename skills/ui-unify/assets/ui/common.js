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
      savedAt: null, // when this page last wrote the file through the server
      exportedAt: null, // when the file was last downloaded from this page
      file: `${name}.json`,
    };
    let base = null;
    let etag = null;
    let saving = false;
    let running = null; // the save on its way, so that a second request waits for it instead of being dropped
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
      draftTimer = setTimeout(() => store.set(name, { doc: api.doc, base, dirty: isDirty(), embedded: embeddedDoc, exportedAt: api.exportedAt ? api.exportedAt.getTime() : null }), 150);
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

    /**
     * Write the document to the file. Resolves to what came of it: 'written', 'clean' (nothing
     * to write), 'pending' (the file kept changing; another try is on its way), 'offline' or 'signedout'.
     */
    async function write(attempt) {
      if (!isDirty()) {
        setStatus('saved');
        return 'clean';
      }
      saving = true;
      let retry = false;
      let outcome = 'pending';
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
          outcome = 'signedout';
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
          outcome = 'written';
        }
      } catch {
        setStatus('offline');
        clearTimeout(timer);
        timer = setTimeout(() => save(), 5000);
        outcome = 'offline';
      } finally {
        saving = false;
      }
      if (retry) return write(attempt + 1);
      if (api.status === 'pending') schedule();
      return outcome;
    }

    function save() {
      if (api.mode !== 'server') return Promise.resolve('none');
      if (!running) {
        running = write(0).finally(() => {
          running = null;
        });
      }
      return running;
    }

    /**
     * Nothing here waits to be written. Before saying so to someone who asked, look at the file:
     * it may have changed elsewhere, the server may be gone, or nothing may have been written yet.
     */
    async function confirm() {
      try {
        const response = await fetch('api/meta', { cache: 'no-store' });
        if (response.status === 401) {
          setStatus('signedout');
          return 'signedout';
        }
        if (!response.ok) throw new Error(`no answer: ${response.status}`);
        const meta = await response.json();
        if (meta.docs[name] !== etag) {
          const current = await (await fetch(`api/doc/${name}`, { cache: 'no-store' })).json();
          applyRemote(current.doc, current.etag);
          if (isDirty()) return save();
        }
        if (api.status !== 'saved') setStatus('saved');
        return etag === '"none"' ? 'empty' : 'clean';
      } catch {
        setStatus('offline');
        return 'offline';
      }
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
          if (draft.exportedAt) api.exportedAt = new Date(draft.exportedAt);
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
      } else if (api.exportedAt) {
        // Nothing is written from here, but what the page says about the last export may no longer hold.
        // Looked at a moment after the last key: comparing a document with pictures inside is not free.
        clearTimeout(timer);
        timer = setTimeout(() => setStatus(api.status), 200);
      }
    };

    /**
     * The user asked for a save. Always resolves to an answer for them:
     * 'written', 'clean' (the file already has everything), 'empty' (nothing has been entered,
     * so there is no file yet), 'pending', 'offline', 'signedout', or 'none' without the server.
     */
    api.saveNow = async function () {
      if (api.mode !== 'server') return 'none';
      clearTimeout(timer);
      // A save that is already on its way counts for this request too.
      const before = running ? await running : null;
      const now = await save();
      if (now !== 'clean') return now;
      return before === 'written' ? 'written' : confirm();
    };

    /** Whether something was changed since the last save (or, without the server, since the last export). */
    api.dirty = () => isDirty();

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
      api.exportedAt = new Date();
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

  /** A time of day as people read it off a clock, the same in every language: 17:15:02. Another day gets its date. */
  function clock(date) {
    const lang = document.documentElement.lang || undefined;
    const time = { hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' };
    const today = new Date().toDateString() === date.toDateString();
    try {
      return new Intl.DateTimeFormat(lang, today ? time : { ...time, year: 'numeric', month: 'short', day: 'numeric' }).format(date);
    } catch {
      return date.toTimeString().slice(0, 8);
    }
  }

  /**
   * The state of saving, in words, next to the buttons that save.
   *   .status-text      what is true right now (saved, unsaved changes, not saved and why)
   *   .status-note      where it goes, by name, and when it last went there. Pressing "Save now" or
   *                     "Export file" always writes a fresh line here, also when nothing had changed:
   *                     data-count goes up by one per press and data-kind says what the line is about.
   *   .status-announce  the same answer for a screen reader, spoken once per press and for a save that failed.
   *                     Saving as you go is not announced: it would interrupt after every choice.
   */
  function statusWidget(sync, exportHelp) {
    const file = sync.file;
    const text = h('span', { class: 'status-text' });
    const note = h('span', { class: 'status-note', dataset: { kind: 'none', count: '0' } });
    const announce = h('span', { class: 'status-announce visually-hidden', role: 'status', 'aria-live': 'polite' });
    let pressed = null; // what the last press came to: { kind, text, over }, shown until over(status) says it no longer holds
    let count = 0;
    let started = false;
    let failing = null; // the failure the page is in ('offline' or 'signedout') until a save works again
    let speaking = null;
    const FAILED = ['offline', 'signedout'];

    const say = (words) => {
      // Emptied first and filled a moment later, so that the same words are spoken again.
      clearTimeout(speaking);
      announce.textContent = '';
      speaking = setTimeout(() => {
        announce.textContent = words;
      }, 60);
    };
    const hush = () => {
      clearTimeout(speaking);
      announce.textContent = '';
    };

    /** What the line under the state says when nobody has just pressed a button. */
    const standing = () => {
      if (sync.mode === 'server') {
        if (sync.savedAt) return { kind: 'last', text: t('save.last', { time: clock(sync.savedAt), file }) };
        // Without a save in this page there is no time to name, and during a failure no promise to make.
        return failing ? { kind: 'none', text: '' } : { kind: 'where', text: t('save.where', { file }) };
      }
      if (!sync.exportedAt) return { kind: 'none', text: '' };
      return sync.dirty()
        ? { kind: 'changed', text: t('export.changed', { time: clock(sync.exportedAt) }) }
        : { kind: 'downloaded', text: t('export.done', { time: clock(sync.exportedAt), file }) };
    };
    const draw = (fresh) => {
      const line = pressed || standing();
      if (fresh) count += 1;
      else if (note.dataset.kind === line.kind && note.textContent === line.text) return;
      // The line moved on by itself: what was spoken about the old one is no longer true.
      else hush();
      note.dataset.kind = line.kind;
      note.dataset.count = String(count);
      // A new element each time: that is what starts the highlight again.
      put(note, line.text ? h('span', { class: fresh ? 'is-fresh' : null, text: line.text }) : null);
    };
    // How long an answer holds. While saving fails the page tries again every few seconds, and the state
    // goes round with it: none of that may wipe the answer off the page or repeat it to a screen reader.
    const OVER = {
      saved: (status) => status !== 'saved',
      same: (status) => status !== 'saved',
      empty: (status) => status !== 'saved',
      retry: (status) => status === 'saved' || FAILED.includes(status),
      failed: (status) => status === 'saved',
      downloaded: (status) => status === 'pending', // something was changed after the download
    };
    const answer = (line, spoken) => {
      pressed = line ? { ...line, over: OVER[line.kind] } : null;
      draw(true);
      say(spoken || note.textContent);
    };

    const saveButton = h('button', {
      type: 'button',
      class: 'btn',
      text: t('save'),
      on: {
        click: async () => {
          const outcome = await sync.saveNow();
          const now = clock(new Date());
          const failure = t(STATUS_TEXT[sync.status] || 'status.offline');
          if (outcome === 'written') answer({ kind: 'saved', text: t('save.done', { time: clock(sync.savedAt), file }) });
          else if (outcome === 'clean') answer({ kind: 'same', text: sync.savedAt ? t('save.same', { time: clock(sync.savedAt), file }) : t('save.same.open', { file }) });
          else if (outcome === 'empty') answer({ kind: 'empty', text: t('save.empty', { file }) });
          else if (outcome === 'pending') answer({ kind: 'retry', text: t('save.busy', { time: now }) });
          // What to do about it stands right above, in the state; a screen reader gets both.
          else if (outcome === 'offline' || outcome === 'signedout') answer({ kind: 'failed', text: t('save.tried', { time: now }) }, `${t('save.tried', { time: now })} ${failure}`);
        },
      },
    });
    const exportButton = h('button', {
      type: 'button',
      class: 'btn',
      text: t('export'),
      title: exportHelp,
      on: {
        click: () => {
          sync.exportFile();
          // Without the server the line follows from the export itself; with it, it is an answer like any other.
          answer(sync.mode === 'server' ? { kind: 'downloaded', text: t('export.done', { time: clock(sync.exportedAt), file }) } : null);
        },
      },
    });
    const node = h('div', { class: 'status', dataset: { status: 'file' } }, text, saveButton, exportButton, note, announce);
    const update = (status) => {
      node.dataset.status = status;
      text.textContent = t(STATUS_TEXT[status] || 'status.file');
      saveButton.hidden = sync.mode !== 'server';
      exportButton.classList.toggle('btn-primary', sync.mode !== 'server');
      // A failure is spoken once, when it begins (or turns into the other kind), not on every try that follows.
      const begins = FAILED.includes(status) && failing !== status;
      if (FAILED.includes(status)) failing = status;
      else if (status === 'saved' || status === 'file') failing = null;
      if (pressed && pressed.over(status)) pressed = null;
      draw(false);
      if (begins && started) say(text.textContent);
      started = true;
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

  // The bar grows when what is in it wraps. What sticks below it, and where a jump within the page lands, follow its real height.
  const topBar = $('#bar');
  if (topBar && typeof ResizeObserver === 'function') {
    new ResizeObserver(() => document.documentElement.style.setProperty('--bar', `${Math.ceil(topBar.getBoundingClientRect().height)}px`)).observe(topBar);
  }

  if (locale.$lang) document.documentElement.lang = locale.$lang;
  if (locale.$dir) document.documentElement.dir = locale.$dir;

  window.UIU = { data, t, h, $, put, clone, same, toast, store, merge3, createSync, attachments, openLightbox, imageSrc, statusWidget, meter, fatal };
})();
