// WhatsApp preview: talks to /api/whatsapp-sim, which runs the same handler as the real webhook.
(() => {
  'use strict';
  const $ = (s) => document.querySelector(s);
  const log = $('#log');
  const input = $('#input');
  const numberInput = $('#number');
  const NUMBER_KEY = 'wa-demo-number';
  const chatAs = $('#chat-as');
  let busy = false;
  // "Chat as" a fictional demo member ('' = new visitor / receptionist bot). ?member=ID preselects one.
  let member = new URLSearchParams(location.search).get('member') || '';

  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const time = () => new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  const TICKS = '<svg viewBox="0 0 16 11" aria-label="read"><path d="M1 6l3 3 6-7M6 8.5l1 1 6-7.5" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>';

  /** WhatsApp formatting -> HTML. Escapes first, so only our own tags are ever inserted. */
  function render(text) {
    return esc(text)
      .split('\n')
      .map((line) => line.replace(/^(\s*)- /, '$1• '))
      .join('\n')
      .replace(/(^|[\s(])\*(\S(?:[^*\n]*?\S)?)\*(?=$|[\s).,!?:;])/gm, '$1<strong>$2</strong>')
      .replace(/(^|[\s(])_(\S(?:[^_\n]*?\S)?)_(?=$|[\s).,!?:;])/gm, '$1<em>$2</em>')
      .replace(/(^|[\s(])~(\S(?:[^~\n]*?\S)?)~(?=$|[\s).,!?:;])/gm, '$1<s>$2</s>')
      .replace(/\n/g, '<br>');
  }

  const scroll = () => { log.scrollTop = log.scrollHeight; };
  function add(html, cls) {
    const el = document.createElement('div');
    el.className = cls;
    el.innerHTML = html;
    log.appendChild(el);
    scroll();
    return el;
  }
  const bubble = (text, dir) => add(`${render(text)}<span class="meta">${time()}${dir === 'out' ? TICKS : ''}</span>`, `msg ${dir}`);
  const note = (text) => add(esc(text), 'sys');

  function buttons(list) {
    const wrap = add('', 'buttons');
    for (const b of list) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.textContent = b.title;
      btn.addEventListener('click', () => send({ buttonId: b.id }, b.title));
      wrap.appendChild(btn);
    }
  }

  function setBusy(on) {
    busy = on;
    $('#send').disabled = on;
    log.querySelectorAll('.buttons button').forEach((b) => { b.disabled = on; });
  }

  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  async function send(payload, shownText) {
    if (busy) return;
    bubble(shownText, 'out');
    setBusy(true);
    const typing = add('<i></i><i></i><i></i>', 'typing');
    typing.setAttribute('aria-label', 'typing');
    try {
      const res = await fetch('/api/whatsapp-sim', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ from: numberInput.value, ...(member ? { member } : {}), ...payload }),
      });
      const data = await res.json().catch(() => ({}));
      typing.remove();
      if (!res.ok) { note(data.error || 'Something went wrong. Please try again.'); return; }
      if (!data.messages || !data.messages.length) note('(no reply)');
      for (const [i, m] of (data.messages || []).entries()) {
        if (i) await sleep(350); // split replies arrive one after another, like on a phone
        bubble(m.body, 'in');
        if (m.type === 'buttons') buttons(m.buttons || []);
      }
    } catch {
      typing.remove();
      note('Could not reach the server.');
    } finally {
      setBusy(false);
      input.focus();
    }
  }

  function intro() {
    log.innerHTML = '';
    note('Demo preview - messages are not sent to WhatsApp. Say hi to start.');
    if (member) note('Chatting as a fictional demo member. Check-ins and weight logs here show up on the owner dashboard (shared demo data, resettable).');
  }

  function applyMember() {
    $('#auto-row').hidden = !member;
    $('#member-note').hidden = !member;
    const url = new URL(location.href);
    if (member) url.searchParams.set('member', member); else url.searchParams.delete('member');
    history.replaceState(null, '', url);
  }

  // Bot-initiated sample message (fee reminder / nudge / weekly summary) shown as an incoming bubble.
  async function automated(type) {
    if (!member || busy) return;
    try {
      const res = await fetch(`/api/members/${encodeURIComponent(member)}/messages`);
      const data = await res.json().catch(() => ({}));
      const m = (data.messages || []).find((x) => x.type === type);
      if (!res.ok || !m) { note(data.error || 'Could not load the sample message.'); return; }
      add(`<span class="auto-label">${esc(m.label)} - automated message (demo)</span>${render(m.text)}<span class="meta">${time()}</span>`, 'msg in');
    } catch {
      note('Could not reach the server.');
    }
  }

  async function reset() {
    await fetch('/api/whatsapp-sim/reset', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ from: numberInput.value }),
    }).catch(() => {});
    intro();
  }

  $('#form').addEventListener('submit', (e) => {
    e.preventDefault();
    const text = input.value.trim();
    if (!text || busy) return;
    input.value = '';
    send({ text }, text);
  });
  $('#reset').addEventListener('click', reset);

  numberInput.value = sessionStorage.getItem(NUMBER_KEY) || numberInput.value;
  // A different number is a different WhatsApp user, so start a fresh conversation view.
  numberInput.addEventListener('change', () => { sessionStorage.setItem(NUMBER_KEY, numberInput.value.trim()); intro(); });

  fetch('/api/config').then((r) => r.json()).then((c) => {
    const name = (c.gym && c.gym.name) || 'Gym';
    document.querySelectorAll('[data-gym]').forEach((el) => { el.textContent = name; });
    $('#avatar').textContent = name.split(/\s+/).map((w) => w[0]).join('').slice(0, 2).toUpperCase();
    $('#mock-note').hidden = !c.mockMode;
  }).catch(() => {});

  document.querySelectorAll('[data-auto]').forEach((b) => b.addEventListener('click', () => automated(b.dataset.auto)));
  chatAs.addEventListener('change', () => {
    member = chatAs.value;
    applyMember();
    reset().then(() => send({ text: 'hi' }, 'hi'));
  });

  // Fill "Chat as" with the fictional demo members (unknown ?member= falls back to the receptionist).
  const membersReady = fetch('/api/members').then((r) => r.json()).then((d) => {
    for (const m of d.members || []) chatAs.add(new Option(`${m.name} (demo member)`, m.id));
  }).catch(() => {}).then(() => {
    if (![...chatAs.options].some((o) => o.value === member)) member = '';
    chatAs.value = member;
    applyMember();
  });

  // Every page load is a fresh conversation: reset the server-side session, then say hi so the greeting + buttons show.
  membersReady.then(reset).then(() => send({ text: 'hi' }, 'hi'));
})();
