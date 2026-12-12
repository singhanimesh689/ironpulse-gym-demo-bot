// Admin dashboard: login, list leads (all values HTML-escaped), CSV, logout.
(() => {
  'use strict';
  const $ = (s) => document.querySelector(s);
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const ist = (iso) => {
    const d = new Date(iso);
    return isNaN(d) ? '' : d.toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', hour: 'numeric', minute: '2-digit' }) + ' IST';
  };

  function show(view) {
    $('#login-view').hidden = view !== 'login';
    $('#leads-view').hidden = view !== 'leads';
    if (view === 'login') $('#password').focus();
  }

  function render(leads) {
    const trials = leads.filter((l) => l.type === 'trial').length;
    $('#counts').innerHTML = `
      <div class="count"><b>${leads.length}</b>total</div>
      <div class="count"><b>${trials}</b>free trials</div>
      <div class="count"><b>${leads.length - trials}</b>callbacks</div>`;
    if (!leads.length) {
      $('#leads').innerHTML = '<div class="empty"><p><strong>No leads yet.</strong></p><p>Book a free trial in the chat widget on the home page and it will show up here.</p></div>';
      return;
    }
    // WhatsApp number/BSUID, shown only when it differs from the phone the user gave.
    const contactLine = (l) => {
      const c = String(l.contact || '');
      const digits = c.replace(/\D/g, '');
      if (!c || (l.phone && digits.endsWith(String(l.phone)))) return '';
      return `<span class="contact" title="WhatsApp contact">WA: ${esc(c)}</span>`;
    };
    const cell = (label, html) => `<td data-label="${label}">${html || '<span class="muted">-</span>'}</td>`;
    $('#leads').innerHTML = `<table class="leads-table">
      <thead><tr><th>Time</th><th>Type</th><th>Source</th><th>Name</th><th>Phone / contact</th><th>Slot</th><th>Goal / topic</th><th>Language</th><th>Session</th></tr></thead>
      <tbody>${leads.map((l) => `<tr>
        ${cell('Time', esc(ist(l.createdAt)))}
        ${cell('Type', `<span class="type ${l.type === 'callback' ? 'callback' : 'trial'}">${l.type === 'callback' ? 'Callback' : 'Trial'}</span>`)}
        ${cell('Source', l.source === 'whatsapp' ? '<span class="src whatsapp">WhatsApp</span>' : '<span class="src">Web</span>')}
        ${cell('Name', esc(l.name))}
        ${cell('Phone', (l.phone ? `<a href="tel:+91${esc(String(l.phone).replace(/\D/g, ''))}">${esc(l.phone)}</a>` : '') + contactLine(l))}
        ${cell('Slot', esc(l.preferredSlot))}
        ${cell('Goal', esc(l.goal))}
        ${cell('Language', esc(l.language))}
        ${cell('Session', `<span class="session" title="${esc(l.sessionId)}">${esc(String(l.sessionId || '').slice(0, 8))}</span>`)}
      </tr>`).join('')}</tbody></table>`;
  }

  async function load() {
    try {
      const res = await fetch('/api/admin/leads', { cache: 'no-store' });
      if (res.status === 401) return show('login');
      if (!res.ok) throw new Error(res.status);
      render(await res.json());
      show('leads');
    } catch {
      $('#leads').innerHTML = '<div class="empty">Could not load leads. Is the server running?</div>';
      show('leads');
    }
  }

  $('#login-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    $('#login-error').textContent = '';
    try {
      const res = await fetch('/api/admin/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password: $('#password').value }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        $('#login-error').textContent = data.error || 'Login failed.';
        return;
      }
      $('#password').value = '';
      load();
    } catch {
      $('#login-error').textContent = 'Could not reach the server.';
    }
  });

  $('#refresh').addEventListener('click', load);
  $('#logout').addEventListener('click', async () => {
    await fetch('/api/admin/logout', { method: 'POST' }).catch(() => {});
    show('login');
  });

  load();
  fetch('/api/config').then((r) => r.json()).then((c) => {
    $('#powered').textContent = c.mockMode ? 'Mock mode' : `Powered by ${c.providerLabel}`;
  }).catch(() => {});
})();
