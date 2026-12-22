// Harbor Desk: a small single-page app. Screens are drawn here, addresses change through the
// History API, data arrives after the page has loaded, and the session lives in this tab only.
(function () {
  const app = document.getElementById('app');
  const session = {
    get token() { return sessionStorage.getItem('harbor-token'); },
    set token(value) { value ? sessionStorage.setItem('harbor-token', value) : sessionStorage.removeItem('harbor-token'); },
  };
  const esc = (text) => String(text).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
  const api = async (path) => {
    const response = await fetch(`/api/${path}`, { headers: { authorization: `Bearer ${session.token}` } });
    if (response.status === 401) {
      session.token = null;
      go('/login');
      throw new Error('signed out');
    }
    return { ok: response.ok, status: response.status, body: await response.json() };
  };
  const go = (path) => {
    if (location.pathname !== path) history.pushState({}, '', path);
    render();
  };

  const shell = (here, body) => `
    <header class="top">
      <span class="brand">Harbor Desk</span>
      <nav>
        ${[['/', 'Overview'], ['/projects', 'Projects'], ['/team', 'Team'], ['/reports', 'Reports']]
          .map(([path, label]) => `<a href="${path}" data-link class="${here === path ? 'is-here' : ''}">${label}</a>`)
          .join('')}
      </nav>
      <span class="spacer"></span>
      <span class="who">demo<span class="only-for-readers"> is signed in</span></span>
      <button class="button-old" data-signout>Sign out</button>
    </header>
    <main>${body}</main>`;

  const screens = {
    '/login': () => {
      app.innerHTML = `
        <form class="login" id="login">
          <h1>Sign in</h1>
          <p class="error" hidden></p>
          <label class="field"><span>Name</span><input id="user" autocomplete="username"></label>
          <label class="field"><span>Password</span><input id="password" type="password" autocomplete="current-password"></label>
          <button class="btn" type="submit">Sign in</button>
        </form>`;
      document.getElementById('login').addEventListener('submit', async (event) => {
        event.preventDefault();
        const response = await fetch('/api/session', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ user: document.getElementById('user').value, password: document.getElementById('password').value }) });
        const body = await response.json();
        if (!response.ok) {
          const error = app.querySelector('.error');
          error.textContent = body.error;
          error.hidden = false;
          return;
        }
        session.token = body.token;
        go('/');
      });
    },
    '/': async () => {
      app.innerHTML = shell('/', '<h1>Overview</h1><p class="loading">Loading…</p>');
      const { body } = await api('summary');
      app.querySelector('main').innerHTML = `
        <h1>Overview</h1>
        <div class="stats">
          <div class="stat"><b>${body.active}</b><span>Active projects</span></div>
          <div class="stat"><b>${body.paused}</b><span>Paused</span></div>
          <div class="stat"><b>${body.done}</b><span>Done</span></div>
          <div class="stat"><b>${body.people}</b><span>People</span></div>
        </div>
        <div class="panel"><h2>This week</h2><p>Two inspections, one budget review.</p><a href="/projects" data-link class="btn btn-ghost" style="display:inline-block;text-decoration:none">See all projects</a></div>`;
    },
    '/projects': async () => {
      app.innerHTML = shell('/projects', '<h1>Projects</h1><p class="loading">Loading…</p>');
      const { body } = await api('projects');
      app.querySelector('main').innerHTML = `
        <div class="row" style="margin-bottom:20px"><h1 style="margin:0">Projects</h1><span class="spacer"></span><button class="btn" id="new-project">New project</button></div>
        <div class="panel"><table>
          <thead><tr><th>Project</th><th>Status</th><th>Owner</th><th>Progress</th><th></th></tr></thead>
          <tbody>${body
            .map((p) => `<tr class="project-row"><td><a href="/projects/${p.id}" data-link>${esc(p.name)}</a></td><td><span class="pill pill-${p.status}">${p.status}</span></td><td>${esc(p.owner)}</td><td><div class="bar"><i style="width:${p.progress}%"></i></div></td><td><button class="button-old">Open</button></td></tr>`)
            .join('')}</tbody>
        </table></div>`;
      document.getElementById('new-project').addEventListener('click', () => {
        const veil = document.createElement('div');
        veil.className = 'veil';
        veil.innerHTML = `
          <div class="dialog" id="project-dialog" role="dialog" aria-modal="true" aria-label="New project">
            <h2>New project</h2>
            <label class="field"><span>Name</span><input></label>
            <label class="field"><span>Owner</span><select><option>Mara Oyelaran</option><option>Tom Reyes</option></select></label>
            <div class="row"><button class="btn btn-ghost" data-close>Cancel</button><button class="btn" disabled>Create</button></div>
          </div>`;
        veil.querySelector('[data-close]').addEventListener('click', () => veil.remove());
        document.body.append(veil);
      });
    },
    '/projects/7': async () => {
      app.innerHTML = shell('/projects', '<h1>Tide gauge network</h1><p class="loading">Loading…</p>');
      const { body } = await api('projects/7');
      const tabs = {
        // Like many editor widgets, this block gets an ID made up on the spot: different on every visit.
        details: `<div class="panel" id="editor-${Date.now()}${Math.floor(Math.random() * 1000)}"><label class="field"><span>Name</span><input value="${esc(body.name)}"></label><label class="field"><span>Owner</span><input value="${esc(body.owner)}"></label><button class="btn">Save</button> <button class="btn btn-danger">Archive</button></div>`,
        activity: `<div class="panel">${body.activity.map((a) => `<div class="activity-item"><time>${a.when}</time><span>${esc(a.text)}</span></div>`).join('')}</div>`,
      };
      const draw = (tab) => {
        app.querySelector('main').innerHTML = `
          <h1>${esc(body.name)}</h1>
          <div class="tabs"><button class="tab ${tab === 'details' ? 'is-on' : ''}" data-tab="details">Details</button><button class="tab ${tab === 'activity' ? 'is-on' : ''}" data-tab="activity">Activity</button></div>
          ${tabs[tab]}`;
        app.querySelectorAll('[data-tab]').forEach((button) => button.addEventListener('click', () => draw(button.dataset.tab)));
      };
      draw('details');
    },
    '/team': async () => {
      app.innerHTML = shell('/team', '<h1>Team</h1><p class="loading">Loading…</p>');
      // This screen is slow on purpose: its code "arrives" late, as a lazily loaded screen would.
      await new Promise((resolve) => setTimeout(resolve, 900));
      const { body } = await api('team');
      app.querySelector('main').innerHTML = `<h1>Team</h1><div class="members">${body.map((m) => `<div class="member-card"><b>${esc(m.name)}</b><span>${esc(m.role)} · ${m.open} open</span></div>`).join('')}</div>`;
    },
    '/reports': async () => {
      app.innerHTML = shell('/reports', '<h1>Reports</h1><p class="loading">Loading…</p>');
      const { ok, body } = await api('reports');
      // The document itself answered 200; only the data call says "forbidden".
      app.querySelector('main').innerHTML = ok ? '<h1>Reports</h1>' : `<h1>Reports</h1><p class="notice" id="forbidden">${esc(body.error)}</p>`;
    },
  };

  function render() {
    document.querySelector('.veil')?.remove();
    const path = location.pathname.replace(/\/+$/, '') || '/';
    if (path !== '/login' && !session.token) return go('/login');
    if (path === '/login' && session.token) return go('/');
    const screen = screens[path];
    if (!screen) {
      app.innerHTML = shell('', '<h1>Not found</h1><p class="notice" id="not-found">There is no such screen.</p>');
      return;
    }
    Promise.resolve(screen()).catch(() => {});
  }

  document.addEventListener('click', (event) => {
    const link = event.target.closest('a[data-link]');
    if (link) {
      event.preventDefault();
      go(link.getAttribute('href'));
    }
    if (event.target.closest('[data-signout]')) {
      session.token = null;
      go('/login');
    }
  });
  window.addEventListener('popstate', render);
  render();
})();
