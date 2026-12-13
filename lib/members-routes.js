// HTTP routes for the member-management demo (pages + JSON API). All data is FICTIONAL and in memory,
// so there is no auth; every response that shows people carries demo: true and a notice.
// Reminders are SIMULATED: we only return the text that would be sent and log it on the member.
const path = require('path');
const express = require('express');
const members = require('./members');

const DEMO = { demo: true, notice: 'DEMO - fictional gym and fictional members. No real data. Nothing is sent.' };
const PUBLIC = path.join(__dirname, '..', 'public');

const NOT_FOUND_HTML = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Member not found (demo)</title><link rel="stylesheet" href="/styles.css"><link rel="stylesheet" href="/members.css"></head>
<body><div class="demo-banner" role="note">DEMO - fictional gym and fictional members. No real data.</div>
<main class="container mm-page"><div class="card mm-empty"><h1>Member not found</h1>
<p class="muted">There is no demo member with that id. The demo data has fictional members m1 to m8.</p>
<p><a class="btn btn-primary" href="/member">Choose a demo member</a> <a class="btn btn-ghost" href="/owner">Owner dashboard</a></p></div></main></body></html>`;

/** Resolve :id or answer 404 (JSON). */
function withMember(req, res, next) {
  const m = members.get(req.params.id);
  if (!m) return res.status(404).json({ ...DEMO, error: 'Unknown member id.' });
  req.member = m;
  next();
}

/** @param {{ limiter: Function }} opts  limiter: rate limiter for mutating routes (server.js style) */
function membersRouter({ limiter }) {
  const r = express.Router();

  // ---------- pages ----------
  const owner = (req, res) => res.sendFile(path.join(PUBLIC, 'owner.html'));
  r.get('/owner', owner);
  r.get('/dashboard', owner);
  r.get('/member', (req, res) => res.sendFile(path.join(PUBLIC, 'member.html'))); // no id: member chooser
  r.get('/member/:id', (req, res) => {
    if (!members.get(req.params.id)) return res.status(404).type('html').send(NOT_FOUND_HTML);
    res.sendFile(path.join(PUBLIC, 'member.html'));
  });

  // ---------- API ----------
  r.get('/api/members', (req, res) => {
    const t = members.today();
    res.json({ ...DEMO, today: t, kpis: members.kpis(t), members: members.list().map((m) => members.summary(m, t)) });
  });
  r.get('/api/members/:id', withMember, (req, res) => res.json({ ...DEMO, today: members.today(), member: members.detail(req.member) }));
  r.get('/api/members/:id/messages', withMember, (req, res) => res.json({ ...DEMO, simulated: true, messages: members.sampleMessages(req.member) }));

  r.post('/api/members/:id/checkin', limiter, withMember, (req, res) => res.json({ ...DEMO, ...members.checkIn(req.member) }));

  r.post('/api/members/:id/weight', limiter, withMember, (req, res) => {
    const kg = members.validWeight((req.body || {}).kg);
    if (kg === null) return res.status(400).json({ ...DEMO, error: `Weight must be a number between ${members.WEIGHT_MIN} and ${members.WEIGHT_MAX} kg.` });
    res.json({ ...DEMO, ...members.logWeight(req.member, kg) });
  });

  r.post('/api/members/:id/pay', limiter, withMember, (req, res) => res.json({ ...DEMO, fee: members.markPaid(req.member) }));

  r.post('/api/members/:id/remind', limiter, withMember, (req, res) => {
    const { type } = req.body || {};
    if (!members.REMINDER_TYPES.includes(type)) return res.status(400).json({ ...DEMO, error: `type must be one of: ${members.REMINDER_TYPES.join(', ')}.` });
    res.json({ ...DEMO, simulated: true, sent: false, reminder: members.remind(req.member, type) });
  });

  r.post('/api/members-demo/reset', limiter, (req, res) => {
    members.reset();
    res.json({ ...DEMO, ok: true });
  });

  return r;
}

module.exports = { membersRouter, NOT_FOUND_HTML };
