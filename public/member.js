// Member view (demo): /member = chooser, /member/:id = mobile-first member card layout. All text escaped.
(() => {
  'use strict';
  const { esc, fmtDate, money, api, feeBadge, weightChart, calendar, measurements, workoutList, dietTable } = window.MM;
  const app = document.getElementById('app');
  const status = (msg) => { document.getElementById('status').textContent = msg || ''; };
  const id = decodeURIComponent((location.pathname.match(/^\/member\/([^/]+)\/?$/) || [])[1] || '');

  function ring(pct) {
    const r = 40, c = 2 * Math.PI * r, p = Math.max(0, Math.min(100, Number(pct) || 0));
    return `<svg viewBox="0 0 100 100" role="img" aria-label="${p}% of the way to the goal weight"><circle class="bg" cx="50" cy="50" r="${r}"/>
      <circle class="fg" cx="50" cy="50" r="${r}" stroke-dasharray="${(c * p) / 100} ${c}"/><text x="50" y="57" text-anchor="middle">${p}%</text></svg>`;
  }

  async function chooser() {
    const { members } = await api('/api/members');
    app.innerHTML = `<section class="card"><h2>Choose a demo member</h2><p class="muted small">All members are fictional.</p>
      <div class="mm-choose">${members.map((m) => `<a href="/member/${esc(m.id)}"><div class="card"><strong>${esc(m.name)}</strong>
        <p class="muted small" style="margin:4px 0 0">${esc(m.plan)} · ${esc(m.goalType)} · ${esc(m.weight.currentKg)} → ${esc(m.weight.goalKg)} kg</p></div></a>`).join('')}</div></section>`;
  }

  async function render() {
    const { member: m } = await api(`/api/members/${encodeURIComponent(id)}`);
    const w = m.todaysWorkout;
    document.title = `${m.firstName} - Member view (demo) - IronPulse Fitness`;
    app.innerHTML = `
      <section class="card">
        <p class="mm-hello">Hi ${esc(m.firstName)} 👋</p>
        <p class="muted" style="margin:4px 0 0">${esc(m.plan)} member · goal: ${esc(m.goal.type)} · ${esc(m.streak)}-day streak</p>
        <div class="mm-actions"><button class="btn btn-primary" id="checkin" type="button" ${m.checkedInToday ? 'disabled' : ''}>${m.checkedInToday ? 'Checked in today ✓' : 'Check in'}</button>
          <a class="btn btn-ghost" href="/whatsapp-demo?member=${esc(m.id)}">Chat on WhatsApp (demo)</a></div>
      </section>
      <section class="card" aria-labelledby="w-h"><h2 id="w-h">Today's workout · ${esc(w.day)}</h2><p><b>${esc(w.title)}</b></p>${workoutList(w)}
        ${w.rest && w.next ? `<h3>Next: ${esc(w.next.day)} - ${esc(w.next.title)}</h3>${workoutList(w.next)}` : ''}
        <p class="muted small" style="margin-top:8px">Plan: ${esc(m.workoutPlan.name)}</p></section>
      <section class="card" aria-labelledby="d-h"><h2 id="d-h">Today's diet</h2>${dietTable(m.dietPlan)}</section>
      <section class="card" aria-labelledby="g-h"><h2 id="g-h">Target &amp; goal weight</h2>
        <div class="mm-ring">${ring(m.weight.progressPct)}<div><p style="margin:0"><b>${esc(m.goal.currentWeightKg)} kg</b> → ${esc(m.goal.goalWeightKg)} kg</p>
          <p class="muted small" style="margin:4px 0 0">${esc(m.eta.text)}</p><p class="muted small" style="margin:4px 0 0">Target date ${esc(fmtDate(m.goal.targetDate))} · ${esc(m.goal.weeklyTarget)}</p></div></div>
        <h3>Weight progress</h3>${weightChart(m.weightHistory, m.goal.goalWeightKg)}
        <h3>Measurements</h3>${measurements(m.measurements)}</section>
      <section class="card" aria-labelledby="a-h"><h2 id="a-h">Attendance</h2>
        <div class="mm-stat"><div><b>${esc(m.streak)}</b><span>day streak</span></div><div><b>${esc(m.visitsThisWeek)}</b><span>this week</span></div><div><b>${esc(m.visitsThisMonth)}</b><span>this month</span></div></div>
        ${calendar(m.last30)}</section>
      <section class="card" aria-labelledby="f-h"><h2 id="f-h">Membership fee</h2>
        <p>${feeBadge(m.fee)} <b>${esc(money(m.fee.amount))}</b> (${esc(m.plan)})</p>
        <p class="muted small">Next due ${esc(fmtDate(m.fee.dueDate))} · last paid ${esc(fmtDate(m.fee.lastPaid))}. Pay at the front desk (demo).</p></section>`;
    document.getElementById('checkin').addEventListener('click', async () => {
      try {
        const r = await api(`/api/members/${encodeURIComponent(m.id)}/checkin`, {});
        status(r.already ? 'Already checked in today.' : `Checked in! Streak: ${r.streak} days.`);
        await render();
      } catch (err) { status(err.message); }
    });
  }

  (id ? render() : chooser()).catch((err) => {
    app.innerHTML = `<section class="card mm-empty"><h2>Member not found</h2><p class="muted">${esc(err.message)}</p><a class="btn btn-primary" href="/member">Choose a demo member</a></section>`;
  });
})();
