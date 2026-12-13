require('dotenv').config();
const path = require('path');
const crypto = require('crypto');
const express = require('express');

const gym = require('./config/gym.json');
const sessions = require('./lib/sessions');
const leads = require('./lib/leads');
const provider = require('./lib/providers');
const { runTurn } = require('./lib/chat-core');
const whatsapp = require('./lib/whatsapp');
const { membersRouter } = require('./lib/members-routes');

const PORT = Number(process.env.PORT) || 3000;
const MOCK_MODE = provider.mockMode;

const MAX_MESSAGE_CHARS = 500;
const SESSION_ID_RE = /^[A-Za-z0-9_-]{8,64}$/;

const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || 'demo123';
const ADMIN_SECRET = process.env.ADMIN_SECRET || crypto.randomBytes(32).toString('hex');
const ADMIN_COOKIE = 'admin_token';
const ADMIN_TTL_MS = 8 * 60 * 60 * 1000;

const app = express();
app.disable('x-powered-by');
// Behind Render/Railway's proxy set TRUST_PROXY=1 so req.ip is the real client IP.
if (process.env.TRUST_PROXY) app.set('trust proxy', Number(process.env.TRUST_PROXY) || process.env.TRUST_PROXY);
// WhatsApp webhook: registered before express.json so it gets the RAW body bytes for the signature check.
app.post('/webhook/whatsapp', express.raw({ type: () => true, limit: '1mb' }), whatsapp.webhookRoute);
app.get('/webhook/whatsapp', whatsapp.verifyRoute);
app.use(express.json({ limit: '10kb' }));

// ---------- simple sliding-window rate limiter (per IP, in memory) ----------
function rateLimiter({ max, windowMs }) {
  const hits = new Map();
  setInterval(() => {
    const cutoff = Date.now() - windowMs;
    for (const [ip, times] of hits) if (!times.length || times[times.length - 1] < cutoff) hits.delete(ip);
  }, windowMs).unref();
  return (req, res, next) => {
    const now = Date.now();
    const ip = req.ip || 'unknown';
    const times = (hits.get(ip) || []).filter((t) => t > now - windowMs);
    if (times.length >= max) {
      res.set('Retry-After', String(Math.ceil((times[0] + windowMs - now) / 1000)));
      return res.status(429).json({ error: 'Too many messages. Please wait a few minutes and try again.' });
    }
    times.push(now);
    hits.set(ip, times);
    next();
  };
}
const chatLimiter = rateLimiter({ max: 30, windowMs: 10 * 60 * 1000 });
const loginLimiter = rateLimiter({ max: 10, windowMs: 10 * 60 * 1000 });
const simLimiter = rateLimiter({ max: 30, windowMs: 10 * 60 * 1000 });
const memberLimiter = rateLimiter({ max: 60, windowMs: 10 * 60 * 1000 }); // member demo actions (check-in, weight, pay, remind, reset)

// ---------- public API ----------
app.get('/health', (req, res) => res.json({ ok: true, mode: MOCK_MODE ? 'mock' : 'live' }));

app.get('/api/config', (req, res) => {
  const { escalationText, ...pub } = gym; // config holds no secrets; key never leaves the server
  res.json({
    ...pub, mockMode: MOCK_MODE, provider: provider.name, model: provider.model, providerLabel: provider.label,
    whatsapp: { enabled: whatsapp.status().enabled, simulator: true },
  });
});

// WhatsApp simulator: same handler as the real webhook, replies returned in the response.
app.get('/whatsapp-demo', (req, res) => res.sendFile(path.join(__dirname, 'public', 'whatsapp-demo.html')));
app.post('/api/whatsapp-sim', simLimiter, whatsapp.simRoute);
app.post('/api/whatsapp-sim/reset', whatsapp.simResetRoute);

// Member-management demo (fictional members, in memory): /owner, /member/:id, /api/members/...
app.use(membersRouter({ limiter: memberLimiter }));

app.post('/api/chat', chatLimiter, async (req, res) => {
  const { sessionId, message } = req.body || {};
  if (typeof sessionId !== 'string' || !SESSION_ID_RE.test(sessionId)) return res.status(400).json({ error: 'Invalid sessionId.' });
  if (typeof message !== 'string' || !message.trim()) return res.status(400).json({ error: 'Message is empty.' });
  if (message.length > MAX_MESSAGE_CHARS) return res.status(400).json({ error: `Message too long (max ${MAX_MESSAGE_CHARS} characters).` });

  if (sessions.get(sessionId).busy) return res.status(409).json({ error: 'Please wait for the current reply to finish.' });

  res.writeHead(200, {
    'Content-Type': 'text/event-stream; charset=utf-8',
    'Cache-Control': 'no-cache, no-transform',
    Connection: 'keep-alive',
    'X-Accel-Buffering': 'no', // disable proxy buffering (nginx etc.)
  });
  res.flushHeaders();

  const controller = new AbortController();
  res.on('close', () => { if (!res.writableFinished) controller.abort(); });
  const send = (event) => { if (!res.writableEnded && !controller.signal.aborted) res.write(`data: ${JSON.stringify(event)}\n\n`); };

  // runTurn never throws: provider errors arrive as {type:'error'} events.
  await runTurn({ sessionKey: sessionId, message: message.trim(), channel: 'web', onEvent: send, signal: controller.signal });
  send({ type: 'done' });
  res.end();
});

app.post('/api/chat/reset', (req, res) => {
  const { sessionId } = req.body || {};
  if (typeof sessionId === 'string' && SESSION_ID_RE.test(sessionId)) sessions.reset(sessionId);
  res.json({ ok: true });
});

// ---------- admin ----------
const sha256 = (s) => crypto.createHash('sha256').update(String(s)).digest();
const sign = (payload) => crypto.createHmac('sha256', ADMIN_SECRET).update(payload).digest('hex');

function makeToken() {
  const exp = String(Date.now() + ADMIN_TTL_MS);
  return `${exp}.${sign(exp)}`;
}
function validToken(token) {
  const [exp, sig] = String(token || '').split('.');
  if (!exp || !sig || !/^\d+$/.test(exp) || Number(exp) < Date.now()) return false;
  const expected = Buffer.from(sign(exp));
  const given = Buffer.from(sig);
  return given.length === expected.length && crypto.timingSafeEqual(given, expected);
}
function readCookie(req, name) {
  for (const part of String(req.headers.cookie || '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0 && part.slice(0, i).trim() === name) {
      try { return decodeURIComponent(part.slice(i + 1).trim()); } catch { return null; }
    }
  }
  return null;
}
function requireAdmin(req, res, next) {
  if (validToken(readCookie(req, ADMIN_COOKIE))) return next();
  res.status(401).json({ error: 'Not logged in.' });
}

app.get('/admin', (req, res) => res.sendFile(path.join(__dirname, 'public', 'admin.html')));

app.post('/api/admin/login', loginLimiter, (req, res) => {
  const { password } = req.body || {};
  // Compare fixed-length hashes so timingSafeEqual works for any input length.
  if (typeof password !== 'string' || !crypto.timingSafeEqual(sha256(password), sha256(ADMIN_PASSWORD))) {
    return res.status(401).json({ error: 'Wrong password.' });
  }
  res.cookie(ADMIN_COOKIE, makeToken(), { httpOnly: true, sameSite: 'strict', secure: req.secure, maxAge: ADMIN_TTL_MS, path: '/' });
  res.json({ ok: true });
});

app.post('/api/admin/logout', (req, res) => {
  res.clearCookie(ADMIN_COOKIE, { httpOnly: true, sameSite: 'strict', secure: req.secure, path: '/' });
  res.json({ ok: true });
});

app.get('/api/admin/leads', requireAdmin, async (req, res) => {
  res.json(await leads.listLeads());
});

app.get('/api/admin/leads.csv', requireAdmin, async (req, res) => {
  res.set('Content-Type', 'text/csv; charset=utf-8');
  res.set('Content-Disposition', `attachment; filename="leads-${new Date().toISOString().slice(0, 10)}.csv"`);
  res.send('﻿' + leads.toCSV(await leads.listLeads())); // BOM so Excel reads UTF-8 (Hindi/Kannada)
});

// Same icon as index.html's data-URI, so pages without an icon link don't log a /favicon.ico 404.
const FAVICON = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" rx="8" fill="#ff5a1f"/><path d="M9 16h14M7 12v8M25 12v8M11 10v12M21 10v12" stroke="white" stroke-width="2.5" stroke-linecap="round"/></svg>';
app.get('/favicon.ico', (req, res) => res.type('image/svg+xml').set('Cache-Control', 'public, max-age=86400').send(FAVICON));

// ---------- static + errors ----------
app.use(express.static(path.join(__dirname, 'public')));

app.use('/api', (req, res) => res.status(404).json({ error: 'Not found.' }));

// Malformed JSON, oversized bodies, and anything unexpected end up here.
app.use((err, req, res, next) => {
  const status = err.status || err.statusCode || 500;
  if (status >= 500) console.error('[server] error:', err.message);
  if (res.headersSent) return res.end();
  res.status(status).json({ error: status === 400 ? 'Bad request (invalid JSON?).' : status === 413 ? 'Request too large.' : 'Server error.' });
});

app.listen(PORT, () => {
  console.log(`IronPulse demo bot on http://localhost:${PORT}  (admin: /admin, owner demo: /owner)`);
  if (provider.warning) console.warn(`WARNING: ${provider.warning}`);
  console.log(provider.describe());
  console.log(whatsapp.describe());
  console.log(leads.USE_MONGO ? 'Leads storage: MongoDB' : 'Leads storage: file ' + leads.LEADS_FILE + ' (ephemeral on Render free tier)');
  if (!process.env.ADMIN_PASSWORD || ADMIN_PASSWORD === 'demo123') console.warn('WARNING: default admin password "demo123" in use - set ADMIN_PASSWORD before deploying.');
});
