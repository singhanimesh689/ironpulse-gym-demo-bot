// Deterministic member assistant for the WhatsApp demo: keyword/Hinglish intent matching answered from
// lib/members.js. Plain code only - it runs BEFORE (and instead of) the AI provider, so it works the same
// with or without an AI key and never costs a model call.
const gym = require('../config/gym.json');
const members = require('./members');

const BUTTONS = [
  { id: 'mb_workout', title: "Today's workout" },
  { id: 'mb_diet', title: 'My diet' },
  { id: 'mb_progress', title: 'My progress' },
];
const BUTTON_PROMPTS = { mb_workout: "today's workout", mb_diet: 'my diet', mb_progress: 'my progress' };

// Order matters: the first match wins (e.g. "log weight 78" before "progress", "diet" before "workout").
const INTENTS = [
  ['weight', /\b(?:weight|wt|vajan|vazan|wazan)\b|^\s*(?:log\s+)?\d{1,3}(?:\.\d{1,2})?\s*(?:kg|kgs|kilo)\s*$/i],
  ['checkin', /\b(?:check[\s-]?in|checking in|i['’]?m at (?:the )?gym|i am at (?:the )?gym|reached (?:the )?gym|gym (?:aa gay[ai]|pahunch gay[ai]|pahuncha|pahunchi)|pahunch gay[ai])\b/i],
  ['fee', /\b(?:fees?|payment|pay|dues?|renew(?:al)?|paisa|paise|bill)\b/i],
  ['diet', /\b(?:diet|meals?|food|khana|khaana|nutrition|calories|kcal|protein|breakfast|lunch|dinner|nashta|khau|khaun)\b/i],
  ['workout', /\b(?:workout|work out|exercises?|training|routine|split|kasrat|vyayam)\b/i],
  ['progress', /\b(?:progress|how am i doing|results?|kitna hua|kaisa chal)\b/i],
  ['goal', /\b(?:goal|target|lakshya)\b/i],
  ['attendance', /\b(?:attendance|streak|visits?|kitni baar|kitne din)\b/i],
  ['help', /^\s*(?:help|menu|options|hi+|hello+|hey+|namaste|start|\?)\s*[!.?]*\s*$/i],
];

/** Intent name for a message, or null. Pure. */
function matchIntent(text) {
  const s = String(text || '').trim();
  if (!s) return null;
  for (const [name, re] of INTENTS) if (re.test(s)) return name;
  return null;
}

/** First number in the text (for "log weight 78.5 kg" / "mera weight 78"), or null. */
function parseWeight(text) {
  const m = /(\d{1,4}(?:\.\d{1,2})?)/.exec(String(text || ''));
  return m ? Number(m[1]) : null;
}

const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
const signed = (n) => `${n > 0 ? '+' : ''}${n}`;

function helpText(m) {
  return [
    `Hi ${members.firstName(m)} 👋 I'm the ${gym.gym.name} member assistant (demo). You can ask:`,
    "- *today's workout* / aaj ka workout",
    '- *my diet* / khana',
    '- *my progress* / *my goal*',
    '- *log weight 72.5*',
    '- *check in* (when you reach the gym)',
    '- *attendance* / streak',
    '- *fees due?* / kab due hai',
  ].join('\n');
}

const handlers = {
  help: (m) => ({ text: helpText(m), buttons: BUTTONS }),

  workout(m, t) {
    const w = members.todaysWorkout(m, t);
    if (w.rest) {
      const next = w.next ? ['', `*Next: ${w.next.day} - ${w.next.title}*`, ...w.next.exercises.map((e) => `- ${e.name}: ${e.sets} x ${e.reps}`)] : [];
      return { text: [`*${w.day}: ${w.title}* 😌`, 'No gym session planned today - recover, stretch and get your steps in.', ...next, '', `Plan: ${m.workoutPlan.name}.`].join('\n') };
    }
    return { text: [`*Today's workout (${w.day}): ${w.title}*`, ...w.exercises.map((e) => `- ${e.name}: ${e.sets} x ${e.reps}`), '', 'Reply *check in* when you reach the gym.'].join('\n') };
  },

  diet(m) {
    const d = m.dietPlan;
    const veg = d.preference === 'Vegetarian';
    return { text: [
      `*Your diet plan (${d.preference.toLowerCase()})*`,
      `Daily: *${d.kcal} kcal* - protein ${d.proteinG} g, carbs ${d.carbsG} g, fat ${d.fatG} g. Water: ${d.waterL} L.`,
      ...d.meals.map((x) => `- *${x.name}* (${x.time}, ~${x.kcal} kcal): ${veg ? x.veg : x.nonVeg}`),
      '',
      `_${d.notes}_`,
    ].join('\n') };
  },

  progress(m, t) {
    const g = m.goal;
    const e = members.eta(m, t);
    const hist = m.weightHistory;
    const first = hist[0];
    return { text: [
      `*Your progress, ${members.firstName(m)}*`,
      `- Weight: ${g.startWeightKg} kg → *${g.currentWeightKg} kg* (goal ${g.goalWeightKg} kg)`,
      `- Change since ${members.fmtDate(first.date)}: ${signed(Math.round((g.currentWeightKg - g.startWeightKg) * 10) / 10)} kg`,
      `- *${members.progressPct(g)}%* of the way to your goal`,
      `- ${e.text}`,
      `- Streak: ${plural(members.streak(m.attendance, t), 'day')}, ${plural(members.visitsThisMonth(m.attendance, t), 'visit')} this month`,
    ].join('\n') };
  },

  goal(m, t) {
    const g = m.goal;
    return { text: [
      `*Your goal: ${g.type}*`,
      `- Goal weight: *${g.goalWeightKg} kg* (now ${g.currentWeightKg} kg)`,
      `- Target date: ${members.fmtDate(g.targetDate)}`,
      `- Weekly target: ${g.weeklyTarget} (this week: ${members.visitsThisWeek(m.attendance, t)})`,
      `- Daily food target: ${m.dietPlan.kcal} kcal, ${m.dietPlan.proteinG} g protein`,
    ].join('\n') };
  },

  attendance(m, t) {
    const a = m.attendance;
    const ds = members.daysSinceLastVisit(a, t);
    return { text: [
      '*Your attendance*',
      `- Current streak: *${plural(members.streak(a, t), 'day')}*`,
      `- This week: ${members.visitsThisWeek(a, t)} (target ${m.goal.weeklyTarget})`,
      `- This month: ${plural(members.visitsThisMonth(a, t), 'visit')}`,
      `- Last visit: ${ds === null ? 'none yet' : ds === 0 ? 'today ✅' : `${members.fmtDate(members.lastVisit(a))} (${plural(ds, 'day')} ago)`}`,
    ].join('\n') };
  },

  checkin(m, t) {
    const r = members.checkIn(m, t);
    if (r.already) return { text: `You're already checked in for today ✅\nStreak: *${plural(r.streak, 'day')}*. Have a great session!` };
    const w = members.todaysWorkout(m, t);
    return { text: `Checked in ✅ Welcome, ${members.firstName(m)}!\nStreak: *${plural(r.streak, 'day')}* 🔥 (${plural(r.visitsThisMonth, 'visit')} this month)\nToday: *${w.title}*.` };
  },

  fee(m, t) {
    const fs = members.feeStatus(m.fee, t);
    const icon = fs.code === 'overdue' ? '⚠️' : fs.code === 'paid' ? '✅' : '⏰';
    return { text: [
      `*Membership fee* ${icon}`,
      `- Plan: ${m.plan} - *${members.fmtMoney(m.fee.amount)}*`,
      `- Next due: *${members.fmtDate(m.fee.dueDate)}* (${fs.label.toLowerCase()})`,
      `- Last paid: ${members.fmtDate(m.fee.lastPaid)}`,
      fs.code === 'paid' ? '' : 'Pay by UPI, card or cash at the front desk.',
    ].filter(Boolean).join('\n') };
  },

  weight(m, t, text) {
    const raw = parseWeight(text);
    if (raw === null) return { text: `Your current weight is *${m.goal.currentWeightKg} kg* (goal ${m.goal.goalWeightKg} kg).\nTo log a new one, send e.g. *log weight 72.5*.` };
    const kg = members.validWeight(raw);
    if (kg === null) return { text: `Hmm, ${raw} kg doesn't look right. Please send a weight between ${members.WEIGHT_MIN} and ${members.WEIGHT_MAX} kg, e.g. *log weight 72.5*.` };
    const r = members.logWeight(m, kg, t);
    const goal = m.goal.goalWeightKg;
    let status;
    if (r.reached) status = r.pastByKg >= 0.1 ? `Goal reached - past your goal by ${r.pastByKg} kg 🎉` : `Goal reached - you're at ${goal} kg 🎉`;
    else if (r.awayFromGoal) status = `${Math.abs(r.deltaKg)} kg away from your goal direction - no stress, let's look at diet + workouts. ${r.remainingKg} kg to go to ${goal} kg.`;
    else status = `${r.remainingKg} kg to go to your goal of ${goal} kg - ${r.progressPct}% there.`;
    return { text: [
      `Logged *${r.kg} kg* ✅ (${signed(r.deltaKg)} kg vs last ${r.previousKg} kg)`,
      status,
      ...(r.bigChange ? ["That's a big change - double-check the scale?"] : []),
    ].join('\n') };
  },
};

/**
 * Reply for a member message: { intent, text, buttons? }. Never returns null - unmatched messages get
 * the member help menu (we deliberately do not fall through to the AI receptionist in member mode).
 */
function reply(m, text, t = members.today()) {
  const intent = matchIntent(text);
  if (!intent) {
    return { intent: null, text: `Sorry ${members.firstName(m)}, I didn't get that. I can help with your workout, diet, progress, weight, check-in, attendance and fees.\nReply *menu* to see everything.`, buttons: BUTTONS };
  }
  return { intent, ...handlers[intent](m, t, text) };
}

module.exports = { matchIntent, parseWeight, reply, BUTTONS, BUTTON_PROMPTS };
