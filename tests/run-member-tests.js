// Member-management demo tests: pure unit checks (lib/members.js, lib/member-bot.js) + API, pages and
// WhatsApp-simulator member chat against a running server. No extra deps (global fetch).
// Easiest: `npm run test:fakes` (runs this in the "members" (mock) and "members-gemini-fake" runs).
// Manually: AI_PROVIDER=mock npm start   then   BASE_URL=http://localhost:3000 node tests/run-member-tests.js
// Budget: <= 25 calls to /api/whatsapp-sim (the simulator allows 30 per IP per 10 minutes).
const members = require('../lib/members');
const bot = require('../lib/member-bot');
const { detectLang } = require('../lib/lang');

const BASE = (process.env.BASE_URL || 'http://localhost:3000').replace(/\/$/, '');
const FAKE = (process.env.FAKE_URL || '').replace(/\/$/, '');
const GEMINI_FAKE = process.env.TEST_PROVIDER === 'members-gemini-fake';

let failures = 0;
let passes = 0;
function check(name, ok, detail = '') {
  if (ok) { passes++; console.log(`PASS  ${name}`); } else { failures++; console.log(`FAIL  ${name}${detail ? `  -> ${String(detail).slice(0, 400)}` : ''}`); }
}

const json = (r) => r.json().catch(() => ({}));
const get = async (p) => { const r = await fetch(BASE + p); return { status: r.status, body: await json(r) }; };
const post = async (p, body, raw) => {
  const r = await fetch(BASE + p, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: raw !== undefined ? raw : JSON.stringify(body || {}) });
  return { status: r.status, body: await json(r) };
};
const page = async (p) => { const r = await fetch(BASE + p); return { status: r.status, type: r.headers.get('content-type') || '', html: await r.text() }; };
let simCalls = 0;
async function sim(member, payload, from = '+91 90000 00001') {
  simCalls++;
  const r = await post('/api/whatsapp-sim', { from, ...(member ? { member } : {}), ...payload });
  const msgs = r.body.messages || [];
  return { status: r.status, messages: msgs, text: msgs.map((m) => m.body).join('\n'), body: r.body };
}
const fakeLast = async () => (FAKE ? fetch(`${FAKE}/last-request`).then((r) => r.json()).catch(() => 'unreachable') : 'no-fake');

// ---------- unit: seed + pure helpers ----------
function unitChecks() {
  console.log('-- unit: seed --');
  const t = members.today();
  const all = members.buildSeed(t);
  const sums = all.map((m) => members.summary(m, t));
  check('seed has 8 members m1..m8', all.length === 8 && all.map((m) => m.id).join() === 'm1,m2,m3,m4,m5,m6,m7,m8');
  check('names are fictional "First X." style, no phone fields', all.every((m) => /^[A-Z][a-z]+ [A-Z]\.$/.test(m.name) && !('phone' in m)), all.map((m) => m.name).join());
  check('plans + fee amounts come from config/gym.json', all.every((m) => [1800, 4800, 8400, 14400].includes(m.fee.amount)));
  const statuses = new Set(sums.map((s) => s.fee.status));
  check('fee statuses include paid, due-soon and overdue', ['paid', 'due-soon', 'overdue'].every((x) => statuses.has(x)), [...statuses].join());
  check('attendance dates within last 60 days, none in the future, none before joining', all.every((m) => m.attendance.every((d) => d <= t && d >= members.addDays(t, -60) && d >= m.joinDate)));
  check('2+ consistent members with streak >= 10', sums.filter((s) => s.streak >= 10).length >= 2, sums.map((s) => s.streak).join());
  check('2+ lapsed members (last visit 6-14 days ago)', sums.filter((s) => s.daysSinceLastVisit >= 6 && s.daysSinceLastVisit <= 14).length >= 2, sums.map((s) => s.daysSinceLastVisit).join());
  check('one brand-new member (joined <= 7 days ago)', all.filter((m) => members.diffDays(m.joinDate, t) <= 7).length === 1);
  check('weight history 8-12 weekly points (except the new member)', all.filter((m) => members.diffDays(m.joinDate, t) > 7).every((m) => m.weightHistory.length >= 8 && m.weightHistory.length <= 12));
  check('last weigh-in equals current weight', all.every((m) => m.weightHistory[m.weightHistory.length - 1].kg === m.goal.currentWeightKg));
  check('every member has workout week (7 days) + diet with 4-5 meals veg/non-veg', all.every((m) => m.workoutPlan.week.length === 7 && m.dietPlan.meals.length >= 4 && m.dietPlan.meals.length <= 5 && m.dietPlan.meals.every((x) => x.veg && x.nonVeg)));
  const past = members.buildSeed('2026-03-01');
  check('seed is relative to the given day', past[0].joinDate === members.addDays('2026-03-01', -210) && past[0].attendance.every((d) => d <= '2026-03-01'), past[0].joinDate);

  console.log('\n-- unit: helpers --');
  const d = ['2026-01-01', '2026-01-02', '2026-01-03'];
  check('streak counts back from today', members.streak(d, '2026-01-03') === 3);
  check('streak counts back from yesterday if not in today', members.streak(d, '2026-01-04') === 3);
  check('streak 0 after a missed day', members.streak(d, '2026-01-05') === 0);
  check('daysSinceLastVisit', members.daysSinceLastVisit(d, '2026-01-05') === 2 && members.daysSinceLastVisit([], '2026-01-05') === null);
  check('weekdayIndex: 14 Dec 2026 is Monday (0)', members.weekdayIndex('2026-12-14') === 0 && members.weekdayIndex('2026-12-13') === 6);
  check('visitsThisWeek counts from Monday', members.visitsThisWeek(['2026-12-13', '2026-12-14', '2026-12-16'], '2026-12-16') === 2);
  check('visitsThisMonth', members.visitsThisMonth(['2026-11-30', '2026-12-01', '2026-12-05'], '2026-12-10') === 2);
  const fs = (due) => members.feeStatus({ dueDate: due }, '2026-06-10');
  check('feeStatus paid / due-soon / due-today / overdue', fs('2026-06-20').code === 'paid' && fs('2026-06-13').code === 'due-soon' && fs('2026-06-10').code === 'due-today' && fs('2026-06-06').code === 'overdue' && fs('2026-06-06').label === 'Overdue by 4 days', JSON.stringify(fs('2026-06-06')));
  const pp = (s, c, g) => members.progressPct({ startWeightKg: s, currentWeightKg: c, goalWeightKg: g });
  check('progressPct for loss and gain', pp(80, 75, 70) === 50 && pp(60, 65, 70) === 50);
  check('progressPct clamps 0-100 and handles start == goal', pp(80, 68, 70) === 100 && pp(80, 82, 70) === 0 && pp(70, 70, 70) === 100);
  const fl = { type: 'fat loss', startWeightKg: 86, currentWeightKg: 79.6, goalWeightKg: 74 };
  const mg = { type: 'muscle gain', startWeightKg: 68, currentWeightKg: 71.5, goalWeightKg: 75 };
  const gpr = members.goalProgress;
  check('goalProgress fat loss: toward a LOWER weight', gpr(fl).toGoKg === 5.6 && gpr(fl).pct === 53 && !gpr(fl).reached && gpr(fl).direction === -1, JSON.stringify(gpr(fl)));
  check('goalProgress fat loss: past goal -> reached, pastBy, 100%', gpr(fl, 73).reached && gpr(fl, 73).pastByKg === 1 && gpr(fl, 73).pct === 100 && gpr(fl, 73).toGoKg === 0);
  check('goalProgress: 100% only when truly reached', gpr(fl, 74.1).pct === 99 && !gpr(fl, 74.1).reached && gpr(fl, 74).reached);
  check('goalProgress fat loss: heavier than start -> 0%, not reached', gpr(fl, 88).pct === 0 && !gpr(fl, 88).reached && gpr(fl, 88).toGoKg === 14);
  check('goalProgress muscle gain: toward a HIGHER weight', gpr(mg).toGoKg === 3.5 && gpr(mg).pct === 50 && gpr(mg, 78).reached && gpr(mg, 78).pastByKg === 3 && gpr(mg, 66).pct === 0);
  const seeded = members.buildSeed(t);
  check('m1 not checked in today: last visit yesterday, 13-day streak still alive', !sums[0].checkedInToday && sums[0].daysSinceLastVisit === 1 && sums[0].streak === 13, JSON.stringify(sums[0]).slice(0, 200));
  check('another member is checked in today', sums.some((x) => x.checkedInToday));
  check('m1 is the fat-loss headline member (86 -> 79.6, goal 74, 10+ streak, fee not overdue)', seeded[0].goal.type === 'fat loss' && seeded[0].goal.currentWeightKg === 79.6 && seeded[0].goal.goalWeightKg === 74
    && sums[0].streak >= 10 && sums[0].fee.status !== 'overdue' && seeded[0].weightHistory[0].kg > seeded[0].weightHistory[seeded[0].weightHistory.length - 1].kg);
  check('a muscle-gain member is still in the list', seeded.filter((x) => x.goal.type === 'muscle gain').length >= 2);
  let wr = bot.reply(seeded[0], 'log weight 78', t).text;
  check('m1 "log weight 78" -> "-1.6 kg vs last 79.6 kg", "4 kg to go"', wr.includes('-1.6 kg vs last 79.6 kg') && wr.includes('4 kg to go to your goal of 74 kg') && !/big change|reached/i.test(wr), wr);
  wr = bot.reply(seeded[0], 'log weight 78.8', t).text;
  check('moving away from the goal -> gentle note', wr.includes('0.8 kg away from your goal direction - no stress') && wr.includes('4.8 kg to go'), wr);
  const gainer = seeded.find((x) => x.id === 'm8');
  wr = bot.reply(gainer, 'log weight 78', t).text;
  check('muscle gain past goal -> "Goal reached - past your goal by 3 kg" + big-change note', wr.includes('Goal reached - past your goal by 3 kg') && wr.includes("That's a big change - double-check the scale?") && !/to go/.test(wr), wr);
  check('eta after goal reached', /Goal reached - past your goal by 3 kg/.test(members.eta(gainer, t).text) && members.summary(gainer, t).weight.progressPct === 100, members.eta(gainer, t).text);
  const sunday = members.todaysWorkout(seeded[0], '2026-12-13');
  check('rest day -> next training day with first 3 exercises', sunday.rest && sunday.next && sunday.next.day === 'Monday' && sunday.next.title.startsWith('Push') && sunday.next.exercises.length === 3, JSON.stringify(sunday.next));
  wr = bot.reply(seeded[0], "today's workout", '2026-12-13').text;
  check('rest-day chat reply shows "Next: Monday - Push (...)" + 3 exercises', wr.includes('Next: Monday - Push (chest, shoulders, triceps)') && wr.includes('Barbell bench press: 4 x 6-8') && (wr.match(/^- /gm) || []).length === 3, wr);
  check('training day has no "next"', !members.todaysWorkout(seeded[0], '2026-12-14').next);
  check('addMonths', members.addMonths('2026-01-15', 3) === '2026-04-15');
  check('validWeight range 20-300 and strict parsing', members.validWeight(20) === 20 && members.validWeight(300) === 300 && members.validWeight(72.46) === 72.5 && members.validWeight('72.5') === 72.5
    && [19.9, 300.1, 'abc', '', null, true, NaN, '1e2', -70].every((v) => members.validWeight(v) === null));
  const clone = members.buildSeed(t)[2];
  const before = clone.weightHistory.length;
  members.logWeight(clone, 79, t);
  members.logWeight(clone, 78.5, t);
  check('logWeight updates current weight, one entry per day', clone.goal.currentWeightKg === 78.5 && clone.weightHistory.length === before + 1 && clone.weightHistory[before].kg === 78.5);
  const c1 = members.checkIn(clone, t); const c2 = members.checkIn(clone, t);
  check('checkIn is idempotent per day', c2.already === true && clone.attendance.filter((x) => x === t).length === 1 && c1.streak === c2.streak);
  const rest = members.todaysWorkout(clone, '2026-12-13'); const train = members.todaysWorkout(clone, '2026-12-14');
  check('todaysWorkout by weekday (rest Sunday, training Monday)', rest.rest && rest.day === 'Sunday' && !train.rest && train.exercises.length > 0 && train.day === 'Monday');
  const msgs = members.sampleMessages(clone, t);
  check('sampleMessages: 3 types, all start with the first name', msgs.length === 3 && msgs.map((x) => x.type).join() === 'fee,missed,weekly' && msgs.every((x) => x.text.includes('Arjun')));

  console.log('\n-- unit: member-bot matching --');
  const cases = {
    "today's workout": 'workout', 'aaj ka workout': 'workout', workout: 'workout', 'my diet': 'diet', 'diet plan': 'diet', meal: 'diet', 'khana kya hai': 'diet',
    'my progress': 'progress', progress: 'progress', 'log weight 78': 'weight', 'weight 78.5 kg': 'weight', 'mera weight 78': 'weight', '72.5 kg': 'weight',
    'check in': 'checkin', checkin: 'checkin', "I'm at the gym": 'checkin', 'gym pahunch gaya': 'checkin', 'fees due?': 'fee', fee: 'fee', payment: 'fee', 'kab due hai': 'fee',
    'my goal': 'goal', target: 'goal', attendance: 'attendance', streak: 'attendance', help: 'help', menu: 'help', hi: 'help',
    'what is the capital of france': null, '': null,
  };
  const wrong = Object.entries(cases).filter(([q, want]) => bot.matchIntent(q) !== want).map(([q, want]) => `${q}=>${bot.matchIntent(q)} (want ${want})`);
  check(`matchIntent: ${Object.keys(cases).length} phrases (English + Hinglish)`, !wrong.length, wrong.join('; '));
  check('parseWeight', bot.parseWeight('log weight 78.5 kg') === 78.5 && bot.parseWeight('mera weight 78') === 78 && bot.parseWeight('weight') === null);
  const m = members.buildSeed(t)[3];
  check('reply(help) has 3 buttons <= 20 chars', bot.reply(m, 'help').buttons.length === 3 && bot.BUTTONS.every((b) => b.title.length <= 20));
  check('reply(weight out of range) does not change data', /between 20 and 300/.test(bot.reply(m, 'weight 500').text) && m.goal.currentWeightKg === 74.8);
  check('reply(unmatched) -> member help, not null', /didn't get that/.test(bot.reply(m, 'blah blah').text));
  langChecks(t);
}

// ---------- unit: Hindi / Hinglish / Devanagari (pure, date-independent: workout days are passed explicitly) ----------
function langChecks(t) {
  console.log('\n-- unit: member-bot languages --');
  const DEV = /[\u0900-\u097F]/;
  const langs = { 'aaj ka workout': 'hinglish', 'fees kab due hai': 'hinglish', 'weight 78 log karo': 'hinglish', 'aaj aa gaya': 'hinglish', 'mera goal kya hai': 'hinglish',
    'आज का वर्कआउट': 'hi', 'वजन 78': 'hi', 'फीस कब देनी है': 'hi', "today's workout": 'en', 'my diet': 'en', 'check in': 'en', 'log weight 78': 'en', 'what is the capital of france': 'en' };
  const badLang = Object.entries(langs).filter(([q, want]) => detectLang(q) !== want).map(([q, want]) => `${q}=>${detectLang(q)} (want ${want})`);
  check(`detectLang: ${Object.keys(langs).length} phrases (en / hinglish / hi)`, !badLang.length, badLang.join('; '));

  const phrases = {
    workout: ['aaj ka workout', 'gym mein kya karu', 'aaj leg day hai kya', 'आज का वर्कआउट', 'आज क्या करना है'],
    diet: ['aaj kya khana hai', 'kya khau', 'paani kitna peena hai', 'मेरा डाइट प्लान', 'मुझे क्या खाना चाहिए'],
    progress: ['meri progress dikhao', 'kitna wajan kam hua', 'मेरी प्रोग्रेस', 'मैंने कितना वजन घटाया'],
    weight: ['weight 78 log karo', 'mera wajan 78', '78 kg likh do', 'वजन 78', 'वज़न ७८ दर्ज करो', 'mera weight kitna hai'],
    checkin: ['aaj aa gaya', 'main gym aa gayi', 'check in kar do', 'मैं जिम आ गया', 'हाज़िरी लगा दो'],
    fee: ['fees kitni hai', 'fees kab due hai', 'fees bharni hai', 'फीस कब देनी है', 'मेरी फीस कितनी है'],
    goal: ['mera goal kya hai', 'target weight kitna hai', 'मेरा लक्ष्य', 'मेरा गोल क्या है'],
    attendance: ['meri streak kitni hai', 'attendance dikhao', 'is mahine kitni baar aaya', 'मेरी स्ट्रीक', 'मेरी हाज़िरी'],
    help: ['madad chahiye', 'kya kya kar sakte ho', 'namaste ji', 'मदद', 'नमस्ते'],
  };
  const miss = Object.entries(phrases).flatMap(([want, qs]) => qs.filter((q) => bot.matchIntent(q) !== want).map((q) => `${q}=>${bot.matchIntent(q)} (want ${want})`));
  check(`matchIntent: ${Object.values(phrases).flat().length} Hinglish + Devanagari phrases, every intent`, !miss.length, miss.join('; '));

  // Every intent replies in the asker's language and script, with the same underlying facts.
  const fresh = () => members.buildSeed(t)[0]; // m1: 79.6 kg, goal 74, 13-day streak ending yesterday
  const say = (q, day = t) => bot.reply(fresh(), q, day);
  const monday = members.addDays(t, -members.weekdayIndex(t)); // a training day for m1
  const sunday = members.addDays(monday, 6); // m1's rest day
  const m1 = fresh();
  const amt = members.fmtMoney(m1.fee.amount);
  const due = members.fmtDate(m1.fee.dueDate);
  const cases = [
    ['hinglish', 'workout', 'aaj ka workout', ['Aapka aaj ka workout (Monday)', 'Barbell bench press: 4 x 6-8', 'aa gaya'], monday],
    ['hi', 'workout', 'आज का वर्कआउट', ['आज का वर्कआउट (सोमवार)', 'Barbell bench press: 4 x 6-8', 'जिम पहुँचकर'], monday],
    ['hinglish', 'workout', 'aaj ka workout', ['(Sunday)', 'Aaj gym session nahi hai', 'Agla workout: Monday'], sunday],
    ['hi', 'workout', 'आज का वर्कआउट', ['(रविवार)', 'आज जिम सेशन नहीं है', 'अगला: सोमवार'], sunday],
    ['hinglish', 'diet', 'aaj kya khana hai', [`${m1.dietPlan.kcal} kcal`, 'Roz ka target', `protein ${m1.dietPlan.proteinG} g`]],
    ['hi', 'diet', 'मेरा डाइट प्लान', [`${m1.dietPlan.kcal} kcal`, 'रोज़ का लक्ष्य', `प्रोटीन ${m1.dietPlan.proteinG} g`]],
    ['hinglish', 'progress', 'meri progress dikhao', ['Aapki progress', '86 kg → *79.6 kg*', '(goal 74 kg)', 'Streak: 13 din']],
    ['hi', 'progress', 'मेरी प्रोग्रेस', ['आपकी प्रोग्रेस', '*79.6 kg*', '(लक्ष्य 74 kg)', 'स्ट्रीक: 13 दिन']],
    ['hinglish', 'weight', 'weight 78 log karo', ['*78 kg* log ho gaya', 'pichhle 79.6 kg se -1.6 kg', '74 kg ke goal tak 4 kg baaki']],
    ['hi', 'weight', 'वज़न ७८', ['*78 kg* दर्ज हो गया', 'पिछले 79.6 kg से -1.6 kg', '74 kg के लक्ष्य तक 4 kg बाकी']],
    ['hinglish', 'weight', 'mera weight kitna hai', ['Aapka abhi ka weight *79.6 kg* hai']],
    ['hinglish', 'checkin', 'aaj aa gaya', ['Check-in ho gaya', '14 din ki streak']],
    ['hi', 'checkin', 'मैं जिम आ गया', ['चेक-इन हो गया', '14 दिन की स्ट्रीक']],
    ['hinglish', 'fee', 'fees kitni hai', ['*Membership fees*', `*${amt}*`, `Agli due date: *${due}*`]],
    ['hi', 'fee', 'फीस कब देनी है', ['मेंबरशिप फीस', `*${amt}*`, `अगली देय तारीख: *${due}*`]],
    ['hinglish', 'goal', 'mera goal kya hai', ['Aapka goal: fat loss', 'Goal weight: *74 kg* (abhi 79.6 kg)']],
    ['hi', 'goal', 'मेरा लक्ष्य', ['फैट लॉस', 'लक्ष्य वजन: *74 kg* (अभी 79.6 kg)']],
    ['hinglish', 'attendance', 'meri streak kitni hai', ['Aapki attendance', 'Abhi ki streak: *13 din*', '(1 din pehle)']],
    ['hi', 'attendance', 'मेरी हाज़िरी', ['आपकी हाज़िरी', 'मौजूदा स्ट्रीक: *13 दिन*', '(1 दिन पहले)']],
    ['hinglish', 'help', 'madad chahiye', ['Namaste Rahul', 'aaj ka workout']],
    ['hi', 'help', 'मदद', ['नमस्ते Rahul', 'आज का वर्कआउट']],
  ];
  for (const [lang, intent, q, want, day] of cases) {
    const r = say(q, day);
    const script = lang === 'hi' ? DEV.test(r.text) : !DEV.test(r.text);
    const missing = want.filter((w) => !r.text.includes(w));
    check(`${lang} "${q}"${day ? ` (${members.todaysWorkout(m1, day).day})` : ''} -> ${intent} reply in ${lang}`, r.intent === intent && r.lang === lang && script && !missing.length, `${r.intent}/${r.lang} missing ${JSON.stringify(missing)}: ${r.text}`);
  }
  const en = say("today's workout", monday);
  check('English stays English', en.lang === 'en' && en.text.includes("Today's workout (Monday)") && !/Aapka/.test(en.text), en.text);

  // Fallback: localized text + localized buttons (titles <= 20 chars, same ids).
  const fb = { en: ['tell me a joke', "didn't get that"], hinglish: ['mujhe motivation chahiye yaar', 'samajh nahi aaya'], hi: ['मुझे मोटिवेशन चाहिए', 'समझ नहीं आया'] };
  for (const [lang, [q, want]] of Object.entries(fb)) {
    const r = say(q);
    const ok = r.intent === null && r.lang === lang && r.text.includes(want) && r.buttons
      && r.buttons.map((b) => b.id).join() === 'mb_workout,mb_diet,mb_progress' && r.buttons.every((b) => b.title.length <= 20)
      && JSON.stringify(r.buttons.map((b) => b.title)) === JSON.stringify(Object.values(bot.BUTTON_TITLES[lang]));
    check(`fallback in ${lang}: "${want}" + ${lang} buttons`, ok, JSON.stringify(r));
  }
  check('button titles <= 20 chars in every language', Object.values(bot.BUTTON_TITLES).every((b) => Object.values(b).every((x) => x.length <= 20)));

  // Language memory: neutral messages ("78", "ok") and button taps keep the member's last language.
  const mm = fresh();
  bot.reply(mm, 'aaj ka workout', t);
  let r = bot.reply(mm, '78', t);
  check('neutral "78" after Hinglish -> weight logged, reply stays Hinglish', r.intent === 'weight' && r.lang === 'hinglish' && r.text.includes('log ho gaya'), r.text);
  r = bot.reply(mm, bot.BUTTON_PROMPTS.mb_progress, t, { button: true });
  check('button tap after Hinglish -> progress in Hinglish', r.intent === 'progress' && r.lang === 'hinglish' && r.text.includes('Aapki progress'), r.text);
  bot.reply(mm, 'मेरा लक्ष्य', t);
  r = bot.reply(mm, 'ok', t);
  check('"ok" after Devanagari -> acknowledgement in Devanagari with Hindi buttons', r.intent === 'thanks' && r.lang === 'hi' && r.text.includes('आपका स्वागत है') && r.buttons[0].title === bot.BUTTON_TITLES.hi.mb_workout, r.text);
  r = bot.reply(mm, 'thanks bhai', t);
  check('"thanks bhai" -> Hinglish acknowledgement, not "didn\'t get that"', r.intent === 'thanks' && r.lang === 'hinglish' && r.text.includes('Koi baat nahi'), r.text);
  r = bot.reply(mm, 'my diet', t);
  check('switching back to English -> English reply', r.lang === 'en' && /Your diet plan/.test(r.text), r.text);
}

// ---------- API ----------
async function apiChecks() {
  console.log('\n-- API --');
  await post('/api/members-demo/reset');
  const t = members.today();
  let r = await get('/api/members');
  const list = r.body.members || [];
  check('GET /api/members -> 200, demo flag, 8 members', r.status === 200 && r.body.demo === true && /fictional/i.test(r.body.notice) && list.length === 8, r.status);
  check('list "today" matches (relative seed)', r.body.today === t, `${r.body.today} vs ${t}`);
  const k = r.body.kpis || {};
  check('KPI checked in today = 1 (m6 yes, m1 not yet)', k.checkedInToday === 1 && list.find((m) => m.id === 'm6').checkedInToday && !list.find((m) => m.id === 'm1').checkedInToday, JSON.stringify(k));
  check('KPIs present', ['activeMembers', 'checkedInToday', 'feesOverdueCount', 'feesOverdueAmount', 'inactive7', 'avgVisitsPerWeek'].every((x) => typeof k[x] === 'number') && k.activeMembers === 8 && k.feesOverdueCount === 2 && k.feesOverdueAmount === 3600, JSON.stringify(k));
  check('summary rows have fee status, streak, weight progress, last14', list.every((m) => m.fee && m.fee.status && typeof m.streak === 'number' && typeof m.weight.progressPct === 'number' && m.last14.length === 14));

  r = await get('/api/members/m1');
  const d = r.body.member || {};
  check('GET /api/members/m1 -> full detail', r.status === 200 && r.body.demo && d.id === 'm1' && d.workoutPlan && d.dietPlan && d.weightHistory.length && d.measurements.waist && d.last30.length === 30 && d.todaysWorkout && d.eta, Object.keys(d).join());
  for (const bad of ['m99', 'x', 'M1', "m1'--", '..%2f..%2fetc']) {
    r = await get(`/api/members/${bad}`);
    check(`unknown/bad id "${bad}" -> 404 JSON`, r.status === 404 && r.body.error, r.status);
  }
  r = await post('/api/members/m99/checkin');
  check('POST to unknown member -> 404', r.status === 404);

  // check-in idempotence
  r = await post('/api/members/m4/checkin');
  const r2 = await post('/api/members/m4/checkin');
  check('check-in: first records, second same day is "already"', r.status === 200 && r.body.already === false && r.body.streak === 1 && r2.body.already === true, JSON.stringify([r.body, r2.body]));
  r = await post('/api/members/m6/checkin');
  check('seeded member already in today (m6) -> already', r.body.already === true && r.body.streak >= 1, JSON.stringify(r.body));
  r = await post('/api/members/m1/checkin');
  const m1After = (await get('/api/members/m1')).body.member;
  check('m1 check-in extends the streak ending yesterday: 13 -> 14', r.body.already === false && r.body.streak === 14 && m1After.checkedInToday && m1After.daysSinceLastVisit === 0, JSON.stringify(r.body));

  // weight
  for (const [bad, label] of [[10, '10'], [301, '301'], ['abc', '"abc"'], [null, 'null'], [undefined, 'missing']]) {
    r = await post('/api/members/m4/weight', bad === undefined ? {} : { kg: bad });
    check(`weight ${label} -> 400`, r.status === 400 && /between 20 and 300/.test(r.body.error), `${r.status} ${JSON.stringify(r.body)}`);
  }
  r = await post('/api/members/m4/weight', null, '{bad json');
  check('malformed JSON -> 400', r.status === 400, r.status);
  r = await post('/api/members/m4/weight', { kg: 73.9 });
  const after = (await get('/api/members/m4')).body.member;
  check('log weight updates history + current weight', r.status === 200 && r.body.kg === 73.9 && r.body.deltaKg === -0.9 && after.goal.currentWeightKg === 73.9 && after.weightHistory[after.weightHistory.length - 1].kg === 73.9 && after.weightHistory[after.weightHistory.length - 1].date === t, JSON.stringify(r.body));

  // remind (simulated)
  r = await post('/api/members/m5/remind', { type: 'fee' });
  const rem = r.body.reminder || {};
  check('remind fee -> preview text with first name, amount and due date', r.status === 200 && rem.text.includes('Vikram') && rem.text.includes('₹1,800') && rem.text.includes(members.fmtDate(members.addDays(t, -15))), rem.text);
  check('remind is simulated: sent=false, simulated=true', r.body.simulated === true && r.body.sent === false && rem.simulated === true);
  r = await post('/api/members/m5/remind', { type: 'missed' });
  check('remind missed -> nudge mentions days since last visit', r.status === 200 && /13 days/.test(r.body.reminder.text), r.body.reminder && r.body.reminder.text);
  r = await post('/api/members/m5/remind', { type: 'sms' });
  check('remind bad type -> 400', r.status === 400, r.status);
  r = await post('/api/members/m5/remind', {});
  check('remind missing type -> 400', r.status === 400, r.status);
  const log5 = (await get('/api/members/m5')).body.member.reminders;
  check('reminders logged on the member (newest first)', log5.length === 2 && log5[0].type === 'missed' && log5[1].type === 'fee', JSON.stringify(log5.map((x) => x.type)));

  // messages
  r = await get('/api/members/m2/messages');
  check('GET messages -> 3 sample automated messages', r.status === 200 && r.body.messages.length === 3 && r.body.messages.map((x) => x.type).join() === 'fee,missed,weekly' && r.body.messages.every((x) => x.text.includes('Priya')), JSON.stringify(r.body).slice(0, 200));
  check('weekly summary has progress numbers', /Weekly progress/.test(r.body.messages[2].text) && /66\.2 kg/.test(r.body.messages[2].text), r.body.messages[2].text);

  // pay
  r = await post('/api/members/m5/pay');
  const k2 = (await get('/api/members')).body.kpis;
  check('pay marks fee paid and updates KPIs', r.status === 200 && r.body.fee.code === 'paid' && r.body.fee.lastPaid === t && k2.feesOverdueCount === 1, JSON.stringify(r.body.fee));

  // reset
  r = await post('/api/members-demo/reset');
  const m4 = (await get('/api/members/m4')).body.member;
  const m5 = (await get('/api/members/m5')).body.member;
  const k3 = (await get('/api/members')).body.kpis;
  check('reset restores the seed', r.status === 200 && m4.goal.currentWeightKg === 74.8 && !m4.checkedInToday && m5.fee.status === 'overdue' && m5.reminders.length === 0 && k3.feesOverdueCount === 2, JSON.stringify({ w: m4.goal.currentWeightKg, f: m5.fee.status }));
}

// ---------- pages ----------
async function pageChecks() {
  console.log('\n-- pages --');
  for (const p of ['/owner', '/dashboard']) {
    const r = await page(p);
    check(`GET ${p} -> 200 HTML, demo label`, r.status === 200 && /text\/html/.test(r.type) && r.html.includes('Owner / trainer dashboard') && r.html.includes('Demo with fictional gym and fictional members. No real data.'), r.status);
  }
  let r = await page('/member/m1');
  check('GET /member/m1 -> 200 member view with demo label', r.status === 200 && r.html.includes('Member view') && /fictional members/i.test(r.html));
  r = await page('/member');
  check('GET /member (chooser) -> 200', r.status === 200 && r.html.includes('Member view'));
  r = await page('/member/m99');
  check('GET /member/m99 -> friendly 404 page', r.status === 404 && /text\/html/.test(r.type) && r.html.includes('Member not found') && /DEMO/.test(r.html), r.status);
  r = await page('/member/<script>');
  check('GET /member/<script> -> 404, id not echoed', r.status === 404 && !r.html.includes('<script>'), r.status);
  r = await page('/favicon.ico');
  check('GET /favicon.ico -> 200 SVG (no 404 in the console)', r.status === 200 && /image\/svg\+xml/.test(r.type) && r.html.includes('<svg'), `${r.status} ${r.type}`);
  r = await page('/owner.js');
  check('owner table: name button + "View" affordance', r.html.includes('class="linkish" data-open=') && r.html.includes('View ›'));
  r = await page('/');
  check('landing page links owner, member and member chat demos', r.html.includes('href="/owner"') && r.html.includes('href="/member') && r.html.includes('/whatsapp-demo?member='));
  r = await page('/whatsapp-demo');
  check('WhatsApp demo has "Chat as" selector + automated messages', r.status === 200 && r.html.includes('WhatsApp preview (demo)') && r.html.includes('Chat as') && r.html.includes('data-auto="weekly"'));
  const pub = (await Promise.all(['/owner', '/member/m2', '/'].map(page))).map((x) => x.html).join('');
  check('no testimonials / reviews / ratings on demo pages', !/\b(?:testimonials?|reviews?|ratings?)\b|★/i.test(pub));
}

// ---------- WhatsApp simulator: member mode ----------
async function chatChecks() {
  console.log('\n-- WhatsApp simulator: member mode --');
  await post('/api/members-demo/reset');
  const t = members.today();
  const fakeBefore = await fakeLast();
  const seedM2 = members.buildSeed(t)[1];
  const w = members.todaysWorkout(seedM2, t);

  let s = await sim('m2', { text: 'help' });
  check('help -> buttons message with 3 member buttons', s.status === 200 && s.messages[0].type === 'buttons' && s.messages[0].buttons.map((b) => b.id).join() === 'mb_workout,mb_diet,mb_progress' && s.text.includes('Priya'), JSON.stringify(s.body));
  s = await sim('m2', { text: "today's workout" });
  check("today's workout -> member's plan for today", s.status === 200 && s.text.includes(w.title) && (w.rest || s.text.includes(`${w.exercises[0].sets} x ${w.exercises[0].reps}`)), s.text);
  const s2 = await sim('m2', { text: 'aaj ka workout' });
  check('Hinglish "aaj ka workout" -> same plan, Hinglish reply', s2.text.includes(`Aapka aaj ka workout (${w.day}): ${w.title}`) && (w.rest || s2.text.includes(`${w.exercises[0].sets} x ${w.exercises[0].reps}`)) && !/[\u0900-\u097F]/.test(s2.text), s2.text);
  const s3 = await sim('m2', { text: 'आज का वर्कआउट' });
  check('Devanagari "आज का वर्कआउट" -> same plan, Devanagari reply', s3.text.includes('आज का वर्कआउट') && s3.text.includes(w.title), s3.text);
  s = await sim('m2', { text: 'my diet' });
  check('my diet -> kcal, macros, veg meals', s.text.includes('1600 kcal') && s.text.includes('Moong dal chilla') && /protein \d+ g/.test(s.text), s.text);
  s = await sim('m2', { text: 'khana kya hai' });
  check('Hinglish "khana" -> diet', s.text.includes('1600 kcal'), s.text);
  s = await sim('m2', { buttonId: 'mb_progress' });
  check('button tap "My progress" -> progress (72 -> 66.2 -> goal 62)', s.status === 200 && s.text.includes('66.2 kg') && s.text.includes('62 kg') && s.text.includes('58%'), s.text);
  s = await sim('m1', { text: 'log weight 78' }, '+91 90000 00005');
  check('headline: m1 "log weight 78" -> -1.6 kg vs last, 4 kg to go', s.text.includes('-1.6 kg vs last 79.6 kg') && s.text.includes('4 kg to go'), s.text);
  s = await sim('m3', { text: 'log weight 78' }, '+91 90000 00002');
  check('strength member drops 3 kg -> away-from-goal note + remaining', s.text.includes('78 kg') && s.text.includes('-3 kg') && s.text.includes('away from your goal direction') && s.text.includes('4 kg to go'), s.text);
  s = await sim('m3', { text: 'mera weight 78.5' }, '+91 90000 00002');
  check('Hinglish "mera weight 78.5" -> logged, delta +0.5', s.text.includes('78.5 kg') && s.text.includes('+0.5 kg'), s.text);
  s = await sim('m3', { text: 'weight 500 kg' }, '+91 90000 00002');
  check('weight out of range -> polite error', /between 20 and 300/.test(s.text), s.text);
  const m3 = (await get('/api/members/m3')).body.member;
  check('chat weight log visible in the API (shared store)', m3.goal.currentWeightKg === 78.5 && m3.weightHistory[m3.weightHistory.length - 1].kg === 78.5, m3.goal.currentWeightKg);
  s = await sim('m2', { text: 'check in' });
  check('check in -> recorded, 12-day streak', /Checked in/.test(s.text) && s.text.includes('12-day streak'), s.text);
  s = await sim('m2', { text: "I'm at the gym" });
  check('second check-in same day -> already checked in', /already checked in/i.test(s.text), s.text);
  check('chat check-in visible on the owner API', (await get('/api/members/m2')).body.member.checkedInToday === true);
  s = await sim('m2', { text: 'fees due?' });
  check('fees due? -> amount, due date, status', s.text.includes('₹8,400') && s.text.includes(members.fmtDate(members.addDays(t, 4))) && /due in 4 days/.test(s.text), s.text);
  s = await sim('m4', { text: 'kab due hai' }, '+91 90000 00003');
  check('Hinglish "kab due hai" -> overdue fee, in Hinglish', s.text.includes('₹1,800') && s.text.includes('6 din se overdue') && s.text.includes('Front desk pe'), s.text);
  s = await sim('m4', { text: 'फीस कब देनी है' }, '+91 90000 00003');
  check('Devanagari "फीस कब देनी है" -> overdue fee, in Devanagari', s.text.includes('₹1,800') && s.text.includes('6 दिन से बकाया'), s.text);
  s = await sim('m4', { text: 'mujhe motivation chahiye yaar' }, '+91 90000 00003');
  check('Hinglish unmatched -> Hinglish fallback + Hinglish buttons', s.messages[0].type === 'buttons' && /samajh nahi aaya/.test(s.text) && s.messages[0].buttons[0].title === 'Aaj ka workout', JSON.stringify(s.messages));
  s = await sim('m2', { text: 'my goal' });
  check('my goal -> goal weight + target date', s.text.includes('62 kg') && s.text.includes('4 sessions/week'), s.text);
  s = await sim('m1', { text: 'streak' }, '+91 90000 00004');
  check('m1 streak before check-in -> 13 days, last visit 1 day ago', /13 days/.test(s.text) && /1 day ago/.test(s.text) && /This month/.test(s.text), s.text);
  s = await sim('m1', { text: 'check in' }, '+91 90000 00004');
  check('headline: m1 "check in" -> 14-day streak', /Checked in/.test(s.text) && s.text.includes('14-day streak'), s.text);
  s = await sim('m2', { text: 'tell me a joke about cricket' });
  check('unmatched -> member help (not AI)', /didn't get that/.test(s.text) && s.messages[0].type === 'buttons', s.text);
  s = await sim('m99', { text: 'help' });
  check('unknown member in simulator -> 400', s.status === 400, s.status);

  const fakeAfter = await fakeLast();
  if (GEMINI_FAKE) {
    check('gemini-fake: fake AI was NOT called for member intents', fakeBefore === null && fakeAfter === null, JSON.stringify([fakeBefore, fakeAfter]).slice(0, 200));
  }

  console.log('\n-- WhatsApp simulator: default (receptionist) mode unchanged --');
  s = await sim('', { text: 'hi' }, '+91 90000 00009');
  check('no member: "hi" -> receptionist greeting buttons', s.status === 200 && s.messages[0].type === 'buttons' && s.messages[0].buttons[0].id === 'btn_trial', JSON.stringify(s.body).slice(0, 200));
  s = await sim('', { text: 'What are your timings?' }, '+91 90000 00009');
  if (GEMINI_FAKE) {
    check('no member: question goes to the AI provider (fake Gemini)', s.status === 200 && /fake Gemini/.test(s.text), s.text);
    const last = await fakeLast();
    check('gemini-fake: fake AI called in receptionist mode', last && last.receivedAt, JSON.stringify(last).slice(0, 120));
  } else {
    check('no member: mock receptionist answers timings', s.status === 200 && /5:30 AM/.test(s.text), s.text);
  }
  await post('/api/members-demo/reset');
  console.log(`(simulator calls used: ${simCalls})`);
}

(async () => {
  console.log(`Testing member-management demo on ${BASE}${GEMINI_FAKE ? ' (gemini-fake)' : ''}\n`);
  unitChecks();
  const health = await fetch(`${BASE}/health`).catch(() => null);
  if (!health) { console.log(`FAIL  server not reachable at ${BASE}`); process.exit(1); }
  await apiChecks();
  await pageChecks();
  await chatChecks();
  console.log(`\n${passes} passed, ${failures} failed`);
  console.log(failures ? `${failures} FAILED` : 'All member tests passed');
  process.exit(failures ? 1 : 0);
})().catch((err) => { console.error('FAIL  test run crashed:', err); process.exit(1); });
