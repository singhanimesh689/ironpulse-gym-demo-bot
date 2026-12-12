// Landing page rendered from /api/config + floating chat widget streaming SSE from /api/chat.
(() => {
  'use strict';

  const $ = (sel) => document.querySelector(sel);
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const get = (obj, path) => path.split('.').reduce((o, k) => (o == null ? o : o[k]), obj);
  let cfg = null;

  const money = (n) => `${cfg.currencySymbol || '₹'}${Number(n).toLocaleString('en-IN')}`;
  const initials = (name) => String(name).split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0].toUpperCase()).join('');

  // ---------- landing page ----------
  const FACILITY_ICON = '<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path d="M6.5 12h11M4 9v6M20 9v6M7 7v10M17 7v10" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>';

  function renderPage() {
    const b = cfg.brand || {};
    const root = document.documentElement.style;
    if (b.primary) root.setProperty('--primary', b.primary);
    if (b.accent) root.setProperty('--accent', b.accent);
    if (b.background) root.setProperty('--bg', b.background);
    if (b.surface) root.setProperty('--surface', b.surface);

    document.title = `${cfg.gym.name} - AI receptionist demo`;
    document.querySelectorAll('[data-bind]').forEach((el) => { el.textContent = get(cfg, el.dataset.bind) ?? ''; });
    $('#chat-title').textContent = cfg.botName;

    const first = cfg.hours && cfg.hours[0];
    $('#hero-facts').innerHTML = [
      first && `<li><strong>${esc(first.open)} - ${esc(first.close)}</strong> ${esc(first.days)}</li>`,
      cfg.plans && cfg.plans.length && `<li>Plans from <strong>${esc(money(Math.min(...cfg.plans.map((p) => p.price / p.durationMonths))))}/month</strong> (annual plan)</li>`,
      cfg.freeTrial && `<li><strong>${esc(cfg.freeTrial.duration)}</strong> free trial</li>`,
    ].filter(Boolean).join('');

    $('#joining-fee').textContent = cfg.joiningFee ? `One-time joining fee: ${money(cfg.joiningFee)}` : '';
    $('#plans-grid').innerHTML = (cfg.plans || []).map((p) => `
      <article class="card plan${p.highlight ? ' highlight' : ''}">
        ${p.highlight ? '<span class="plan-tag">Best value</span>' : ''}
        <h3>${esc(p.name)}</h3>
        <div class="price">${esc(money(p.price))}</div>
        <div class="per-month">${p.durationMonths > 1 ? `≈ ${esc(money(Math.round(p.price / p.durationMonths)))}/month · ${p.durationMonths} months` : 'per month'}</div>
        <ul>${(p.features || []).map((f) => `<li>${esc(f)}</li>`).join('')}</ul>
        <button class="btn ${p.highlight ? 'btn-primary' : 'btn-ghost'}" data-ask="Tell me about the ${esc(p.name)} plan">Ask about this plan</button>
      </article>`).join('');

    const extras = [];
    if (cfg.personalTraining) {
      const pt = cfg.personalTraining;
      extras.push(`<div class="card"><h3>Personal training</h3><div class="extra-price">${esc(money(pt.price))}<span class="muted small"> / ${esc(pt.period)} · ${esc(pt.sessions)} sessions</span></div><p class="muted">${esc(pt.description)}</p></div>`);
    }
    if (cfg.dietConsult) {
      extras.push(`<div class="card"><h3>Diet consult</h3><div class="extra-price">${esc(money(cfg.dietConsult.price))}<span class="muted small"> initial consult</span></div><p class="muted">${esc(cfg.dietConsult.description)}</p></div>`);
    }
    $('#extras').innerHTML = extras.join('');

    const rows = (items, cell) => items.map((x) => `<tr><th scope="row">${esc(x.days)}</th><td>${cell(x)}</td></tr>`).join('');
    $('#hours-table tbody').innerHTML = rows(cfg.hours || [], (h) => `${esc(h.open)} - ${esc(h.close)}`);
    $('#slots-table tbody').innerHTML = rows(cfg.trialSlots || [], (s) => (s.windows || []).map(esc).join('<br>'));
    if (cfg.freeTrial) $('#trial-bring').textContent = `${cfg.freeTrial.description} Bring: ${(cfg.freeTrial.bring || []).join(', ')}.`;

    $('#trainers-grid').innerHTML = (cfg.trainers || []).map((t) => `
      <article class="card trainer">
        <div class="avatar" aria-hidden="true">${esc(initials(t.name))}</div>
        <h3>${esc(t.name)}</h3>
        <p>${esc(t.speciality)}</p>
        <div class="tags" aria-label="Languages">${(t.languages || []).map((l) => `<span class="tag">${esc(l)}</span>`).join('')}</div>
      </article>`).join('');

    $('#facilities-grid').innerHTML = (cfg.facilities || []).map((f) => `
      <article class="card facility"><div class="facility-icon">${FACILITY_ICON}</div><div><h3>${esc(f.name)}</h3><p>${esc(f.description)}</p></div></article>`).join('');

    const phone = $('#contact-phone');
    phone.textContent = cfg.gym.phone;
    phone.href = `tel:${String(cfg.gym.phone).replace(/[^\d+]/g, '')}`;
    const email = $('#contact-email');
    email.textContent = cfg.gym.email;
    email.href = `mailto:${cfg.gym.email}`;

    $('#mock-strip').hidden = !cfg.mockMode;
    $('#powered').textContent = cfg.mockMode ? 'Mock mode' : `Powered by ${cfg.providerLabel}`;
  }

  // ---------- chat ----------
  const panel = $('#chat-panel');
  const launcher = $('#chat-launcher');
  const log = $('#chat-log');
  const form = $('#chat-form');
  const input = $('#chat-input');
  const sendBtn = $('#chat-send');
  let streaming = false;
  let greeted = false;

  function newSessionId() {
    const id = (crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`).replace(/[^A-Za-z0-9_-]/g, '');
    sessionStorage.setItem('chatSessionId', id);
    return id;
  }
  let sessionId = sessionStorage.getItem('chatSessionId') || newSessionId();

  /** Safe minimal markdown: escape first, then **bold**, "- " lists, line breaks. */
  function renderMarkdown(text) {
    const lines = esc(text).split('\n');
    let html = '';
    let inList = false;
    for (const line of lines) {
      const item = line.match(/^\s*[-•]\s+(.*)$/);
      if (item) {
        if (!inList) { html += '<ul>'; inList = true; }
        html += `<li>${item[1]}</li>`;
        continue;
      }
      if (inList) { html += '</ul>'; inList = false; }
      html += line.trim() ? `<p>${line}</p>` : '<p>&nbsp;</p>';
    }
    if (inList) html += '</ul>';
    return html.replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>').replace(/(<p>&nbsp;<\/p>)+$/, '');
  }

  const scrollDown = () => { log.scrollTop = log.scrollHeight; };

  function addBubble(kind, text) {
    const el = document.createElement('div');
    el.className = `msg ${kind}`;
    if (kind === 'user') el.textContent = text;
    else el.innerHTML = renderMarkdown(text);
    log.appendChild(el);
    scrollDown();
    return el;
  }

  function addTyping() {
    const el = document.createElement('div');
    el.className = 'typing';
    el.setAttribute('aria-label', 'Receptionist is typing');
    el.innerHTML = '<span></span><span></span><span></span>';
    log.appendChild(el);
    scrollDown();
    return el;
  }

  function addLeadCard(lead) {
    const el = document.createElement('div');
    el.className = 'lead-card';
    el.setAttribute('role', 'status');
    const title = lead.type === 'callback' ? 'Callback request saved ✓' : 'Free trial request saved ✓';
    const detail = lead.type === 'callback'
      ? `The owner will call ${lead.phone}.`
      : [lead.name, lead.preferredSlot, lead.phone].filter(Boolean).join(' · ');
    el.innerHTML = `<div class="tick" aria-hidden="true">✓</div><div><strong>${esc(title)}</strong><span>${esc(detail)}</span></div>`;
    log.appendChild(el);
    scrollDown();
  }

  function addError(message, retryText) {
    const el = document.createElement('div');
    el.className = 'msg error';
    el.setAttribute('role', 'alert');
    el.innerHTML = `<p>${esc(message)}</p>`;
    if (retryText) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.textContent = 'Retry';
      btn.addEventListener('click', () => { el.remove(); send(retryText, { echo: false }); });
      el.appendChild(btn);
    }
    log.appendChild(el);
    scrollDown();
  }

  function setBusy(busy) {
    streaming = busy;
    input.disabled = busy;
    sendBtn.disabled = busy;
    document.querySelectorAll('.chip').forEach((c) => { c.disabled = busy; });
    if (!busy && !panel.hidden) input.focus();
  }

  async function send(text, { echo = true } = {}) {
    text = String(text || '').trim().slice(0, 500);
    if (!text || streaming) return;
    if (echo) addBubble('user', text);
    setBusy(true);
    const typing = addTyping();
    let bubble = null;
    let raw = '';
    let failed = false;

    const fail = (msg) => { failed = true; addError(msg, text); };

    try {
      const res = await fetch('/api/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sessionId, message: text }),
      });
      if (!res.ok || !res.body) {
        const data = await res.json().catch(() => ({}));
        fail(data.error || 'Could not reach the receptionist. Please try again.');
        return;
      }
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        let idx;
        while ((idx = buffer.indexOf('\n\n')) !== -1) {
          const frame = buffer.slice(0, idx);
          buffer = buffer.slice(idx + 2);
          const data = frame.split('\n').filter((l) => l.startsWith('data:')).map((l) => l.slice(5).trim()).join('');
          if (!data) continue;
          let evt;
          try { evt = JSON.parse(data); } catch { continue; }
          if (evt.type === 'text') {
            if (!bubble) { typing.remove(); bubble = addBubble('bot', ''); }
            raw += evt.text;
            bubble.innerHTML = renderMarkdown(raw);
            scrollDown();
          } else if (evt.type === 'lead' && evt.lead) {
            addLeadCard(evt.lead);
          } else if (evt.type === 'error') {
            fail(evt.message || 'Something went wrong.');
          }
        }
      }
      if (!bubble && !failed) fail('No reply received. Please try again.');
    } catch {
      fail('Connection lost. Please check your internet and try again.');
    } finally {
      typing.remove();
      setBusy(false);
    }
  }

  function greet() {
    if (greeted) return;
    greeted = true;
    addBubble('bot', cfg ? cfg.greeting : 'Hi! How can I help?');
  }

  function openChat(prefill) {
    panel.hidden = false;
    launcher.setAttribute('aria-expanded', 'true');
    $('#unread-dot').hidden = true;
    greet();
    if (prefill) send(prefill);
    else input.focus();
  }
  function closeChat() {
    panel.hidden = true;
    launcher.setAttribute('aria-expanded', 'false');
    launcher.focus();
  }

  launcher.addEventListener('click', () => (panel.hidden ? openChat() : closeChat()));
  $('#chat-close').addEventListener('click', closeChat);
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !panel.hidden) closeChat(); });

  $('#chat-reset').addEventListener('click', async () => {
    if (streaming) return;
    fetch('/api/chat/reset', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ sessionId }) }).catch(() => {});
    sessionId = newSessionId();
    log.innerHTML = '';
    greeted = false;
    greet();
    input.focus();
  });

  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const text = input.value;
    input.value = '';
    send(text);
  });

  $('#chips').addEventListener('click', (e) => {
    const chip = e.target.closest('.chip');
    if (chip) send(chip.dataset.msg);
  });

  // Page CTAs: "Book a free trial", "Ask about this plan", etc.
  document.addEventListener('click', (e) => {
    const el = e.target.closest('[data-action], [data-ask]');
    if (!el) return;
    if (el.dataset.ask) openChat(el.dataset.ask);
    else if (el.dataset.action === 'trial') openChat("I'd like to book a free trial");
    else if (el.dataset.action === 'chat') openChat();
  });

  fetch('/api/config')
    .then((r) => (r.ok ? r.json() : Promise.reject(new Error(r.status))))
    .then((data) => { cfg = data; renderPage(); })
    .catch(() => { document.querySelector('.demo-banner').textContent += ' - could not load gym details (is the server running?)'; });
})();
