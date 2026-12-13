// Shared helpers for the member-management demo pages (/owner, /member). No dependencies.
// Every piece of text from the API goes through esc() before it reaches innerHTML.
(() => {
  'use strict';
  const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const num = (n) => (Number.isFinite(Number(n)) ? Number(n) : 0);
  const fmtDate = (s) => { const [y, m, d] = String(s || '').split('-').map(Number); return y ? `${d} ${MONTHS[m - 1]} ${y}` : '-'; };
  const shortDate = (s) => { const [, m, d] = String(s || '').split('-').map(Number); return m ? `${d} ${MONTHS[m - 1]}` : ''; };
  const money = (n) => `₹${num(n).toLocaleString('en-IN')}`;

  async function api(url, body) {
    const opts = body === undefined ? {} : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) };
    const res = await fetch(url, opts);
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || `Request failed (${res.status})`);
    return data;
  }

  const FEE_CLASS = { paid: 'ok', 'due-soon': 'warn', 'due-today': 'warn', overdue: 'bad' };
  const feeBadge = (fee) => `<span class="mm-badge ${FEE_CLASS[fee.status] || ''}">${esc(fee.label)}</span>`;

  const progressBar = (pct, label) => `<div class="mm-bar" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${num(pct)}" aria-label="${esc(label || 'Progress to goal')}"><span style="width:${Math.max(0, Math.min(100, num(pct)))}%"></span></div>`;

  /** Inline SVG line chart of weigh-ins with a dashed goal line. */
  function weightChart(history, goalKg) {
    const pts = (history || []).map((h) => ({ date: String(h.date), kg: num(h.kg) }));
    if (!pts.length) return '<p class="muted small">No weigh-ins yet.</p>';
    const W = 340, H = 170, L = 36, R = 12, T = 12, B = 26;
    const vals = [...pts.map((p) => p.kg), num(goalKg)];
    let lo = Math.floor(Math.min(...vals) - 1), hi = Math.ceil(Math.max(...vals) + 1);
    if (hi - lo < 4) { lo -= 1; hi += 1; }
    const t0 = Date.parse(pts[0].date), t1 = Date.parse(pts[pts.length - 1].date);
    const x = (d) => (t1 === t0 ? L + (W - L - R) / 2 : L + ((Date.parse(d) - t0) / (t1 - t0)) * (W - L - R));
    const y = (kg) => T + ((hi - kg) / (hi - lo)) * (H - T - B);
    const ticks = [lo, Math.round((lo + hi) / 2), hi];
    const line = pts.map((p) => `${x(p.date).toFixed(1)},${y(p.kg).toFixed(1)}`).join(' ');
    const first = pts[0], last = pts[pts.length - 1];
    const label = `Weight chart: ${first.kg} kg on ${fmtDate(first.date)} to ${last.kg} kg on ${fmtDate(last.date)}; goal ${num(goalKg)} kg.`;
    return `<svg class="mm-chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(label)}">
      <title>${esc(label)}</title>
      ${ticks.map((v) => `<line x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}" class="grid"/><text x="${L - 6}" y="${y(v) + 4}" text-anchor="end">${v}</text>`).join('')}
      <line x1="${L}" x2="${W - R}" y1="${y(num(goalKg))}" y2="${y(num(goalKg))}" class="goal"/>
      <text x="${W - R}" y="${y(num(goalKg)) - 5}" text-anchor="end" class="goal-label">goal ${esc(goalKg)} kg</text>
      <polyline points="${line}" class="line"/>
      ${pts.map((p) => `<circle cx="${x(p.date).toFixed(1)}" cy="${y(p.kg).toFixed(1)}" r="3"><title>${esc(fmtDate(p.date))}: ${esc(p.kg)} kg</title></circle>`).join('')}
      <text x="${L}" y="${H - 6}">${esc(shortDate(first.date))}</text>
      <text x="${W - R}" y="${H - 6}" text-anchor="end">${esc(shortDate(last.date))}</text>
    </svg>`;
  }

  /** 30-day attendance calendar (oldest first). */
  function calendar(days) {
    const list = days || [];
    const n = list.filter((d) => d.visited).length;
    return `<div class="mm-cal" role="img" aria-label="${n} visits in the last ${list.length} days">${list.map((d) =>
      `<span class="${d.visited ? 'on' : ''}" title="${esc(fmtDate(d.date))}${d.visited ? ' - visited' : ''}">${esc(String(d.date).slice(8).replace(/^0/, ''))}</span>`).join('')}</div>
      <p class="muted small">${n} visit${n === 1 ? '' : 's'} in the last ${list.length} days. Highlighted = checked in.</p>`;
  }

  const dots = (days) => `<span class="mm-dots" role="img" aria-label="${(days || []).filter((d) => d.visited).length} of ${(days || []).length} days visited">${(days || []).map((d) => `<i class="${d.visited ? 'on' : ''}" title="${esc(fmtDate(d.date))}"></i>`).join('')}</span>`;

  /** WhatsApp formatting (*bold*, _italic_, - bullets) -> safe HTML. Escapes first. */
  function waText(text) {
    return esc(text).split('\n').map((l) => l.replace(/^(\s*)- /, '$1• ')).join('\n')
      .replace(/(^|[\s(])\*(\S(?:[^*\n]*?\S)?)\*(?=$|[\s).,!?:;])/gm, '$1<strong>$2</strong>')
      .replace(/(^|[\s(])_(\S(?:[^_\n]*?\S)?)_(?=$|[\s).,!?:;])/gm, '$1<em>$2</em>')
      .replace(/\n/g, '<br>');
  }

  function measurements(m) {
    return `<table class="mm-table"><thead><tr><th scope="col">Measure</th><th scope="col">Start</th><th scope="col">Now</th><th scope="col">Change</th></tr></thead><tbody>${
      Object.entries(m || {}).map(([k, v]) => { const d = Math.round((num(v.nowCm) - num(v.startCm)) * 10) / 10;
        return `<tr><th scope="row">${esc(k[0].toUpperCase() + k.slice(1))}</th><td>${esc(v.startCm)} cm</td><td>${esc(v.nowCm)} cm</td><td>${d > 0 ? '+' : ''}${d} cm</td></tr>`; }).join('')
    }</tbody></table>`;
  }

  function workoutList(day) {
    if (!day.exercises || !day.exercises.length) return `<p class="muted">${esc(day.title)} - recover, stretch and walk.</p>`;
    return `<ul class="mm-list">${day.exercises.map((e) => `<li><span>${esc(e.name)}</span><b>${esc(e.sets)} x ${esc(e.reps)}</b></li>`).join('')}</ul>`;
  }

  function dietTable(d) {
    return `<p class="mm-macros"><b>${esc(d.kcal)} kcal</b> <span>Protein ${esc(d.proteinG)} g</span> <span>Carbs ${esc(d.carbsG)} g</span> <span>Fat ${esc(d.fatG)} g</span> <span>Water ${esc(d.waterL)} L</span></p>
      <ul class="mm-meals">${(d.meals || []).map((m) => `<li><div><strong>${esc(m.name)}</strong> <span class="muted small">${esc(m.time)} · ~${esc(m.kcal)} kcal · P${esc(m.proteinG)} C${esc(m.carbsG)} F${esc(m.fatG)}</span></div>
        <div class="small"><span class="mm-tag veg">Veg</span> ${esc(m.veg)}</div><div class="small"><span class="mm-tag nonveg">Non-veg</span> ${esc(m.nonVeg)}</div></li>`).join('')}</ul>
      <p class="muted small">${esc(d.preference)} preference. ${esc(d.notes)}</p>`;
  }

  window.MM = { esc, fmtDate, shortDate, money, api, feeBadge, progressBar, weightChart, calendar, dots, waText, measurements, workoutList, dietTable };
})();
