// Deterministic member assistant for the WhatsApp demo: keyword matching (English, Hinglish, Devanagari)
// answered from lib/members.js, replying in the member's language. Plain code only - it runs BEFORE (and
// instead of) the AI provider, so it works the same with or without an AI key and never costs a model call.
const gym = require('../config/gym.json');
const members = require('./members');
const { normalize, pickLang, words } = require('./lang');

// Button titles per language (WhatsApp limit: 20 chars). Ids never change.
const BUTTON_TITLES = {
  en: { mb_workout: "Today's workout", mb_diet: 'My diet', mb_progress: 'My progress' },
  hinglish: { mb_workout: 'Aaj ka workout', mb_diet: 'Mera diet plan', mb_progress: 'Meri progress' },
  hi: { mb_workout: 'आज का वर्कआउट', mb_diet: 'मेरा डाइट प्लान', mb_progress: 'मेरी प्रोग्रेस' },
};
const buttonsFor = (lang) => Object.entries(BUTTON_TITLES[lang] || BUTTON_TITLES.en).map(([id, title]) => ({ id, title }));
const BUTTONS = buttonsFor('en');
const BUTTON_PROMPTS = { mb_workout: "today's workout", mb_diet: 'my diet', mb_progress: 'my progress' };

/** One string per language: L(lang, english, hinglish, devanagari). Kannada etc. fall back to English. */
const L = (lang, en, hg, hi) => (lang === 'hi' ? hi : lang === 'hinglish' ? hg : en);

const DAY_HI = { Monday: 'सोमवार', Tuesday: 'मंगलवार', Wednesday: 'बुधवार', Thursday: 'गुरुवार', Friday: 'शुक्रवार', Saturday: 'शनिवार', Sunday: 'रविवार' };
const GOAL_HI = { 'fat loss': 'फैट लॉस (वजन घटाना)', 'muscle gain': 'मसल गेन', strength: 'स्ट्रेंथ', 'general fitness': 'जनरल फिटनेस' };
const day = (lang, d) => (lang === 'hi' ? DAY_HI[d] || d : d);

// Matched against normalize(text): lowercase, no nukta (वज़न = वजन), chandrabindu = anusvara, digits 0-9.
const NUM = /\d{1,4}(?:\.\d{1,2})?/;
const WEIGHT_WORD = 'weight|wt|w8|vajan|vazan|wazan|wajan|wajn|vajn|वजन|वेट';
const WEIGHT_RE = words(WEIGHT_WORD);
const KG_RE = /\d\s*(?:kg|kgs|kilo|kilos|किलो)(?![\p{L}\p{M}])/u;
const INTENTS = [ // order matters: the first match wins
  ['weight', (s) => NUM.test(s) && (WEIGHT_RE.test(s) || KG_RE.test(s) || /^(?:log )?\d{1,3}(?:\.\d{1,2})?$/.test(s))],
  ['checkin', words([
    "check ?-?in|checkin|checking in|i'?m at (?:the )?gym|i am at (?:the )?gym|reached (?:the )?gym|i'?m here",
    'aa (?:gay[ai]|gya|gyi)|pahunch(?:a|i| gay[ai]| gya| gyi)|pohoch gay[ai]|pahuch gay[ai]',
    '(?:attendance|hazri|haziri|hajri|hazari|hajiri) (?:laga|lagao|lagado|laga do|lagaa do|mark|lga)',
    'चेक ?-?इन|आ (?:गया|गई|गयी)|पहुंच (?:गया|गई|गयी)|पहुंचा|पहुंची|हाजिरी लगा(?:ओ| दो| दीजिए|ना)?|अटेंडेंस लगा(?:ओ| दो)?',
  ].join('|'))],
  ['fee', words([
    'fees?|payment|pay|dues?|renew(?:al)?|paisa|paise|bill|bharni|bharna|bharu|jama karna|membership kab',
    'फीस|पेमेंट|भुगतान|शुल्क|पैसे|बकाया|रिन्यू',
  ].join('|'))],
  ['progress', words([
    'progress|progres|how am i doing|results?|kitna hua|kaisa chal\\w*|kam hu[ai]|kam hue|kam kiya|ghata(?:ya)?|ghat gaya|kitna (?:weight |wajan |vajan )?kam',
    'प्रोग्रेस|प्रगति|कितना कम|कम हुआ|कम किया|घटा(?:या)?|घट गया|नतीजा',
  ].join('|'))],
  ['goal', words('goal|target|lakshya|lakshay|laksh|लक्ष्य|गोल|टारगेट')],
  ['diet', words([
    'diet|deit|meals?|food|khana|khaana|khanna|nutrition|calories|kcal|protein|water|paani|pani|breakfast|lunch|dinner|nashta|khau|khaun|khaoon|khaun|khaye|khayen|khaun',
    'डाइट|डायट|खाना|भोजन|आहार|नाश्ता|खाऊं|खाएं|खाना क्या|प्रोटीन|पानी',
  ].join('|'))],
  ['workout', words([
    'workout|work out|wrkout|workot|exercises?|excercises?|exercise|training|routine|split|(?:leg|chest|back|arm|push|pull|rest) day|kasrat|vyayam|kya karna hai|kya karu|kya karun|gym (?:me|mein) kya',
    'वर्कआउट|वर्क आउट|एक्सरसाइज|व्यायाम|कसरत|ट्रेनिंग|क्या करना है|क्या करूं',
  ].join('|'))],
  ['attendance', words([
    'attendance|attendence|streak|visits?|kitni baar|kitne din|kitni bar|hazri|haziri|hajri|hazari|hajiri',
    'हाजिरी|उपस्थिति|अटेंडेंस|स्ट्रीक|कितने दिन|कितनी बार',
  ].join('|'))],
  ['weight', WEIGHT_RE], // weight question without a number: "mera weight kitna hai"
  ['thanks', /^(?:thanks?|thank you|thx|ty|ok|okay|okk|acha|accha|achha|theek hai|thik hai|shukriya|dhanyavad|dhanyawad|धन्यवाद|शुक्रिया|ठीक है|अच्छा|👍)(?: (?:ji|jee|bhai|sir|जी|भाई))?$/u],
  ['help', (s) => words('help|madad|menu|options|kya kya kar sakte|kya kar sakte|मदद|मेनू|सहायता|क्या क्या कर सकते').test(s)
    || /^(?:hi+|hello+|helo|hey+|hii|namaste|namaskar|namaskaar|pranam|pranaam|start|\?|नमस्ते|नमस्कार|प्रणाम|हाय|हेलो|हैलो)(?: (?:ji|jee|bhai|bhaiya|sir|जी|भाई|सर))?$/u.test(s)],
];

/** Intent name for a message, or null. Pure. */
function matchIntent(text) {
  const s = normalize(text);
  if (!s) return null;
  for (const [name, re] of INTENTS) if (typeof re === 'function' ? re(s) : re.test(s)) return name;
  return null;
}

/** First number in the text ("log weight 78.5 kg", "मेरा वजन ७८ है"), or null. */
function parseWeight(text) {
  const m = NUM.exec(normalize(text));
  return m ? Number(m[0]) : null;
}

const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
const signed = (n) => `${n > 0 ? '+' : ''}${n}`;
const date = members.fmtDate; // "13 Dec 2026" in every language (Latin digits + English month, kept consistent)

function helpText(m, lang) {
  const name = members.firstName(m);
  return L(lang, [
    `Hi ${name} 👋 I'm the ${gym.gym.name} member assistant (demo). You can ask:`,
    "- *today's workout* / aaj ka workout",
    '- *my diet* / khana',
    '- *my progress* / *my goal*',
    '- *log weight 72.5*',
    '- *check in* (when you reach the gym)',
    '- *attendance* / streak',
    '- *fees due?* / kab due hai',
  ], [
    `Namaste ${name} 👋 Main ${gym.gym.name} ka member assistant hoon (demo). Aap ye pooch sakte ho:`,
    '- *aaj ka workout*',
    '- *mera diet plan* / aaj kya khana hai',
    '- *meri progress* / *mera goal*',
    '- *weight 72.5* (naya wajan log karne ke liye)',
    '- *aaj aa gaya* / check in (gym pahunch kar)',
    '- *meri streak* / attendance dikhao',
    '- *fees kab due hai*',
  ], [
    `नमस्ते ${name} 👋 मैं ${gym.gym.name} का मेंबर असिस्टेंट हूँ (डेमो)। आप पूछ सकते हैं:`,
    '- *आज का वर्कआउट*',
    '- *मेरा डाइट प्लान*',
    '- *मेरी प्रोग्रेस* / *मेरा लक्ष्य*',
    '- *वजन 72.5* (नया वजन दर्ज करने के लिए)',
    '- *मैं जिम आ गया* (चेक-इन)',
    '- *मेरी हाज़िरी* / स्ट्रीक',
    '- *फीस कब देनी है*',
  ]).join('\n');
}

function fallbackText(m, lang) {
  const name = members.firstName(m);
  return L(lang,
    `Sorry ${name}, I didn't get that. I can help with your workout, diet, progress, weight, check-in, attendance and fees.\nReply *menu* to see everything.`,
    `Sorry ${name}, samajh nahi aaya 🙏 Main aapke workout, diet, progress, weight, check-in, attendance aur fees mein help kar sakta hoon.\nSab options ke liye *menu* likho ya neeche button dabao.`,
    `माफ़ कीजिए ${name}, समझ नहीं आया 🙏 मैं आपके वर्कआउट, डाइट, प्रोग्रेस, वजन, चेक-इन, हाज़िरी और फीस में मदद कर सकता हूँ।\nसब विकल्प देखने के लिए *मदद* लिखें या नीचे बटन दबाएँ।`);
}

function feeLabel(fs, lang) {
  if (lang === 'hinglish') return { paid: 'paid', 'due-soon': `${fs.days} din mein due`, 'due-today': 'aaj due hai', overdue: `${-fs.days} din se overdue` }[fs.code];
  if (lang === 'hi') return { paid: 'भुगतान हो चुका', 'due-soon': `${fs.days} दिन में देय`, 'due-today': 'आज देय', overdue: `${-fs.days} दिन से बकाया` }[fs.code];
  return fs.label.toLowerCase();
}

function etaText(m, t, lang) {
  const e = members.eta(m, t);
  if (lang !== 'hi' && lang !== 'hinglish') return e.text;
  const pb = members.goalProgress(m.goal).pastByKg;
  if (!e.remainingKg) {
    return pb >= 0.1
      ? L(lang, '', `Goal poora ho gaya - goal se ${pb} kg aage. Ab naya target set karte hain!`, `लक्ष्य पूरा हो गया - लक्ष्य से ${pb} kg आगे। अब नया लक्ष्य तय करें!`)
      : L(lang, '', 'Goal poora ho gaya - ab naya target set karte hain!', 'लक्ष्य पूरा हो गया - अब नया लक्ष्य तय करें!');
  }
  if (e.weeks === null) return L(lang, '', `${e.remainingKg} kg baaki. Target date ${date(m.goal.targetDate)}.`, `${e.remainingKg} kg बाकी। लक्ष्य तारीख ${date(m.goal.targetDate)}।`);
  return L(lang, '', `${e.remainingKg} kg baaki - abhi ki speed (${signed(e.ratePerWeek)} kg/hafta) se lagbhag ${e.weeks} hafte.`,
    `${e.remainingKg} kg बाकी - अभी की रफ़्तार (${signed(e.ratePerWeek)} kg/हफ़्ता) से लगभग ${e.weeks} हफ़्ते।`);
}

const exLines = (list) => list.map((e) => `- ${e.name}: ${e.sets} x ${e.reps}`);

const handlers = {
  help: (m, t, text, lang) => ({ text: helpText(m, lang), buttons: buttonsFor(lang) }),

  thanks(m, t, text, lang) {
    const name = members.firstName(m);
    return { text: L(lang, `You're welcome, ${name}! 💪 Anything else? Tap a button or reply *menu*.`,
      `Koi baat nahi, ${name}! 💪 Aur kuch? Neeche button dabao ya *menu* likho.`,
      `आपका स्वागत है, ${name}! 💪 और कुछ? नीचे बटन दबाएँ या *मदद* लिखें।`), buttons: buttonsFor(lang) };
  },

  workout(m, t, text, lang) {
    const w = members.todaysWorkout(m, t);
    if (w.rest) {
      const next = w.next ? ['', L(lang, `*Next: ${w.next.day} - ${w.next.title}*`, `*Agla workout: ${w.next.day} - ${w.next.title}*`, `*अगला: ${day(lang, w.next.day)} - ${w.next.title}*`), ...exLines(w.next.exercises)] : [];
      return { text: [
        L(lang, `*${w.day}: ${w.title}* 😌`, `*Aapka aaj ka workout (${w.day}): ${w.title}* 😌`, `*आज का वर्कआउट (${day(lang, w.day)}): ${w.title}* 😌`),
        L(lang, 'No gym session planned today - recover, stretch and get your steps in.', 'Aaj gym session nahi hai - aaram karo, stretching karo aur thoda walk kar lo.', 'आज जिम सेशन नहीं है - आराम करें, स्ट्रेचिंग करें और थोड़ा टहलें।'),
        ...next, '', L(lang, `Plan: ${m.workoutPlan.name}.`, `Plan: ${m.workoutPlan.name}.`, `प्लान: ${m.workoutPlan.name}।`),
      ].join('\n') };
    }
    return { text: [
      L(lang, `*Today's workout (${w.day}): ${w.title}*`, `*Aapka aaj ka workout (${w.day}): ${w.title}*`, `*आज का वर्कआउट (${day(lang, w.day)}): ${w.title}*`),
      ...exLines(w.exercises), '',
      L(lang, 'Reply *check in* when you reach the gym.', 'Gym pahunch ke *aa gaya* ya *check in* likh dena.', 'जिम पहुँचकर *आ गया* या *चेक इन* लिखें।'),
    ].join('\n') };
  },

  diet(m, t, text, lang) {
    const d = m.dietPlan;
    const veg = d.preference === 'Vegetarian';
    return { text: [
      L(lang, `*Your diet plan (${d.preference.toLowerCase()})*`, `*Aapka diet plan (${veg ? 'veg' : 'non-veg'})*`, `*आपका डाइट प्लान (${veg ? 'शाकाहारी' : 'मांसाहारी'})*`),
      L(lang, `Daily: *${d.kcal} kcal* - protein ${d.proteinG} g, carbs ${d.carbsG} g, fat ${d.fatG} g. Water: ${d.waterL} L.`,
        `Roz ka target: *${d.kcal} kcal* - protein ${d.proteinG} g, carbs ${d.carbsG} g, fat ${d.fatG} g. Paani: ${d.waterL} L.`,
        `रोज़ का लक्ष्य: *${d.kcal} kcal* - प्रोटीन ${d.proteinG} g, कार्ब्स ${d.carbsG} g, फैट ${d.fatG} g। पानी: ${d.waterL} L।`),
      ...d.meals.map((x) => `- *${x.name}* (${x.time}, ~${x.kcal} kcal): ${veg ? x.veg : x.nonVeg}`),
      '',
      `_${d.notes}_`,
    ].join('\n') };
  },

  progress(m, t, text, lang) {
    const g = m.goal;
    const first = m.weightHistory[0];
    const change = signed(Math.round((g.currentWeightKg - g.startWeightKg) * 10) / 10);
    const st = members.streak(m.attendance, t);
    const v = members.visitsThisMonth(m.attendance, t);
    const pct = members.progressPct(g);
    return { text: [
      L(lang, `*Your progress, ${members.firstName(m)}*`, `*Aapki progress, ${members.firstName(m)}*`, `*आपकी प्रोग्रेस, ${members.firstName(m)}*`),
      L(lang, `- Weight: ${g.startWeightKg} kg → *${g.currentWeightKg} kg* (goal ${g.goalWeightKg} kg)`, `- Weight: ${g.startWeightKg} kg → *${g.currentWeightKg} kg* (goal ${g.goalWeightKg} kg)`, `- वजन: ${g.startWeightKg} kg → *${g.currentWeightKg} kg* (लक्ष्य ${g.goalWeightKg} kg)`),
      L(lang, `- Change since ${date(first.date)}: ${change} kg`, `- ${date(first.date)} se ab tak: ${change} kg`, `- ${date(first.date)} से अब तक: ${change} kg`),
      L(lang, `- *${pct}%* of the way to your goal`, `- Goal ka *${pct}%* raasta poora`, `- लक्ष्य का *${pct}%* रास्ता पूरा`),
      `- ${etaText(m, t, lang)}`,
      L(lang, `- Streak: ${plural(st, 'day')}, ${plural(v, 'visit')} this month`, `- Streak: ${st} din, is mahine ${plural(v, 'visit')}`, `- स्ट्रीक: ${st} दिन, इस महीने ${v} बार आए`),
    ].join('\n') };
  },

  goal(m, t, text, lang) {
    const g = m.goal;
    const wk = members.visitsThisWeek(m.attendance, t);
    return { text: [
      L(lang, `*Your goal: ${g.type}*`, `*Aapka goal: ${g.type}*`, `*आपका लक्ष्य: ${GOAL_HI[g.type] || g.type}*`),
      L(lang, `- Goal weight: *${g.goalWeightKg} kg* (now ${g.currentWeightKg} kg)`, `- Goal weight: *${g.goalWeightKg} kg* (abhi ${g.currentWeightKg} kg)`, `- लक्ष्य वजन: *${g.goalWeightKg} kg* (अभी ${g.currentWeightKg} kg)`),
      L(lang, `- Target date: ${date(g.targetDate)}`, `- Target date: ${date(g.targetDate)}`, `- लक्ष्य तारीख: ${date(g.targetDate)}`),
      L(lang, `- Weekly target: ${g.weeklyTarget} (this week: ${wk})`, `- Weekly target: ${g.weeklySessions} sessions/hafta (is hafte: ${wk})`, `- हफ़्ते का लक्ष्य: ${g.weeklySessions} सेशन (इस हफ़्ते: ${wk})`),
      L(lang, `- Daily food target: ${m.dietPlan.kcal} kcal, ${m.dietPlan.proteinG} g protein`, `- Roz ka khana target: ${m.dietPlan.kcal} kcal, ${m.dietPlan.proteinG} g protein`, `- रोज़ का खाना लक्ष्य: ${m.dietPlan.kcal} kcal, ${m.dietPlan.proteinG} g प्रोटीन`),
    ].join('\n') };
  },

  attendance(m, t, text, lang) {
    const a = m.attendance;
    const ds = members.daysSinceLastVisit(a, t);
    const st = members.streak(a, t);
    const wk = members.visitsThisWeek(a, t);
    const mo = members.visitsThisMonth(a, t);
    const last = ds === null ? L(lang, 'none yet', 'abhi tak nahi', 'अभी तक नहीं') : ds === 0 ? L(lang, 'today ✅', 'aaj ✅', 'आज ✅')
      : L(lang, `${date(members.lastVisit(a))} (${plural(ds, 'day')} ago)`, `${date(members.lastVisit(a))} (${ds} din pehle)`, `${date(members.lastVisit(a))} (${ds} दिन पहले)`);
    return { text: [
      L(lang, '*Your attendance*', '*Aapki attendance*', '*आपकी हाज़िरी*'),
      L(lang, `- Current streak: *${plural(st, 'day')}*`, `- Abhi ki streak: *${st} din*`, `- मौजूदा स्ट्रीक: *${st} दिन*`),
      L(lang, `- This week: ${wk} (target ${m.goal.weeklyTarget})`, `- Is hafte: ${wk} (target ${m.goal.weeklySessions} sessions/hafta)`, `- इस हफ़्ते: ${wk} (लक्ष्य ${m.goal.weeklySessions} सेशन)`),
      L(lang, `- This month: ${plural(mo, 'visit')}`, `- Is mahine: ${plural(mo, 'visit')}`, `- इस महीने: ${mo} बार`),
      L(lang, `- Last visit: ${last}`, `- Last visit: ${last}`, `- आख़िरी विज़िट: ${last}`),
    ].join('\n') };
  },

  checkin(m, t, text, lang) {
    const r = members.checkIn(m, t);
    if (r.already) {
      return { text: L(lang, `You're already checked in for today ✅\nStreak: *${plural(r.streak, 'day')}*. Have a great session!`,
        `Aapka aaj ka check-in pehle hi ho chuka hai ✅\nStreak: *${r.streak} din*. Badhiya session ho!`,
        `आपका आज का चेक-इन पहले ही हो चुका है ✅\nस्ट्रीक: *${r.streak} दिन*। बढ़िया सेशन हो!`) };
    }
    const w = members.todaysWorkout(m, t);
    const name = members.firstName(m);
    return { text: L(lang, `Checked in ✅ Welcome, ${name}!\n🔥 *${r.streak}-day streak* (${plural(r.visitsThisMonth, 'visit')} this month)\nToday: *${w.title}*.`,
      `Check-in ho gaya ✅ Welcome, ${name}!\n🔥 *${r.streak} din ki streak* (is mahine ${plural(r.visitsThisMonth, 'visit')})\nAaj: *${w.title}*.`,
      `चेक-इन हो गया ✅ स्वागत है, ${name}!\n🔥 *${r.streak} दिन की स्ट्रीक* (इस महीने ${r.visitsThisMonth} बार)\nआज: *${w.title}*।`) };
  },

  fee(m, t, text, lang) {
    const fs = members.feeStatus(m.fee, t);
    const icon = fs.code === 'overdue' ? '⚠️' : fs.code === 'paid' ? '✅' : '⏰';
    const amt = members.fmtMoney(m.fee.amount);
    return { text: [
      L(lang, `*Membership fee* ${icon}`, `*Membership fees* ${icon}`, `*मेंबरशिप फीस* ${icon}`),
      L(lang, `- Plan: ${m.plan} - *${amt}*`, `- Plan: ${m.plan} - *${amt}*`, `- प्लान: ${m.plan} - *${amt}*`),
      L(lang, '- Next due: ', '- Agli due date: ', '- अगली देय तारीख: ') + `*${date(m.fee.dueDate)}* (${feeLabel(fs, lang)})`,
      L(lang, '- Last paid: ', '- Pichhli payment: ', '- पिछला भुगतान: ') + date(m.fee.lastPaid),
      fs.code === 'paid' ? '' : L(lang, 'Pay by UPI, card or cash at the front desk.', 'Front desk pe UPI, card ya cash se pay kar sakte ho.', 'फ्रंट डेस्क पर UPI, कार्ड या कैश से भुगतान करें।'),
    ].filter(Boolean).join('\n') };
  },

  weight(m, t, text, lang) {
    const raw = parseWeight(text);
    const g = m.goal;
    if (raw === null) {
      return { text: L(lang, `Your current weight is *${g.currentWeightKg} kg* (goal ${g.goalWeightKg} kg).\nTo log a new one, send e.g. *log weight 72.5*.`,
        `Aapka abhi ka weight *${g.currentWeightKg} kg* hai (goal ${g.goalWeightKg} kg).\nNaya weight log karna ho to bhejo, jaise *weight 72.5*.`,
        `आपका अभी का वजन *${g.currentWeightKg} kg* है (लक्ष्य ${g.goalWeightKg} kg)।\nनया वजन दर्ज करने के लिए भेजें, जैसे *वजन 72.5*।`) };
    }
    const kg = members.validWeight(raw);
    const MIN = members.WEIGHT_MIN; const MAX = members.WEIGHT_MAX;
    if (kg === null) {
      return { text: L(lang, `Hmm, ${raw} kg doesn't look right. Please send a weight between ${MIN} and ${MAX} kg, e.g. *log weight 72.5*.`,
        `Hmm, ${raw} kg sahi nahi lag raha. ${MIN} se ${MAX} kg ke beech weight bhejo, jaise *weight 72.5*.`,
        `हम्म, ${raw} kg सही नहीं लग रहा। ${MIN} से ${MAX} kg के बीच वजन भेजें, जैसे *वजन 72.5*।`) };
    }
    const r = members.logWeight(m, kg, t);
    const goal = g.goalWeightKg;
    let status;
    if (r.reached) {
      status = r.pastByKg >= 0.1
        ? L(lang, `Goal reached - past your goal by ${r.pastByKg} kg 🎉`, `Goal poora - goal se ${r.pastByKg} kg aage 🎉`, `लक्ष्य पूरा - लक्ष्य से ${r.pastByKg} kg आगे 🎉`)
        : L(lang, `Goal reached - you're at ${goal} kg 🎉`, `Goal poora - aap ${goal} kg pe ho 🎉`, `लक्ष्य पूरा - आप ${goal} kg पर हैं 🎉`);
    } else if (r.awayFromGoal) {
      const off = Math.abs(r.deltaKg);
      status = L(lang, `${off} kg away from your goal direction - no stress, let's look at diet + workouts. ${r.remainingKg} kg to go to ${goal} kg.`,
        `Goal ki ulti direction mein ${off} kg - tension mat lo, diet + workout dekh lete hain. ${goal} kg tak ${r.remainingKg} kg baaki.`,
        `लक्ष्य की उल्टी दिशा में ${off} kg - चिंता न करें, डाइट + वर्कआउट देख लेते हैं। ${goal} kg तक ${r.remainingKg} kg बाकी।`);
    } else {
      status = L(lang, `${r.remainingKg} kg to go to your goal of ${goal} kg - ${r.progressPct}% there.`,
        `${goal} kg ke goal tak ${r.remainingKg} kg baaki - ${r.progressPct}% ho gaya.`,
        `${goal} kg के लक्ष्य तक ${r.remainingKg} kg बाकी - ${r.progressPct}% पूरा।`);
    }
    return { text: [
      L(lang, `Logged *${r.kg} kg* ✅ (${signed(r.deltaKg)} kg vs last ${r.previousKg} kg)`, `*${r.kg} kg* log ho gaya ✅ (pichhle ${r.previousKg} kg se ${signed(r.deltaKg)} kg)`, `*${r.kg} kg* दर्ज हो गया ✅ (पिछले ${r.previousKg} kg से ${signed(r.deltaKg)} kg)`),
      status,
      ...(r.bigChange ? [L(lang, "That's a big change - double-check the scale?", 'Ye bada change hai - scale ek baar check kar lo?', 'यह बड़ा बदलाव है - एक बार वजन मशीन दोबारा जाँच लें?')] : []),
    ].join('\n') };
  },
};

// Last reply language per member object. A WeakMap: never serialised with the member, and "Reset demo
// data" (members.reset() builds new objects) starts every member fresh in English.
const lastLang = new WeakMap();
const langOf = (m) => lastLang.get(m) || 'en';

/**
 * Reply for a member message: { intent, lang, text, buttons? }. Never returns null - unmatched messages get
 * the member help menu (we deliberately do not fall through to the AI receptionist in member mode).
 * opts.button: the text is a button's canned (English) prompt, so keep the member's last language.
 */
function reply(m, text, t = members.today(), { button = false } = {}) {
  const prev = langOf(m);
  const lang = button ? prev : pickLang(text, prev);
  lastLang.set(m, lang);
  const intent = matchIntent(text);
  if (!intent) return { intent: null, lang, text: fallbackText(m, lang), buttons: buttonsFor(lang) };
  return { intent, lang, ...handlers[intent](m, t, text, lang) };
}

module.exports = { matchIntent, parseWeight, reply, langOf, buttonsFor, BUTTONS, BUTTON_PROMPTS, BUTTON_TITLES };
