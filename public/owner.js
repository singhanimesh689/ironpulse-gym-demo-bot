// Owner / trainer dashboard (demo). Data: /api/members (fictional, in memory). All text escaped via MM.esc.
(() => {
  'use strict';
  const { esc, fmtDate, money, api, feeBadge, progressBar, weightChart, calendar, dots, waText, measurements, workoutList, dietTable } = window.MM;
  const $ = (s) => document.querySelector(s);
  let data = { members: [], kpis: {} };
  let filter = 'all';
  let selected = null;

  const status = (msg) => { $('#status').textContent = msg || ''; };
  const lastSeen = (m) => (m.daysSinceLastVisit === null ? 'Never' : m.daysSinceLastVisit === 0 ? 'Today' : `${m.daysSinceLastVisit}d ago`);

  // ---------- list ----------
  function renderKpis(k) {
    const cards = [
      [k.activeMembers, 'Active members'],
      [k.checkedInToday, 'Checked in today'],
      [`${k.feesOverdueCount} · ${money(k.feesOverdueAmount)}`, 'Fees overdue', k.feesOverdueCount ? 'bad' : ''],
      [k.feesDueSoonCount, 'Fees due within 7 days'],
      [k.inactive7, 'Not seen in 7+ days', k.inactive7 ? 'bad' : ''],
      [k.avgVisitsPerWeek, 'Avg visits / member / week'],
    ];
    $('#kpis').innerHTML = cards.map(([v, l, c]) => `<div class="mm-kpi ${c || ''}"><b>${esc(v)}</b><span>${esc(l)}</span></div>`).join('');
  }

  const FILTERS = {
    all: () => true,
    overdue: (m) => m.fee.status === 'overdue',
    inactive: (m) => m.daysSinceLastVisit === null || m.daysSinceLastVisit >= 7,
    goal: (m) => m.weight.progressPct >= 85,
  };

  function renderRows() {
    const q = $('#search').value.trim().toLowerCase();
    const rows = data.members.filter(FILTERS[filter]).filter((m) => !q || `${m.name} ${m.plan} ${m.goalType}`.toLowerCase().includes(q));
    $('#empty').hidden = rows.length > 0;
    $('#rows').innerHTML = rows.map((m) => `<tr class="mm-row ${m.id === selected ? 'sel' : ''}" data-row="${esc(m.id)}">
      <td data-label="Name"><button type="button" class="linkish" data-open="${esc(m.id)}" aria-label="View details for ${esc(m.name)}">${esc(m.name)}</button>
        <button type="button" class="mm-view" data-open="${esc(m.id)}" tabindex="-1" aria-hidden="true">View ›</button></td>
      <td data-label="Plan">${esc(m.plan)}</td>
      <td data-label="Goal">${esc(m.goalType)}</td>
      <td data-label="Last visit">${esc(lastSeen(m))}</td>
      <td data-label="Streak">${esc(m.streak)} day${m.streak === 1 ? '' : 's'}</td>
      <td data-label="Fee">${feeBadge(m.fee)}</td>
      <td data-label="Weight" class="mm-weight">${esc(m.weight.currentKg)} → ${esc(m.weight.goalKg)} kg <small>(${m.weight.reached ? 'goal reached' : `${esc(m.weight.progressPct)}%`})</small>${progressBar(m.weight.progressPct, `${m.name}: ${m.weight.progressPct}% to goal`)}</td>
    </tr>`).join('');
  }

  function renderAttendance() {
    $('#att-rows').innerHTML = data.members.map((m) => `<tr><th scope="row" class="small">${esc(m.name)}</th><td>${dots(m.last14)}</td><td class="small muted">${esc(m.last14.filter((d) => d.visited).length)}/14</td></tr>`).join('');
    const n = Number($('#gone-days').value);
    const gone = data.members.filter((m) => m.daysSinceLastVisit === null || m.daysSinceLastVisit >= n).sort((a, b) => (b.daysSinceLastVisit ?? 999) - (a.daysSinceLastVisit ?? 999));
    $('#gone').innerHTML = gone.length
      ? gone.map((m) => `<li><button type="button" class="linkish" data-open="${esc(m.id)}">${esc(m.name)}</button> <span class="muted small">- ${m.daysSinceLastVisit === null ? 'never visited' : `last seen ${esc(m.daysSinceLastVisit)} days ago (${esc(fmtDate(m.lastVisit))})`}</span>
          <button type="button" class="btn btn-ghost btn-sm" data-nudge="${esc(m.id)}" style="margin-left:6px">Send nudge (simulated)</button></li>`).join('')
      : `<li class="muted small">Everyone has visited in the last ${esc(n)} days.</li>`;
  }

  async function load() {
    data = await api('/api/members');
    renderKpis(data.kpis);
    renderRows();
    renderAttendance();
    if (selected) await openDetail(selected, false);
  }

  // ---------- detail ----------
  async function openDetail(id, scroll = true) {
    selected = id;
    renderRows();
    const { member: m, today } = await api(`/api/members/${encodeURIComponent(id)}`);
    const todayIdx = m.workoutPlan.week.findIndex((d) => d.day === m.todaysWorkout.day);
    const el = $('#detail');
    el.hidden = false;
    el.innerHTML = `
      <div class="mm-head"><h2 id="detail-h" tabindex="-1" style="margin:0 auto 0 0">${esc(m.name)} <span class="badge">Demo member</span></h2>
        <nav aria-label="Member links"><a class="btn btn-ghost btn-sm" href="/member/${esc(m.id)}">Open member view</a>
        <a class="btn btn-ghost btn-sm" href="/whatsapp-demo?member=${esc(m.id)}">Chat as this member</a></nav></div>
      <p class="muted small">${esc(m.plan)} plan · joined ${esc(fmtDate(m.joinDate))} · goal: ${esc(m.goal.type)} · today ${esc(fmtDate(today))}</p>
      <div class="mm-actions">
        <button class="btn btn-primary" data-act="remind" data-type="fee">Send fee reminder</button>
        <button class="btn btn-ghost" data-act="remind" data-type="missed">Send missed-workout nudge</button>
        <button class="btn btn-ghost" data-act="remind" data-type="weekly">Send weekly summary</button>
        <button class="btn btn-ghost" data-act="pay">Mark fee paid</button>
        <button class="btn btn-ghost" data-act="checkin">Check in (demo)</button>
      </div>
      <div class="mm-grid mm-two" style="margin-top:16px">
        <div>
          <h3>Fee</h3>
          <p>${feeBadge(m.fee)} <b>${esc(money(m.fee.amount))}</b> · next due ${esc(fmtDate(m.fee.dueDate))} · last paid ${esc(fmtDate(m.fee.lastPaid))}</p>
          <h3>Targets</h3>
          <div class="mm-stat"><div><b>${esc(m.goal.currentWeightKg)} kg</b><span>now (start ${esc(m.goal.startWeightKg)})</span></div><div><b>${esc(m.goal.goalWeightKg)} kg</b><span>goal by ${esc(fmtDate(m.goal.targetDate))}</span></div><div><b>${esc(m.weight.progressPct)}%</b><span>of the way</span></div></div>
          ${progressBar(m.weight.progressPct)}
          <p class="small muted" style="margin-top:8px">${esc(m.eta.text)} Weekly target: ${esc(m.goal.weeklyTarget)} (this week ${esc(m.visitsThisWeek)}).</p>
          <form class="mm-toolbar" id="weight-form"><label class="small" for="w-kg">Log weight (kg)</label>
            <input class="mm-input" id="w-kg" type="number" step="0.1" min="20" max="300" inputmode="decimal" required style="max-width:110px">
            <button class="btn btn-ghost btn-sm" type="submit">Save</button></form>
          <h3>Weight history</h3>${weightChart(m.weightHistory, m.goal.goalWeightKg)}
          <h3>Measurements</h3>${measurements(m.measurements)}
        </div>
        <div>
          <h3>Attendance - last 30 days</h3>
          <div class="mm-stat"><div><b>${esc(m.streak)}</b><span>day streak</span></div><div><b>${esc(m.visitsThisMonth)}</b><span>visits this month</span></div><div><b>${esc(lastSeen(m))}</b><span>last visit</span></div></div>
          ${calendar(m.last30)}
          <h3>Diet plan</h3>${dietTable(m.dietPlan)}
          <h3>Sent reminders (simulated)</h3>
          ${m.reminders.length ? `<ul class="mm-log">${m.reminders.map((r) => `<li><b>${esc(r.label)}</b> <span class="muted">${esc(new Date(r.at).toLocaleString())} - simulated, not sent</span></li>`).join('')}</ul>` : '<p class="muted small">None yet.</p>'}
        </div>
      </div>
      <h3>Workout plan: ${esc(m.workoutPlan.name)}</h3>
      <div class="mm-week">${m.workoutPlan.week.map((d, i) => `<div class="${i === todayIdx ? 'today' : ''}"><b>${esc(d.day)}${i === todayIdx ? ' (today)' : ''}</b> - ${esc(d.title)}
        ${d.exercises.length ? `<ul>${d.exercises.map((e) => `<li>${esc(e.name)} ${esc(e.sets)}x${esc(e.reps)}</li>`).join('')}</ul>` : ''}</div>`).join('')}</div>
      <details style="margin-top:12px"><summary>Today's workout as a list</summary>${workoutList(m.todaysWorkout)}</details>`;
    if (scroll) {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
      $('#detail-h').focus({ preventScroll: true }); // keyboard + screen-reader users land on the opened member
    }
  }

  function showPreviews(list) {
    $('#preview-body').innerHTML = list.length
      ? list.map((p) => `<div class="mm-wa"><span class="to">To ${esc(p.name)} · ${esc(p.label)} · simulated</span>${waText(p.text)}</div>`).join('')
      : '<p>No members with overdue fees right now.</p>';
    $('#preview').showModal();
  }

  async function act(btn) {
    const id = selected;
    const name = (data.members.find((m) => m.id === id) || {}).name || '';
    try {
      if (btn.dataset.act === 'remind') {
        const { reminder } = await api(`/api/members/${encodeURIComponent(id)}/remind`, { type: btn.dataset.type });
        showPreviews([{ ...reminder, name }]);
      } else if (btn.dataset.act === 'pay') {
        const { fee } = await api(`/api/members/${encodeURIComponent(id)}/pay`, {});
        status(`Fee marked paid for ${name} (demo). Next due ${fmtDate(fee.dueDate)}.`);
      } else if (btn.dataset.act === 'checkin') {
        const r = await api(`/api/members/${encodeURIComponent(id)}/checkin`, {});
        status(r.already ? `${name} is already checked in today.` : `${name} checked in. Streak: ${r.streak} days.`);
      }
      await load();
    } catch (err) { status(err.message); }
  }

  // ---------- events ----------
  document.addEventListener('click', (e) => {
    // Name button, "View" pill, or anywhere on a table row (handy on phones) opens the detail section.
    const open = e.target.closest('[data-open]') || (!e.target.closest('a, button, input') && e.target.closest('#rows tr[data-row]'));
    if (open) return openDetail(open.dataset.open || open.dataset.row).catch((err) => status(err.message));
    const nudge = e.target.closest('[data-nudge]');
    if (nudge) {
      const m = data.members.find((x) => x.id === nudge.dataset.nudge);
      return api(`/api/members/${encodeURIComponent(m.id)}/remind`, { type: 'missed' })
        .then(({ reminder }) => { showPreviews([{ ...reminder, name: m.name }]); return load(); }).catch((err) => status(err.message));
    }
    const a = e.target.closest('[data-act]');
    if (a && selected) act(a);
  });
  document.addEventListener('submit', async (e) => {
    if (e.target.id !== 'weight-form') return;
    e.preventDefault();
    try {
      const r = await api(`/api/members/${encodeURIComponent(selected)}/weight`, { kg: Number($('#w-kg').value) });
      status(`Weight logged: ${r.kg} kg (${r.deltaKg > 0 ? '+' : ''}${r.deltaKg} kg).`);
      await load();
    } catch (err) { status(err.message); }
  });
  $('#filters').addEventListener('click', (e) => {
    const b = e.target.closest('[data-filter]');
    if (!b) return;
    filter = b.dataset.filter;
    document.querySelectorAll('[data-filter]').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
    renderRows();
  });
  $('#search').addEventListener('input', renderRows);
  $('#gone-days').addEventListener('change', renderAttendance);
  $('#preview-close').addEventListener('click', () => $('#preview').close());
  $('#bulk').addEventListener('click', async () => {
    const overdue = data.members.filter((m) => m.fee.status === 'overdue');
    try {
      const out = [];
      for (const m of overdue) out.push({ ...(await api(`/api/members/${encodeURIComponent(m.id)}/remind`, { type: 'fee' })).reminder, name: m.name });
      showPreviews(out);
      await load();
    } catch (err) { status(err.message); }
  });
  $('#reset').addEventListener('click', async () => {
    if (!confirm('Reset all demo members to the starting data?')) return;
    try { await api('/api/members-demo/reset', {}); status('Demo data reset.'); await load(); } catch (err) { status(err.message); }
  });

  load().catch((err) => status(`Could not load demo data: ${err.message}`));
})();
