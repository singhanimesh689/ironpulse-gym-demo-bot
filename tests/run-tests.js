// End-to-end checks against a running server. No extra deps (uses global fetch).
// Mock mode:  LEADS_FILE=/tmp/test-leads.json npm start      then  npm test
// Live path:  node tests/fake-anthropic.js
//             LEADS_FILE=/tmp/test-leads.json ANTHROPIC_API_KEY=fake ANTHROPIC_BASE_URL=http://localhost:4010 npm start
//             TEST_PROVIDER=claude-fake npm test
// Gemini:     node tests/fake-gemini.js
//             LEADS_FILE=/tmp/test-leads.json AI_PROVIDER=gemini GEMINI_API_KEY=fake GEMINI_BASE_URL=http://localhost:4011 npm start
//             TEST_PROVIDER=gemini-fake FAKE_URL=http://localhost:4011 npm test
// Or just `npm run test:fakes` (tests/run-fakes.js does all of the above on spare ports).
// Note: the rate-limit check runs last and exhausts this IP's chat quota for ~10 minutes.
const BASE = (process.env.BASE_URL || 'http://localhost:3000').replace(/\/$/, '');
const TEST_PROVIDER = process.env.TEST_PROVIDER || 'claude-fake'; // only used when the server is not in mock mode
const FAKE = (process.env.FAKE_URL || (TEST_PROVIDER === 'gemini-fake' ? 'http://localhost:4011' : 'http://localhost:4010')).replace(/\/$/, '');
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || 'demo123';

let failures = 0;
function check(name, ok, detail = '') {
  if (ok) console.log(`PASS  ${name}`);
  else { failures++; console.log(`FAIL  ${name}${detail ? `  -> ${detail}` : ''}`); }
}

const { respond, keywordReply } = require('../lib/providers/mock');
const { detectLang, pickLang } = require('../lib/lang');
const { buildSystemPrompt } = require('../lib/prompt');
const gym = require('../config/gym.json');
const DEV = /[\u0900-\u097F]/;

/** Pure checks of the keyword receptionist (lib/providers/mock.js): every intent in Hinglish and Devanagari. */
async function languageUnitChecks() {
  console.log('\n-- unit: receptionist languages --');
  const langs = { 'fees kitni hai': 'hinglish', 'gym kab khulta hai': 'hinglish', 'location bhejo': 'hinglish', 'trainer kaun hai': 'hinglish',
    'फीस कितनी है': 'hi', 'जिम कहाँ है': 'hi', 'ನಮಸ್ಕಾರ': 'kn', 'What are your timings?': 'en', 'I want to book a free trial': 'en', 'Can I park my car?': 'en' };
  const bad = Object.entries(langs).filter(([q, want]) => detectLang(q) !== want).map(([q, want]) => `${q}=>${detectLang(q)} (want ${want})`);
  check(`detectLang: ${Object.keys(langs).length} phrases`, !bad.length, bad.join('; '));
  check('pickLang: neutral text ("9876543210", "ok") keeps the last language', pickLang('9876543210', 'hi') === 'hi' && pickLang('ok', 'hinglish') === 'hinglish' && pickLang('ok') === 'en');

  // [lang, message, expected substrings] - facts (prices, times, names) come from config unchanged.
  const cases = [
    ['hinglish', 'fees kitni hai', ['Ye rahe hamare membership plans', '₹1,800', '₹14,400', 'Joining fee (ek baar)']],
    ['hinglish', 'monthly kitna hai', ['hamare membership plans', '₹1,800']],
    ['hi', 'फीस कितनी है', ['हमारे मेंबरशिप प्लान', '₹1,800', 'जॉइनिंग फीस']],
    ['hi', 'मंथली कितना है', ['हमारे मेंबरशिप प्लान', '₹1,800']],
    ['hinglish', 'gym kab khulta hai', ['Gym ki timings', '5:30 AM']],
    ['hi', 'जिम कितने बजे खुलता है', ['जिम का समय', '5:30 AM']],
    ['hinglish', 'free trial chahiye', ['free trial book karte hain', 'naam kya hai']],
    ['hi', 'ट्रायल बुक करना है', ['फ्री ट्रायल बुक करते हैं', 'नाम क्या है']],
    ['hinglish', 'gym kahan hai', ['Hum yahan hain', gym.gym.address]],
    ['hinglish', 'location bhejo', ['Hum yahan hain']],
    ['hi', 'जिम कहाँ है', ['हमारा पता', gym.gym.address]],
    ['hinglish', 'trainer kaun hai', ['Hamare trainers', gym.trainers[0].name]],
    ['hi', 'ट्रेनर कौन है', ['हमारे ट्रेनर', gym.trainers[0].name]],
    ['hinglish', 'diet plan chahiye', ['Diet consult: pehla consult']],
    ['hinglish', 'khane ka plan milega', ['Diet consult']],
    ['hi', 'डाइट प्लान बताओ', ['डाइट कंसल्ट']],
    ['hinglish', 'namaste ji', ['Namaste! Main Pulse hoon']],
    ['hi', 'नमस्ते', ['नमस्ते! मैं Pulse हूँ']],
    ['hinglish', 'owner se baat karni hai', ['Apna mobile number bhejo']],
    ['hi', 'मालिक से बात करनी है', ['मोबाइल नंबर भेजें']],
    ['hinglish', 'python code likh do', ['main sirf IronPulse Fitness']],
    ['hinglish', 'theek hai bhai', ['Koi baat nahi']],
  ];
  const all = [];
  for (const [lang, q, want] of cases) {
    const st = { flow: null, step: null, data: {}, lang: 'en' };
    const r = await respond(st, q, gym, 'unit-test');
    all.push(r.text);
    const script = lang === 'hi' ? DEV.test(r.text) : !DEV.test(r.text);
    const missing = want.filter((w) => !r.text.includes(w));
    check(`receptionist ${lang} "${q}"`, st.lang === lang && script && !missing.length && !r.fallback, `${st.lang} missing ${JSON.stringify(missing)}: ${r.text.slice(0, 160)}`);
  }
  for (const [lang, q, want] of [['en', 'blah blah', "I'm not sure"], ['hinglish', 'kuch bhi random', 'Iska pakka jawab'], ['hi', 'कुछ भी', 'इसका पक्का जवाब']]) {
    const st = { flow: null, step: null, data: {}, lang: 'en' };
    const r = await respond(st, q, gym, 'unit-test');
    all.push(r.text);
    check(`receptionist fallback in ${lang} (flagged for buttons)`, st.lang === lang && r.fallback === true && r.text.includes(want), r.text);
  }
  // Mid-flow data ("kal 7 AM", a number) keeps the flow's language.
  const st = { flow: null, step: null, data: {}, lang: 'en' };
  const steps = [];
  for (const q of ['ट्रायल बुक करना है', 'Rahul', '9876543210', 'kal 7 AM']) steps.push((await respond(st, q, gym, 'unit-test')).text);
  check('Devanagari trial flow stays Devanagari through name / phone / slot', steps.every((x) => DEV.test(x)) && steps[3].includes('फिटनेस लक्ष्य'), steps.join(' | '));
  // Stateless keyword answers used when the live AI fails.
  const k1 = keywordReply('fees kitni hai', gym, 'hinglish');
  const k2 = keywordReply('जिम कब खुलता है', gym, 'hi');
  const k3 = keywordReply('kuch bhi random', gym, 'hinglish');
  check('keywordReply: Hinglish plans, Devanagari timings, unmatched -> fallback', k1.intent === 'plans' && k1.text.includes('hamare membership plans') && k2.intent === 'timings' && k2.text.includes('जिम का समय') && k3.intent === 'fallback', JSON.stringify([k1.intent, k2.intent, k3.intent]));
  const k4 = keywordReply('free trial chahiye', gym, 'hinglish');
  check('keywordReply: trial offers the trial (no booking flow without the AI)', k4.intent === 'trial' && /free trial book kar sakta/.test(k4.text), k4.text);
  check('no "free month" offers anywhere in canned replies', !all.some((x) => /free months?|months? free|mahina free/i.test(x)));
  const sys = buildSystemPrompt(gym, { channel: 'whatsapp' });
  check('system prompt: reply in the user\'s language; Hinglish in Roman script, Devanagari for Hindi', /Hinglish in Roman script, never Devanagari/.test(sys) && /Hindi in Devanagari/.test(sys));
}

const sid = (tag) => `test-${tag}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

/** POST /api/chat and collect the SSE stream. */
async function chat(sessionId, message) {
  const res = await fetch(`${BASE}/api/chat`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ sessionId, message }),
  });
  const out = { status: res.status, text: '', leads: [], errors: [], done: false };
  if (!res.ok) { out.body = await res.json().catch(() => null); return out; }
  const raw = await res.text();
  for (const frame of raw.split('\n\n')) {
    const line = frame.split('\n').find((l) => l.startsWith('data:'));
    if (!line) continue;
    const evt = JSON.parse(line.slice(5));
    if (evt.type === 'text') out.text += evt.text;
    else if (evt.type === 'lead') out.leads.push(evt.lead);
    else if (evt.type === 'error') out.errors.push(evt.message);
    else if (evt.type === 'done') out.done = true;
  }
  return out;
}

async function main() {
  console.log(`Testing ${BASE}\n`);

  // --- basics ---
  const health = await fetch(`${BASE}/health`).catch(() => null);
  if (!health) { console.log(`FAIL  server not reachable at ${BASE}`); process.exit(1); }
  check('/health returns 200', health.status === 200);

  const cfgRes = await fetch(`${BASE}/api/config`);
  const cfgText = await cfgRes.text();
  const cfg = JSON.parse(cfgText);
  check('/api/config returns gym data', cfgRes.ok && cfg.gym && Array.isArray(cfg.plans));
  check('/api/config exposes no API key', !/sk-ant|AIza|api_?key|ANTHROPIC|fake-key/i.test(cfgText));
  check('/api/config has mockMode boolean', typeof cfg.mockMode === 'boolean');
  check('/api/config has provider + model', ['gemini', 'claude', 'mock'].includes(cfg.provider) && (cfg.mockMode ? cfg.model === null : typeof cfg.model === 'string'), `${cfg.provider} ${cfg.model}`);

  await languageUnitChecks();

  const created = []; // sessionIds of leads we created
  if (cfg.mockMode) {
    console.log('\n-- mock mode chat flows --');
    let r = await chat(sid('plans'), 'What are your plans and prices?');
    check('plans reply lists prices', r.done && r.text.includes('1,800') && r.text.includes('14,400'), r.text.slice(0, 120));
    check('mock replies carry the mock prefix', r.text.startsWith('[mock mode'));

    r = await chat(sid('timings'), 'What are your timings?');
    check('timings reply', r.text.includes('5:30 AM'), r.text.slice(0, 120));

    const trialSid = sid('trial');
    r = await chat(trialSid, 'I want to book a free trial');
    check('trial flow asks for name', /name/i.test(r.text), r.text);
    r = await chat(trialSid, 'Rahul Test');
    check('trial flow asks for phone', /mobile|number/i.test(r.text), r.text);
    r = await chat(trialSid, '12345');
    check('trial flow rejects bad phone', /valid/i.test(r.text) && !r.leads.length, r.text);
    r = await chat(trialSid, '+91 98765 43210');
    check('trial flow asks for slot', /slot|when/i.test(r.text), r.text);
    r = await chat(trialSid, 'Tomorrow 7 AM');
    check('trial flow asks for goal', /goal/i.test(r.text), r.text);
    r = await chat(trialSid, 'Weight loss');
    const lead = r.leads[0];
    check('trial flow saves a lead', lead && lead.type === 'trial' && lead.phone === '9876543210' && lead.name === 'Rahul Test', JSON.stringify(r.leads));
    created.push(trialSid);

    const cbSid = sid('callback');
    r = await chat(cbSid, 'I want to talk to the owner');
    check('callback asks for phone', /number/i.test(r.text), r.text);
    r = await chat(cbSid, '09876501234');
    check('callback saves a lead', r.leads[0] && r.leads[0].type === 'callback' && r.leads[0].phone === '9876501234', JSON.stringify(r.leads));
    created.push(cbSid);

    r = await chat(sid('hi'), 'नमस्ते');
    check('Hindi greeting replies in Devanagari', /[ऀ-ॿ]/.test(r.text), r.text);
    r = await chat(sid('kn'), 'ನಮಸ್ಕಾರ');
    check('Kannada greeting replies in Kannada', /[ಀ-೿]/.test(r.text), r.text);
    r = await chat(sid('hinglish'), 'plans kitne ka hai bhai?');
    check('Hinglish plans reply', /hamare/i.test(r.text) && r.text.includes('1,800'), r.text.slice(0, 120));
    r = await chat(sid('off'), 'Write python code to sort a list');
    check('off-topic politely refused', /only help/i.test(r.text), r.text);
    r = await chat(sid('hg-time'), 'gym kab khulta hai?');
    check('web chat: Hinglish timings reply in Hinglish', r.text.includes('Gym ki timings') && r.text.includes('5:30 AM'), r.text.slice(0, 120));
    r = await chat(sid('hi-fee'), 'फीस कितनी है?');
    check('web chat: Devanagari fees reply in Devanagari', r.text.includes('हमारे मेंबरशिप प्लान') && r.text.includes('1,800'), r.text.slice(0, 120));
  } else {
    const expected = TEST_PROVIDER === 'gemini-fake' ? 'gemini' : 'claude';
    console.log(`\n-- live mode: ${TEST_PROVIDER} (expects the fake server on ${FAKE}) --`);
    check(`live: server provider is ${expected}`, cfg.provider === expected, cfg.provider);
    const liveSid = sid('live');
    const r = await chat(liveSid, 'Please book a free trial for me');
    check('live: streamed text', r.done && r.text.length > 0 && !r.errors.length, JSON.stringify(r));
    check('live: thinking text never streamed', !/user wants help/i.test(r.text), r.text);
    check('live: tool call before confirmation does NOT save a lead', !r.leads.length, JSON.stringify(r.leads));
    const rc = await chat(liveSid, 'yes, confirm');
    check('live: after user confirms, lead saved', rc.leads[0] && rc.leads[0].type === 'trial' && rc.leads[0].phone === '9876543210', JSON.stringify(rc.leads));
    check('live: confirmation after tool result', /booked/i.test(r.text), r.text);
    created.push(liveSid);
    const last = await fetch(`${FAKE}/last-request`).then((x) => x.json()).catch(() => null);
    if (!last) check('live: fake server reachable', false, FAKE);
    else if (expected === 'gemini') {
      check('gemini: request has model', last.model === cfg.model, last.model);
      check('gemini: request has systemInstruction', last.systemInstructionText > 200, String(last.systemInstructionText));
      check('gemini: request has both functionDeclarations', ['book_free_trial', 'request_callback'].every((n) => last.functionDeclarations.includes(n)), last.functionDeclarations.join(','));
      check('gemini: declarations use parametersJsonSchema', last.usesParametersJsonSchema);
      check('gemini: thinkingConfig.thinkingLevel sent', last.thinkingConfig && typeof last.thinkingConfig.thinkingLevel === 'string', JSON.stringify(last.thinkingConfig));
      check('gemini: maxOutputTokens sent', last.maxOutputTokens > 0, String(last.maxOutputTokens));
      check('gemini: thoughtSignature round-tripped', last.thoughtSignaturePassedBack);
      check('gemini: thought part kept in history', last.thoughtPartPassedBack);
      const fr = last.functionResponses[last.functionResponses.length - 1];
      check('gemini: functionResponse has id, name, result', fr && /^fc_fake_/.test(fr.id) && fr.name === 'book_free_trial' && fr.hasResult, JSON.stringify(last.functionResponses));
      check('gemini: no automaticFunctionCalling in payload', !last.hasAutomaticFunctionCalling);
      check('gemini: API key sent as header', last.hasApiKeyHeader);
      // Second turn: history (incl. the function call pair) is replayed and still valid.
      const r2 = await chat(liveSid, 'thanks');
      const last2 = await fetch(`${FAKE}/last-request`).then((x) => x.json()).catch(() => ({}));
      check('gemini: system prompt carries the reply-language rule', last.languageRule);
      check('gemini: second turn replays history', r2.done && !r2.errors.length && last2.contentCount === last.contentCount + 2 && last2.thoughtSignaturePassedBack, `${last.contentCount} -> ${last2.contentCount}`);
    } else {
      check('live: request has model', typeof last.model === 'string' && last.model.length > 0, last.model);
      check('live: request has output_config.effort', last.output_config && typeof last.output_config.effort === 'string', JSON.stringify(last.output_config));
      check('live: request has system + cache_control', last.hasSystem && last.systemCacheControl && last.systemCacheControl.type === 'ephemeral');
      check('live: request has both tools', ['book_free_trial', 'request_callback'].every((n) => last.toolNames.includes(n)), last.toolNames.join(','));
      check('live: no temperature/top_p/thinking params', !last.hasTemperature && !last.hasTopP && !last.hasThinkingParam);
      check('live: thinking block passed back unchanged', last.thinkingPassedBack);
      check('live: system prompt carries the reply-language rule', last.languageRule);
    }
    if (expected === 'gemini') {
      // The fake answers FAKE_429 with a rate-limit error: the keyword matcher answers instead, in the user's language.
      let k = await chat(sid('kw-hg'), 'FAKE_429 fees kitni hai');
      check('gemini 429: Hinglish -> keyword plans reply in Hinglish, no error', k.done && !k.errors.length && k.text.includes('hamare membership plans') && k.text.includes('1,800'), JSON.stringify(k));
      k = await chat(sid('kw-hi'), 'FAKE_429 जिम कहाँ है');
      check('gemini 429: Devanagari -> keyword location reply in Devanagari', k.done && !k.errors.length && k.text.includes('हमारा पता'), JSON.stringify(k));
      k = await chat(sid('kw-en'), 'FAKE_429 what are your timings');
      check('gemini 429: English -> keyword timings reply', k.done && !k.errors.length && k.text.includes('Opening hours') && k.text.includes('5:30 AM'), JSON.stringify(k));
      k = await chat(sid('kw-none'), 'FAKE_429 kuch bhi random');
      check('gemini 429: unmatched -> rate-limit error in Hinglish', k.done && !k.text && /rate limited hai/.test(k.errors[0] || ''), JSON.stringify(k));
    }
  }

  // --- input validation ---
  console.log('\n-- validation --');
  let res = await fetch(`${BASE}/api/chat`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{bad json' });
  check('malformed JSON -> 400', res.status === 400, String(res.status));
  res = await fetch(`${BASE}/api/chat`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ message: 'hi' }) });
  check('missing sessionId -> 400', res.status === 400, String(res.status));
  const long = await chat(sid('long'), 'x'.repeat(600));
  check('message over 500 chars -> 400', long.status === 400, String(long.status));
  res = await fetch(`${BASE}/api/chat/reset`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ sessionId: sid('reset') }) });
  check('reset -> 200', res.ok);

  // --- admin ---
  console.log('\n-- admin --');
  res = await fetch(`${BASE}/api/admin/leads`);
  check('leads require login (401)', res.status === 401, String(res.status));
  res = await fetch(`${BASE}/api/admin/leads.csv`);
  check('CSV requires login (401)', res.status === 401, String(res.status));
  res = await fetch(`${BASE}/api/admin/leads`, { headers: { Cookie: 'admin_token=9999999999999.forged' } });
  check('forged cookie rejected', res.status === 401, String(res.status));
  res = await fetch(`${BASE}/api/admin/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ password: 'wrong-password' }) });
  check('wrong password rejected', res.status === 401, String(res.status));
  res = await fetch(`${BASE}/api/admin/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ password: ADMIN_PASSWORD }) });
  const setCookie = res.headers.get('set-cookie') || '';
  check('right password accepted', res.ok && /admin_token=/.test(setCookie), String(res.status));
  check('cookie is HttpOnly + SameSite=Strict', /HttpOnly/i.test(setCookie) && /SameSite=Strict/i.test(setCookie), setCookie);
  const cookie = setCookie.split(';')[0];

  res = await fetch(`${BASE}/api/admin/leads`, { headers: { Cookie: cookie } });
  const list = res.ok ? await res.json() : [];
  check('leads list with cookie', res.ok && Array.isArray(list), String(res.status));
  check('leads include the ones this run created', created.every((s) => list.some((l) => l.sessionId === s)), created.join(','));
  check('leads sorted newest first', list.every((l, i) => i === 0 || list[i - 1].createdAt >= l.createdAt));

  res = await fetch(`${BASE}/api/admin/leads.csv`, { headers: { Cookie: cookie } });
  const csv = await res.text();
  check('CSV download', res.ok && /text\/csv/.test(res.headers.get('content-type')) && csv.includes('createdAt,type,name,phone'), res.headers.get('content-type'));

  res = await fetch(`${BASE}/api/admin/logout`, { method: 'POST', headers: { Cookie: cookie } });
  check('logout clears cookie', res.ok && /admin_token=;|Expires=Thu, 01 Jan 1970/i.test(res.headers.get('set-cookie') || ''));

  // --- rate limit (last: uses up this IP's quota) ---
  console.log('\n-- rate limit --');
  let limited = false;
  for (let i = 0; i < 40 && !limited; i++) {
    const r = await chat(sid(`rl${i}`), 'hi');
    if (r.status === 429) limited = true;
  }
  check('rate limit kicks in (429) within 40 extra messages', limited);

  console.log(`\n${failures ? `${failures} FAILED` : 'All tests passed'}`);
  process.exit(failures ? 1 : 0);
}

main().catch((err) => { console.error('FAIL  test run crashed:', err); process.exit(1); });
