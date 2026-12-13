// WhatsApp channel tests against a running server + tests/fake-graph.js. No extra deps (global fetch).
// Easiest: `npm run test:fakes` (tests/run-fakes.js starts everything). Manually:
//   node tests/fake-graph.js
//   LEADS_FILE=/tmp/wa-leads.json AI_PROVIDER=mock WHATSAPP_TOKEN=t WHATSAPP_PHONE_NUMBER_ID=123 \
//     WHATSAPP_VERIFY_TOKEN=v WHATSAPP_APP_SECRET=s GRAPH_API_BASE=http://localhost:4012 npm start
//   WHATSAPP_TOKEN=t WHATSAPP_PHONE_NUMBER_ID=123 WHATSAPP_VERIFY_TOKEN=v WHATSAPP_APP_SECRET=s npm run test:whatsapp
// WA_MODE=unconfigured checks an app started WITHOUT any WHATSAPP_* variable (503 + simulator still works).
const crypto = require('crypto');
const { formatWhatsApp, splitMessage } = require('../lib/whatsapp-format');

const BASE = (process.env.BASE_URL || 'http://localhost:3000').replace(/\/$/, '');
const GRAPH = (process.env.GRAPH_URL || 'http://localhost:4012').replace(/\/$/, '');
const MODE = process.env.WA_MODE || 'configured';
const SECRET = process.env.WHATSAPP_APP_SECRET || '';
const VERIFY = process.env.WHATSAPP_VERIFY_TOKEN || '';
const PHONE_ID = process.env.WHATSAPP_PHONE_NUMBER_ID || '';
const VERSION = process.env.WHATSAPP_API_VERSION || 'v26.0';
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || 'demo123';

let failures = 0;
function check(name, ok, detail = '') {
  if (ok) console.log(`PASS  ${name}`);
  else { failures++; console.log(`FAIL  ${name}${detail ? `  -> ${String(detail).slice(0, 400)}` : ''}`); }
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const uniq = () => `${Date.now()}${Math.random().toString(36).slice(2, 6)}`;

// ---------- payload helpers ----------
let msgCounter = 0;
function inbound(from, content, { bsuid } = {}) {
  const id = `wamid.TEST${uniq()}${++msgCounter}`;
  const message = { ...(from ? { from } : {}), ...(bsuid ? { from_user_id: bsuid } : {}), id, timestamp: String(Math.floor(Date.now() / 1000)), ...content };
  return {
    object: 'whatsapp_business_account',
    entry: [{ id: 'WABA_ID', changes: [{ field: 'messages', value: {
      messaging_product: 'whatsapp',
      metadata: { display_phone_number: '15550001111', phone_number_id: PHONE_ID },
      contacts: [{ profile: { name: 'Test User' }, ...(from ? { wa_id: from } : {}), ...(bsuid ? { user_id: bsuid } : {}) }],
      messages: [message],
    } }] }],
  };
}
const textMsg = (from, body, opts) => inbound(from, { type: 'text', text: { body } }, opts);
const buttonMsg = (from, id, title) => inbound(from, { type: 'interactive', interactive: { type: 'button_reply', button_reply: { id, title } } });

async function postWebhook(body, sig = 'good') {
  const raw = typeof body === 'string' ? body : JSON.stringify(body);
  const headers = { 'Content-Type': 'application/json' };
  if (sig === 'good') headers['X-Hub-Signature-256'] = `sha256=${crypto.createHmac('sha256', SECRET).update(raw).digest('hex')}`;
  if (sig === 'bad') headers['X-Hub-Signature-256'] = `sha256=${crypto.createHmac('sha256', 'wrong-secret').update(raw).digest('hex')}`;
  return fetch(`${BASE}/webhook/whatsapp`, { method: 'POST', headers, body: raw });
}

const getSent = () => fetch(`${GRAPH}/sent`).then((r) => r.json());
/** Outbound messages (not read receipts) addressed to `user` (phone via "to" or BSUID via "recipient"). */
const sentTo = async (user) => (await getSent()).filter((r) => r.body.type && (r.body.to === user || r.body.recipient === user));
async function waitSent(user, count, ms = 10000) {
  const end = Date.now() + ms;
  let list = [];
  while (Date.now() < end) {
    list = await sentTo(user);
    if (list.length >= count) return list;
    await sleep(100);
  }
  return list;
}
/** Send a text over the webhook and wait for the next reply to that number. */
async function say(from, text) {
  const before = (await sentTo(from)).length;
  const res = await postWebhook(textMsg(from, text));
  const list = await waitSent(from, before + 1);
  await sleep(150); // let split chunks arrive
  const all = await sentTo(from);
  return { status: res.status, replies: all.slice(before), text: all.slice(before).map((r) => (r.body.text && r.body.text.body) || '').join('\n'), ok: list.length > before };
}
async function sim(from, payload) {
  const res = await fetch(`${BASE}/api/whatsapp-sim`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ from, ...payload }) });
  const data = await res.json().catch(() => ({}));
  return { status: res.status, messages: data.messages || [], text: (data.messages || []).map((m) => m.body).join('\n') };
}
async function adminLeads() {
  const login = await fetch(`${BASE}/api/admin/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ password: ADMIN_PASSWORD }) });
  const cookie = (login.headers.get('set-cookie') || '').split(';')[0];
  const res = await fetch(`${BASE}/api/admin/leads`, { headers: { Cookie: cookie } });
  const csv = await fetch(`${BASE}/api/admin/leads.csv`, { headers: { Cookie: cookie } }).then((r) => r.text());
  return { leads: res.ok ? await res.json() : [], csv };
}

// ---------- (h) formatting / splitting unit checks ----------
function unitChecks() {
  console.log('-- (h) whatsapp-format unit checks --');
  check('bold **x** -> *x*', formatWhatsApp('Price: **₹1,800** now') === 'Price: *₹1,800* now', formatWhatsApp('Price: **₹1,800** now'));
  check('bold __x__ -> *x*', formatWhatsApp('__Big__ deal') === '*Big* deal');
  check('italic *x* -> _x_ (bold untouched)', formatWhatsApp('**Bold** and *soft*') === '*Bold* and _soft_', formatWhatsApp('**Bold** and *soft*'));
  check('strike ~~x~~ -> ~x~', formatWhatsApp('~~old~~ new') === '~old~ new');
  check('heading -> bold line', formatWhatsApp('## Our **plans**\nMonthly') === '*Our plans*\nMonthly', formatWhatsApp('## Our **plans**\nMonthly'));
  check('"* item" bullets -> "- item"', formatWhatsApp('* one\n* two\n- three') === '- one\n- two\n- three');
  check('link -> text (url)', formatWhatsApp('See [our site](https://example.com/x)') === 'See our site (https://example.com/x)');
  check('table pipes stripped', formatWhatsApp('| Plan | Price |\n|---|---|\n| Monthly | ₹1,800 |') === 'Plan - Price\nMonthly - ₹1,800');
  check('3+ newlines collapsed', formatWhatsApp('a\n\n\n\nb') === 'a\n\nb');
  check('maths asterisks left alone', formatWhatsApp('2*3*4 = 24') === '2*3*4 = 24', formatWhatsApp('2*3*4 = 24'));

  const para = 'This is a sentence about the gym and its plans. '.repeat(20).trim();
  const long = Array.from({ length: 12 }, (_, i) => `Paragraph ${i + 1}. ${para}`).join('\n\n');
  const chunks = splitMessage(long);
  const norm = (s) => s.replace(/\s+/g, ' ').trim();
  check('long text split into several chunks', long.length > 3500 && chunks.length >= 3, `${long.length} chars -> ${chunks.length}`);
  check('every chunk <= 3500 chars', chunks.every((c) => c.length <= 3500), chunks.map((c) => c.length).join(','));
  check('chunks rejoin to the original content', norm(chunks.join(' ')) === norm(long));
  check('split lands on paragraph boundaries', chunks.slice(0, -1).every((c) => c.endsWith('.')), chunks.map((c) => c.slice(-10)).join(' | '));
  const words = splitMessage('word '.repeat(2000), 3500);
  check('no word cut in half', words.every((c) => /^(word ?)+$/.test(c)) && words.every((c) => c.length <= 3500));
  const hard = splitMessage('x'.repeat(8000), 3500);
  check('hard cut for a giant word', hard.length === 3 && hard.every((c) => c.length <= 3500) && hard.join('') === 'x'.repeat(8000));
  check('short text = one chunk', splitMessage('hello').length === 1 && splitMessage('hello')[0] === 'hello');
}

async function unconfigured() {
  console.log('\n-- (i) unconfigured app --');
  const cfg = await fetch(`${BASE}/api/config`).then((r) => r.json());
  check('/api/config whatsapp.enabled=false, simulator=true', cfg.whatsapp && cfg.whatsapp.enabled === false && cfg.whatsapp.simulator === true, JSON.stringify(cfg.whatsapp));
  let res = await fetch(`${BASE}/webhook/whatsapp`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(textMsg('919800000099', 'hi')) });
  const body = await res.json().catch(() => ({}));
  check('POST /webhook/whatsapp -> 503 with clear JSON', res.status === 503 && /WHATSAPP_TOKEN/.test(body.error) && /WHATSAPP_PHONE_NUMBER_ID/.test(body.error), `${res.status} ${JSON.stringify(body)}`);
  res = await fetch(`${BASE}/webhook/whatsapp?hub.mode=subscribe&hub.verify_token=x&hub.challenge=1`);
  const vbody = await res.json().catch(() => ({}));
  check('GET /webhook/whatsapp -> 503 naming WHATSAPP_VERIFY_TOKEN', res.status === 503 && /WHATSAPP_VERIFY_TOKEN/.test(vbody.error), `${res.status}`);
  const r = await sim('+91 98765 22222', { text: 'hi' });
  check('simulator works without WHATSAPP_* (greeting buttons)', r.status === 200 && r.messages.length === 1 && r.messages[0].type === 'buttons', JSON.stringify(r));
  const r2 = await sim('+91 98765 22222', { text: 'What are your timings?' });
  check('simulator answers a question', r2.status === 200 && /5:30 AM/.test(r2.text), r2.text);
  res = await fetch(`${BASE}/whatsapp-demo`);
  const html = await res.text();
  check('GET /whatsapp-demo -> 200 HTML with title', res.status === 200 && /text\/html/.test(res.headers.get('content-type')) && html.includes('WhatsApp preview (demo)'));
  res = await fetch(`${BASE}/api/whatsapp-sim`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ from: '12', text: 'hi' }) });
  check('simulator rejects a bad number (400)', res.status === 400, String(res.status));
}

async function configured() {
  const cfg = await fetch(`${BASE}/api/config`).then((r) => r.json());
  const mock = cfg.mockMode;
  console.log(`\n-- configured app (${mock ? 'mock' : cfg.provider}) --`);
  check('/api/config whatsapp.enabled=true, no secrets', cfg.whatsapp && cfg.whatsapp.enabled === true && !JSON.stringify(cfg).includes(SECRET), JSON.stringify(cfg.whatsapp));

  // (a) verification handshake
  let res = await fetch(`${BASE}/webhook/whatsapp?hub.mode=subscribe&hub.verify_token=${encodeURIComponent(VERIFY)}&hub.challenge=CHALLENGE_123`);
  check('(a) handshake with right token -> 200 + challenge', res.status === 200 && (await res.text()) === 'CHALLENGE_123', String(res.status));
  res = await fetch(`${BASE}/webhook/whatsapp?hub.mode=subscribe&hub.verify_token=wrong&hub.challenge=CHALLENGE_123`);
  check('(a) handshake with wrong token -> 403', res.status === 403, String(res.status));

  // (b) signed text message -> reply to the right number via the Graph path
  const nB = '919800000001';
  const b = await say(nB, 'What are your timings?');
  check('(b) signed POST -> 200', b.status === 200, String(b.status));
  const first = b.replies[0];
  check('(b) fake Graph received a reply to the sender', b.ok && first.body.to === nB && first.body.type === 'text' && first.body.messaging_product === 'whatsapp' && first.body.recipient_type === 'individual', JSON.stringify(first && first.body));
  check('(b) path is /{version}/{phone-number-id}/messages', first && first.path === `/${VERSION}/${PHONE_ID}/messages`, first && first.path);
  check('(b) Authorization: Bearer header sent', first && first.auth === 'Bearer <redacted>', first && first.auth);
  check('(b) text body has preview_url=false', first && first.body.text && first.body.text.preview_url === false);
  if (mock) check('(b) reply answers the question', /5:30 AM/.test(b.text), b.text);
  else check('(b) reply has text', b.text.length > 0, b.text);
  const reads = (await getSent()).filter((r) => r.body.status === 'read');
  check('(b) message marked as read', reads.some((r) => /^wamid\.TEST/.test(r.body.message_id)), JSON.stringify(reads.slice(-1)));

  // (c) bad / missing signature
  const nC = '919800000002';
  res = await postWebhook(textMsg(nC, 'What are your timings?'), 'bad');
  check('(c) bad signature -> 401', res.status === 401, String(res.status));
  res = await postWebhook(textMsg(nC, 'What are your timings?'), 'none');
  check('(c) missing signature -> 401', res.status === 401, String(res.status));
  await sleep(1200);
  check('(c) nothing sent for rejected webhooks', (await sentTo(nC)).length === 0);

  // (d) status webhook
  const nD = '919800000003';
  const statusPayload = { object: 'whatsapp_business_account', entry: [{ id: 'WABA_ID', changes: [{ field: 'messages', value: {
    messaging_product: 'whatsapp', metadata: { display_phone_number: '15550001111', phone_number_id: PHONE_ID },
    statuses: [{ id: 'wamid.OUT1', status: 'delivered', timestamp: '1', recipient_id: nD }],
  } }] }] };
  res = await postWebhook(statusPayload);
  await sleep(800);
  check('(d) status webhook -> 200 and nothing sent', res.status === 200 && (await sentTo(nD)).length === 0, String(res.status));

  // (e) duplicate message id (Meta retries)
  const nE = '919800000004';
  const dup = textMsg(nE, 'What are your timings?');
  const [r1, r2] = await Promise.all([postWebhook(dup), postWebhook(dup)]);
  await waitSent(nE, 1);
  await sleep(1500);
  const eList = await sentTo(nE);
  check('(e) duplicate id -> both 200, only one reply', r1.status === 200 && r2.status === 200 && eList.length === 1, `${r1.status} ${r2.status} replies=${eList.length}`);

  // (f) full booking flow over webhook payloads
  const nF = '919800000005';
  let r;
  if (mock) {
    r = await say(nF, 'I want to book a free trial');
    check('(f) trial flow asks for name', /name/i.test(r.text), r.text);
    r = await say(nF, 'Wa Tester');
    check('(f) asks for phone', /mobile|number/i.test(r.text), r.text);
    r = await say(nF, '+91 98765 43210');
    check('(f) asks for slot', /slot|when/i.test(r.text), r.text);
    r = await say(nF, 'Tomorrow 7 AM');
    check('(f) asks for goal', /goal/i.test(r.text), r.text);
    r = await say(nF, 'Weight loss');
    check('(f) booking confirmed in chat', /saved/i.test(r.text), r.text);
  } else {
    r = await say(nF, 'Please book a free trial for me');
    check('(f) model reply before confirmation', /booked/i.test(r.text), r.text);
    r = await say(nF, 'yes, confirm');
    check('(f) reply after confirmation', r.ok && r.text.length > 0, r.text);
  }
  await sleep(300);
  let { leads, csv } = await adminLeads();
  const leadF = leads.find((l) => l.sessionId === `wa:${nF}`);
  check('(f) lead saved with source whatsapp + contact number', leadF && leadF.source === 'whatsapp' && leadF.contact === nF && leadF.phone === '9876543210' && leadF.type === 'trial', JSON.stringify(leadF || leads.slice(0, 2)));
  check('(f) CSV has source and contact columns', /,source,contact,/.test(csv.split('\r\n')[0]) && csv.includes(`"whatsapp","${nF}"`), csv.split('\r\n')[0]);
  if (!mock) {
    const last = await fetch(`${process.env.FAKE_URL}/last-request`).then((x) => x.json()).catch(() => null);
    check('(f) system prompt carries the WhatsApp channel note', last && last.whatsappNote === true, JSON.stringify(last && last.whatsappNote));
  }

  // (g) greeting -> buttons; button tap -> handled
  const nG = '919800000006';
  r = await say(nG, 'hi');
  const btn = r.replies[0] && r.replies[0].body;
  const buttons = btn && btn.interactive && btn.interactive.action && btn.interactive.action.buttons;
  check('(g) "hi" on first contact -> interactive button message', btn && btn.type === 'interactive' && btn.interactive.type === 'button' && btn.interactive.body.text.length > 0, JSON.stringify(btn));
  check('(g) 3 reply buttons, titles <= 20 chars and unique', Array.isArray(buttons) && buttons.length === 3 && buttons.every((x) => x.type === 'reply' && x.reply.title.length <= 20 && x.reply.id) && new Set(buttons.map((x) => x.reply.title)).size === 3, JSON.stringify(buttons));
  const before = (await sentTo(nG)).length;
  res = await postWebhook(buttonMsg(nG, 'btn_plans', 'Plans & prices'));
  const gList = await waitSent(nG, before + 1);
  await sleep(150);
  const gText = (await sentTo(nG)).slice(before).map((x) => (x.body.text && x.body.text.body) || '').join('\n');
  check('(g) button_reply handled with a text reply', res.status === 200 && gList.length > before && gText.length > 0, gText);
  if (mock) check('(g) plans reply formatted for WhatsApp (*bold*, no **)', gText.includes('1,800') && /\*Monthly\*/.test(gText) && !gText.includes('**'), gText);

  // unsupported message type
  const nU = '919800000007';
  const ub = (await sentTo(nU)).length;
  await postWebhook(inbound(nU, { type: 'image', image: { id: 'img1', mime_type: 'image/jpeg' } }));
  const uList = await waitSent(nU, ub + 1);
  check('image message -> polite text-only reply', uList.length === ub + 1 && /only read text/i.test(uList[uList.length - 1].body.text.body), JSON.stringify(uList.slice(-1)));

  // retry on Graph 500
  const nR = '919800000008';
  await fetch(`${GRAPH}/fail-next?count=2`, { method: 'POST' });
  r = await say(nR, 'What are your timings?');
  check('reply still delivered after Graph 500s (retry)', r.ok && r.text.length > 0, r.text);

  // (k) BSUID-only sender
  const bsuid = 'IN.TESTBSUID.0001';
  const kb = await sentTo(bsuid);
  res = await postWebhook(textMsg(null, 'What are your timings?', { bsuid }));
  const kList = await waitSent(bsuid, kb.length + 1);
  const kBody = kList[kList.length - 1] && kList[kList.length - 1].body;
  check('(k) BSUID-only sender -> reply uses "recipient", no "to"', res.status === 200 && kBody && kBody.recipient === bsuid && !('to' in kBody), JSON.stringify(kBody));

  // (j) simulator booking flow (same code path, source whatsapp)
  const simFrom = '+91 98765 11111';
  const simDigits = '919876511111';
  await fetch(`${BASE}/api/whatsapp-sim/reset`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ from: simFrom }) });
  let s = await sim(simFrom, { text: 'hello' });
  check('(j) sim greeting returns buttons', s.status === 200 && s.messages[0] && s.messages[0].type === 'buttons' && s.messages[0].buttons.length === 3, JSON.stringify(s));
  if (mock) {
    s = await sim(simFrom, { buttonId: 'btn_trial' });
    check('(j) sim button tap starts the trial flow', /name/i.test(s.text), s.text);
    for (const step of ['Sim Tester', '9876543210', 'Saturday 8 AM']) await sim(simFrom, { text: step });
    s = await sim(simFrom, { text: 'Muscle gain' });
    check('(j) sim booking confirmed', /saved/i.test(s.text), s.text);
  } else {
    s = await sim(simFrom, { text: 'Please book a free trial for me' });
    check('(j) sim model reply', s.status === 200 && s.text.length > 0, s.text);
    s = await sim(simFrom, { text: 'yes, confirm' });
    check('(j) sim reply after confirmation', s.status === 200 && s.text.length > 0, s.text);
  }
  ({ leads } = await adminLeads());
  const leadJ = leads.find((l) => l.sessionId === `wa:sim:${simDigits}`);
  check('(j) sim lead has source whatsapp + contact number', leadJ && leadJ.source === 'whatsapp' && leadJ.contact === simDigits, JSON.stringify(leadJ || null));
  const dupSim = await sim(simFrom, { text: 'What are your timings?' });
  check('(j) simulator never touches the fake Graph', (await sentTo(simDigits)).length === 0 && dupSim.status === 200);
  await languageChecks(mock);
}

// (l) Hindi / Hinglish: greeting, buttons, fallback and the live-AI keyword fallback all follow the user's language.
async function languageChecks(mock) {
  console.log('\n-- (l) languages --');
  const DEV = /[\u0900-\u097F]/;
  const titles = (m) => (m && m.buttons ? m.buttons.map((b) => b.title) : []);
  let s = await sim('+91 98765 33301', { text: 'नमस्ते' });
  check('(l) Devanagari greeting -> Hindi greeting + Hindi button titles', s.messages[0] && s.messages[0].type === 'buttons' && s.text.includes('मैं Pulse हूँ') && titles(s.messages[0]).join() === 'फ्री ट्रायल बुक,प्लान और फीस,मालिक से बात', JSON.stringify(s.messages));
  s = await sim('+91 98765 33302', { text: 'namaste bhai' });
  check('(l) Hinglish greeting -> Hinglish greeting + buttons (<= 20 chars)', s.messages[0] && s.messages[0].type === 'buttons' && s.text.includes('Main Pulse hoon') && !DEV.test(s.text) && titles(s.messages[0]).every((x) => x.length <= 20) && titles(s.messages[0])[1] === 'Plans aur fees', JSON.stringify(s.messages));
  if (mock) {
    s = await sim('+91 98765 33302', { buttonId: 'btn_plans' });
    check('(l) button tap after Hinglish greeting -> plans in Hinglish', s.text.includes('hamare membership plans') && s.text.includes('1,800'), s.text);
    s = await sim('+91 98765 33302', { text: 'kuch bhi random' });
    check('(l) unmatched Hinglish -> Hinglish fallback WITH Hinglish buttons', s.messages[0] && s.messages[0].type === 'buttons' && s.text.includes('Iska pakka jawab') && titles(s.messages[0])[0] === 'Free trial chahiye', JSON.stringify(s.messages));
    s = await sim('+91 98765 33301', { text: 'जिम कब खुलता है?' });
    check('(l) Devanagari timings -> Devanagari reply', s.messages[0].type === 'text' && s.text.includes('जिम का समय') && s.text.includes('5:30 AM'), s.text);
  } else {
    s = await sim('+91 98765 33302', { text: 'FAKE_429 gym kab khulta hai' });
    check('(l) live AI rate limited -> keyword timings reply in Hinglish', s.text.includes('Gym ki timings') && s.text.includes('5:30 AM'), s.text);
    s = await sim('+91 98765 33301', { text: 'FAKE_429 फीस कितनी है' });
    check('(l) live AI rate limited -> keyword fees reply in Devanagari', s.text.includes('हमारे मेंबरशिप प्लान') && s.text.includes('1,800'), s.text);
    s = await sim('+91 98765 33302', { text: 'FAKE_429 kuch bhi random' });
    check('(l) live AI rate limited + unmatched -> Hinglish error WITH Hinglish buttons', s.messages[0] && s.messages[0].type === 'buttons' && /rate limited hai/.test(s.text) && titles(s.messages[0])[0] === 'Free trial chahiye', JSON.stringify(s.messages));
  }
}

(async () => {
  console.log(`Testing WhatsApp channel on ${BASE} (mode: ${MODE})\n`);
  const health = await fetch(`${BASE}/health`).catch(() => null);
  if (!health) { console.log(`FAIL  server not reachable at ${BASE}`); process.exit(1); }
  unitChecks();
  if (MODE === 'unconfigured') await unconfigured();
  else {
    if (!SECRET || !VERIFY || !PHONE_ID) { console.log('FAIL  set WHATSAPP_APP_SECRET, WHATSAPP_VERIFY_TOKEN and WHATSAPP_PHONE_NUMBER_ID (same test values as the server)'); process.exit(1); }
    await configured();
  }
  console.log(`\n${failures ? `${failures} FAILED` : 'All WhatsApp tests passed'}`);
  process.exit(failures ? 1 : 0);
})().catch((err) => { console.error('FAIL  test run crashed:', err); process.exit(1); });
