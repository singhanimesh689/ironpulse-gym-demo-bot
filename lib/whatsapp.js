// WhatsApp channel (Meta WhatsApp Cloud API): webhook verification + signature check, inbound parsing,
// de-duplication, per-sender serialisation and rate limiting, greeting buttons, and outbound sends.
// The /api/whatsapp-sim simulator runs the exact same handleInboundMessage() with a sender that
// collects the outbound messages instead of calling the Graph API.
const crypto = require('crypto');
const gym = require('../config/gym.json');
const sessions = require('./sessions');
const { runTurn } = require('./chat-core');
const { formatWhatsApp, splitMessage } = require('./whatsapp-format');
const members = require('./members');
const memberBot = require('./member-bot');
const { normalize, pickLang, pick } = require('./lang');

const env = (k) => String(process.env[k] || '').trim();
const SEND_VARS = ['WHATSAPP_TOKEN', 'WHATSAPP_PHONE_NUMBER_ID'];
const ALL_VARS = [...SEND_VARS, 'WHATSAPP_VERIFY_TOKEN'];
const missing = (names) => names.filter((n) => !env(n));
const apiVersion = () => env('WHATSAPP_API_VERSION') || 'v26.0';

const MAX_CHARS = 500; // same cap as the web chat; longer messages are truncated
const RATE_MAX = 20;
const RATE_WINDOW_MS = 10 * 60 * 1000;
const SEEN_TTL_MS = 60 * 60 * 1000;
const SEEN_MAX = 5000;
const SEND_TIMEOUT_MS = 15000;

const UNSUPPORTED = {
  en: 'I can only read text messages for now - please type your question.',
  hinglish: 'Abhi main sirf text messages padh sakta hoon - apna sawaal type karke bhejiye.',
  hi: 'अभी मैं सिर्फ़ टेक्स्ट मैसेज पढ़ सकता हूँ - कृपया अपना सवाल लिखकर भेजें।',
};
const UNSUPPORTED_TEXT = UNSUPPORTED.en;
const RATE_TEXT = "You're sending messages very fast - please wait a few minutes and try again.";
const FALLBACK = {
  en: 'Sorry, something went wrong on my side. Please try again.',
  hinglish: 'Sorry, meri taraf se kuch gadbad ho gayi. Please dobara try karo.',
  hi: 'माफ़ कीजिए, मेरी तरफ़ से कुछ गड़बड़ हो गई। कृपया फिर से कोशिश करें।',
};
const FALLBACK_TEXT = FALLBACK.en;

// Ids never change (WhatsApp sends them back); titles (max 20 chars) and prompts follow the user's language.
const BUTTONS = [
  { id: 'btn_trial', title: 'Book free trial' },
  { id: 'btn_plans', title: 'Plans & prices' },
  { id: 'btn_owner', title: 'Talk to owner' },
];
const BUTTON_TITLES = {
  hinglish: ['Free trial chahiye', 'Plans aur fees', 'Owner se baat'],
  hi: ['फ्री ट्रायल बुक', 'प्लान और फीस', 'मालिक से बात'],
};
const BUTTON_PROMPTS = {
  btn_trial: 'I want to book a free trial',
  btn_plans: 'What are your plans and prices?',
  btn_owner: 'I want to talk to the owner',
};
const BUTTON_PROMPTS_L = {
  en: BUTTON_PROMPTS,
  hinglish: { btn_trial: 'Mujhe free trial book karna hai', btn_plans: 'Plans aur fees kya hain?', btn_owner: 'Mujhe owner se baat karni hai' },
  hi: { btn_trial: 'मुझे फ्री ट्रायल बुक करना है', btn_plans: 'आपके प्लान और फीस क्या हैं?', btn_owner: 'मुझे मालिक से बात करनी है' },
};
const buttonsFor = (lang) => (BUTTON_TITLES[lang] ? BUTTONS.map((b, i) => ({ id: b.id, title: BUTTON_TITLES[lang][i] })) : BUTTONS);
const greetingFor = (lang) => pick({ en: gym.greeting, hi: gym.greetingHi || gym.greeting, hinglish: gym.greetingHinglish || gym.greeting }, lang);
// Tested on lang.normalize()d text (lowercase, edge punctuation trimmed).
const GREETING_RE = /^(hi+|hello+|helo|hey+|hola|hii+|namaste|namaskara?|namaskaram|pranaa?m|ram ram|start|menu|good (morning|afternoon|evening)|नमस्ते|नमस्कार|प्रणाम|राम राम|हाय|हेलो|हैलो|ನಮಸ್ಕಾರ)( (ji|jee|bhai|bhaiya|sir|yaar|dost|जी|भाई|भैया))?$/i;

/** "919876543210" -> "91*****3210"; never log full numbers. */
const mask = (s) => { s = String(s || ''); return s.length > 6 ? `${s.slice(0, 2)}*****${s.slice(-4)}` : '***'; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function status() {
  const miss = missing(ALL_VARS);
  return { enabled: !miss.length, missing: miss };
}
function describe() {
  const s = status();
  return s.enabled
    ? `WhatsApp: enabled (Graph API ${apiVersion()}${env('WHATSAPP_APP_SECRET') ? '' : ', WARNING: WHATSAPP_APP_SECRET not set - signatures not checked'})`
    : `WhatsApp: not configured (missing: ${s.missing.join(', ')}) - simulator still at /whatsapp-demo`;
}

// ---------- signature ----------
let warnedNoSecret = false;
/** X-Hub-Signature-256 = "sha256=" + hex HMAC-SHA256(raw body, app secret). Skipped (with one warning) if no secret. */
function verifySignature(raw, header) {
  const secret = env('WHATSAPP_APP_SECRET');
  if (!secret) {
    if (!warnedNoSecret) { warnedNoSecret = true; console.warn('[whatsapp] WHATSAPP_APP_SECRET not set - webhook signatures are NOT verified.'); }
    return true;
  }
  const m = /^sha256=([0-9a-f]{64})$/i.exec(String(header || '').trim());
  if (!m) return false;
  const expected = crypto.createHmac('sha256', secret).update(raw).digest();
  return crypto.timingSafeEqual(expected, Buffer.from(m[1], 'hex'));
}

// ---------- inbound parsing ----------
/** Flatten a webhook payload into messages: { id, from, bsuid, type, text, buttonId, buttonTitle }. Statuses are ignored. */
function parseWebhook(body) {
  const out = [];
  if (!body || body.object !== 'whatsapp_business_account' || !Array.isArray(body.entry)) return out;
  for (const entry of body.entry) {
    for (const change of (entry && Array.isArray(entry.changes) ? entry.changes : [])) {
      if (!change || change.field !== 'messages' || !change.value) continue;
      for (const m of (Array.isArray(change.value.messages) ? change.value.messages : [])) {
        if (!m || typeof m.id !== 'string') continue;
        const reply = m.interactive && m.interactive.type === 'button_reply' ? m.interactive.button_reply || {} : {};
        out.push({
          id: m.id,
          from: typeof m.from === 'string' ? m.from : '',
          bsuid: typeof m.from_user_id === 'string' ? m.from_user_id : '',
          type: String(m.type || ''),
          text: m.text && typeof m.text.body === 'string' ? m.text.body : '',
          buttonId: typeof reply.id === 'string' ? reply.id : '',
          buttonTitle: typeof reply.title === 'string' ? reply.title : '',
        });
      }
    }
  }
  return out;
}

// ---------- duplicates, rate limit, serialisation ----------
const seenIds = new Map(); // message id -> first seen (insertion order = age order)
function isDuplicate(id) {
  const now = Date.now();
  for (const [k, t] of seenIds) {
    if (now - t < SEEN_TTL_MS && seenIds.size < SEEN_MAX) break;
    seenIds.delete(k);
  }
  if (seenIds.has(id)) return true;
  seenIds.set(id, now);
  return false;
}

const hits = new Map(); // session key -> { times: [], warned }
/** null = allowed, 'warn' = first blocked message (tell the user once), 'drop' = blocked silently. */
function rateCheck(key) {
  const now = Date.now();
  const e = hits.get(key) || { times: [], warned: false };
  e.times = e.times.filter((t) => t > now - RATE_WINDOW_MS);
  if (!e.times.length) e.warned = false;
  hits.set(key, e);
  if (e.times.length >= RATE_MAX) {
    if (e.warned) return 'drop';
    e.warned = true;
    return 'warn';
  }
  e.times.push(now);
  return null;
}
setInterval(() => {
  const cutoff = Date.now() - RATE_WINDOW_MS;
  for (const [k, e] of hits) if (!e.times.length || e.times[e.times.length - 1] < cutoff) hits.delete(k);
}, RATE_WINDOW_MS).unref();

const chains = new Map(); // session key -> tail of that sender's promise chain
/** Run fn after the sender's previous messages finished, so session history never races. Never rejects. */
function serialise(key, fn) {
  const run = (chains.get(key) || Promise.resolve())
    .then(fn)
    .catch((err) => console.error(`[whatsapp] processing failed for ${mask(key)}: ${err.message}`));
  chains.set(key, run);
  run.then(() => { if (chains.get(key) === run) chains.delete(key); });
  return run;
}

// ---------- handling ----------
/**
 * Handle one inbound message (from the webhook or the simulator).
 * opts.sender: { text(body), buttons(body, buttons), markRead(id) }; opts.sim: use the simulator's session namespace.
 * opts.member: (simulator only) a demo member - answered by the deterministic member bot, never the AI.
 * Resolves when this message has been fully processed.
 */
async function handleInboundMessage(msg, { sender, sim = false, member = null }) {
  const user = String(msg.from || msg.bsuid || '').slice(0, 64);
  if (!user || !msg.id) return;
  if (isDuplicate(msg.id)) { console.log(`[whatsapp] duplicate ${msg.id.slice(0, 24)} from ${mask(user)} ignored`); return; }
  const key = (sim ? 'wa:sim:' : 'wa:') + (member ? `member:${member.id}:` : '') + user;
  console.log(`[whatsapp] in  ${sim ? 'sim ' : ''}${mask(user)} type=${msg.type}`);

  const limited = rateCheck(key);
  if (limited === 'drop') return;
  if (limited === 'warn') return serialise(key, () => sender.text(RATE_TEXT));

  if (env('WHATSAPP_MARK_READ') !== '0') Promise.resolve().then(() => sender.markRead(msg.id)).catch(() => {});
  return serialise(key, () => (member ? processMemberMessage(msg, member, sender) : processMessage(msg, user, key, sender)));
}

/** Member mode (demo): plain-code answers from the shared in-memory member store. No AI call, no session history. */
async function processMemberMessage(msg, member, sender) {
  let text = '';
  const tapped = msg.type === 'interactive';
  if (msg.type === 'text') text = msg.text;
  else if (tapped) text = memberBot.BUTTON_PROMPTS[msg.buttonId] || msg.buttonTitle;
  text = String(text || '').trim().slice(0, MAX_CHARS);
  if (!text) return sender.text(pick(UNSUPPORTED, memberBot.langOf(member)));
  const r = memberBot.reply(member, text, undefined, { button: tapped }); // a button prompt keeps the member's language
  if (r.buttons) return sender.buttons(r.text, r.buttons);
  for (const chunk of splitMessage(r.text)) await sender.text(chunk);
}

async function processMessage(msg, user, key, sender) {
  const session = sessions.get(key);
  let text = '';
  if (msg.type === 'text') text = msg.text;
  else if (msg.type === 'interactive') text = pick(BUTTON_PROMPTS_L, session.lang)[msg.buttonId] || msg.buttonTitle;
  text = String(text || '').trim().slice(0, MAX_CHARS);
  if (!text) return sender.text(pick(UNSUPPORTED, session.lang));
  const lang = pickLang(text, session.lang); // runTurn stores it on the session

  // First contact with a greeting: send the gym greeting with reply buttons instead of calling the model.
  if (!session.userTurns && !session.greeted && (GREETING_RE.test(normalize(text)) || text.length < 4)) {
    session.greeted = true;
    session.lang = lang;
    return sendButtons(sender, greetingFor(lang), lang);
  }

  const r = await runTurn({ sessionKey: key, message: text, channel: 'whatsapp', contact: user });
  let reply = r.text.trim();
  if (r.error) reply = reply ? `${reply}\n\n${r.error}` : r.error;
  reply = formatWhatsApp(reply || pick(FALLBACK, lang));
  if (r.fallback) return sendButtons(sender, reply, r.lang); // not understood: offer the quick replies
  for (const chunk of splitMessage(reply)) await sender.text(chunk);
}

async function sendButtons(sender, text, lang) {
  try {
    await sender.buttons(text, buttonsFor(lang));
  } catch (err) {
    console.warn(`[whatsapp] interactive message failed (${err.message}), sending plain text`);
    await sender.text(text);
  }
}

// ---------- outbound (Graph API) ----------
/** POST {base}/{version}/{phone-number-id}/messages. Retries network errors and 429/5xx up to `retries` times. */
async function graphPost(payload, user, { retries = 2 } = {}) {
  const url = `${(env('GRAPH_API_BASE') || 'https://graph.facebook.com').replace(/\/$/, '')}/${apiVersion()}/${encodeURIComponent(env('WHATSAPP_PHONE_NUMBER_ID'))}/messages`;
  const what = payload.status === 'read' ? 'read' : payload.type;
  for (let attempt = 0; ; attempt++) {
    let res;
    try {
      res = await fetch(url, {
        method: 'POST',
        headers: { Authorization: `Bearer ${env('WHATSAPP_TOKEN')}`, 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(SEND_TIMEOUT_MS),
      });
    } catch (err) {
      if (attempt < retries) { console.warn(`[whatsapp] send ${what} network error (${err.name}), retrying`); await sleep(400 * (attempt + 1)); continue; }
      throw new Error(`network error (${err.name})`);
    }
    if (res.ok) {
      console.log(`[whatsapp] out ${mask(user)} ${what}`);
      return res.json().catch(() => ({}));
    }
    const e = (await res.json().catch(() => ({}))).error || {};
    if ((res.status === 429 || res.status >= 500) && attempt < retries) {
      console.warn(`[whatsapp] send ${what} got ${res.status}, retrying`);
      await sleep(400 * (attempt + 1));
      continue;
    }
    console.error(`[whatsapp] send ${what} to ${mask(user)} failed: status=${res.status} code=${e.code || '-'} ${String(e.message || '').slice(0, 200)}`);
    throw new Error(`Graph API ${res.status}`);
  }
}

/** Sender that talks to the Graph API. Users without a phone ("from") are addressed by BSUID via `recipient`. */
function graphSender(msg) {
  const user = msg.from || msg.bsuid;
  const base = { messaging_product: 'whatsapp', recipient_type: 'individual', ...(msg.from ? { to: msg.from } : { recipient: msg.bsuid }) };
  return {
    text: (body) => graphPost({ ...base, type: 'text', text: { body: String(body).slice(0, 4096), preview_url: false } }, user),
    buttons: (body, buttons) => graphPost({
      ...base,
      type: 'interactive',
      interactive: {
        type: 'button',
        body: { text: String(body).slice(0, 1024) },
        action: { buttons: buttons.slice(0, 3).map((b) => ({ type: 'reply', reply: { id: b.id.slice(0, 256), title: b.title.slice(0, 20) } })) },
      },
    }, user),
    markRead: (id) => graphPost({ messaging_product: 'whatsapp', status: 'read', message_id: id }, user, { retries: 0 }),
  };
}

/** Sender for the simulator: records the outbound messages instead of sending them. */
function simSender() {
  const messages = [];
  return {
    messages,
    text: async (body) => { messages.push({ type: 'text', body: String(body) }); },
    buttons: async (body, buttons) => { messages.push({ type: 'buttons', body: String(body), buttons: buttons.map(({ id, title }) => ({ id, title })) }); },
    markRead: async () => {},
  };
}

// ---------- express handlers (wired in server.js) ----------
function verifyRoute(req, res) {
  const token = env('WHATSAPP_VERIFY_TOKEN');
  if (!token) return res.status(503).json({ error: 'WhatsApp is not configured (set WHATSAPP_VERIFY_TOKEN to enable webhook verification).' });
  const q = req.query || {};
  const given = Buffer.from(String(q['hub.verify_token'] || ''));
  const ok = q['hub.mode'] === 'subscribe' && given.length === Buffer.byteLength(token) && crypto.timingSafeEqual(given, Buffer.from(token));
  if (!ok) return res.sendStatus(403);
  res.type('text/plain').send(String(q['hub.challenge'] || ''));
}

/** Needs the RAW body (route uses express.raw) for the signature check. */
function webhookRoute(req, res) {
  const miss = missing(SEND_VARS);
  if (miss.length) return res.status(503).json({ error: `WhatsApp is not configured: set ${miss.join(' and ')}.` });
  const raw = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
  if (!verifySignature(raw, req.get('x-hub-signature-256'))) {
    console.warn('[whatsapp] webhook with missing/invalid signature rejected');
    return res.sendStatus(401);
  }
  let body;
  try { body = JSON.parse(raw.toString('utf8')); } catch { return res.status(400).json({ error: 'Invalid JSON.' }); }
  res.sendStatus(200); // ack fast; Meta retries slow webhooks
  try {
    for (const msg of parseWebhook(body)) {
      handleInboundMessage(msg, { sender: graphSender(msg) }).catch((err) => console.error('[whatsapp] handler error:', err.message));
    }
  } catch (err) {
    console.error('[whatsapp] webhook processing error:', err.message);
  }
}

const simDigits = (from) => String(from || '').replace(/\D/g, '');

async function simRoute(req, res) {
  const { from, text, buttonId, member: memberId } = req.body || {};
  const digits = simDigits(from);
  if (digits.length < 8 || digits.length > 15) return res.status(400).json({ error: 'Enter a phone number (8-15 digits).' });
  // Optional "chat as" a demo member; empty = the normal receptionist bot (unchanged behaviour).
  const member = memberId ? members.get(memberId) : null;
  if (memberId && !member) return res.status(400).json({ error: 'Unknown demo member.' });
  let msg;
  if (buttonId !== undefined && buttonId !== null && buttonId !== '') {
    const button = (member ? memberBot.BUTTONS : BUTTONS).find((b) => b.id === buttonId);
    if (!button) return res.status(400).json({ error: 'Unknown button.' });
    msg = { type: 'interactive', buttonId: button.id, buttonTitle: button.title };
  } else {
    if (typeof text !== 'string' || !text.trim()) return res.status(400).json({ error: 'Message is empty.' });
    msg = { type: 'text', text };
  }
  const sender = simSender();
  await handleInboundMessage({ ...msg, id: `sim.${crypto.randomUUID()}`, from: digits }, { sender, sim: true, member });
  res.json({ messages: sender.messages });
}

function simResetRoute(req, res) {
  const digits = simDigits((req.body || {}).from);
  if (digits) sessions.reset(`wa:sim:${digits}`);
  res.json({ ok: true });
}

module.exports = {
  status, describe, verifySignature, parseWebhook, handleInboundMessage, graphSender, simSender,
  verifyRoute, webhookRoute, simRoute, simResetRoute, BUTTONS, BUTTON_PROMPTS, BUTTON_PROMPTS_L, buttonsFor, greetingFor, GREETING_RE, mask,
};
