// Member-management demo: FICTIONAL members kept in memory (diet, workouts, attendance, fees, weight).
// Seeded relative to today at startup (and on reset), so the demo never goes stale. Nothing here is
// persisted or sent anywhere. Dates are 'YYYY-MM-DD' strings in Indian time (the demo gym is in Bangalore).
const gym = require('../config/gym.json');
const seed = require('./members-seed');

const DAY_MS = 86400000;
const IST_OFFSET_MS = 5.5 * 3600000;
const MAX_HISTORY = 60;
const MAX_REMINDERS = 20;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
const REMINDER_TYPES = ['fee', 'missed', 'weekly'];
const WEIGHT_MIN = 20;
const WEIGHT_MAX = 300;

// ---------- date helpers (pure) ----------
const today = (now = Date.now()) => new Date(now + IST_OFFSET_MS).toISOString().slice(0, 10);
const toTime = (s) => Date.parse(`${s}T00:00:00Z`);
const addDays = (s, n) => new Date(toTime(s) + n * DAY_MS).toISOString().slice(0, 10);
/** Whole days from a to b (b - a). */
const diffDays = (a, b) => Math.round((toTime(b) - toTime(a)) / DAY_MS);
function addMonths(s, n) {
  const d = new Date(toTime(s));
  d.setUTCMonth(d.getUTCMonth() + n);
  return d.toISOString().slice(0, 10);
}
/** 0 = Monday ... 6 = Sunday */
const weekdayIndex = (s) => (new Date(toTime(s)).getUTCDay() + 6) % 7;
const fmtDate = (s) => { const [y, m, d] = s.split('-').map(Number); return `${d} ${MONTHS[m - 1]} ${y}`; };
const fmtMoney = (n) => `${gym.currencySymbol}${Number(n).toLocaleString('en-IN')}`;
const round1 = (n) => Math.round(n * 10) / 10;
const firstName = (m) => m.name.split(' ')[0];

// ---------- computed helpers (pure: they take the data + today) ----------
/** Consecutive visit days ending today, or ending yesterday if not checked in yet today. */
function streak(dates, t) {
  const set = new Set(dates);
  let day = set.has(t) ? t : addDays(t, -1);
  let n = 0;
  while (set.has(day)) { n++; day = addDays(day, -1); }
  return n;
}
function lastVisit(dates) {
  return dates.length ? dates.reduce((a, b) => (a > b ? a : b)) : null;
}
/** null when the member never visited. */
function daysSinceLastVisit(dates, t) {
  const last = lastVisit(dates);
  return last ? diffDays(last, t) : null;
}
const visitsSince = (dates, from, t) => dates.filter((d) => d >= from && d <= t).length;
const visitsThisWeek = (dates, t) => visitsSince(dates, addDays(t, -weekdayIndex(t)), t); // week starts Monday
const visitsThisMonth = (dates, t) => visitsSince(dates, `${t.slice(0, 8)}01`, t);
const visitsLastNDays = (dates, t, n) => visitsSince(dates, addDays(t, -(n - 1)), t);
/** Booleans for the last n days, oldest first (for dot strips / calendars). */
function lastNDays(dates, t, n) {
  const set = new Set(dates);
  return Array.from({ length: n }, (_, i) => { const date = addDays(t, i - (n - 1)); return { date, visited: set.has(date) }; });
}

/** Fee status: paid (due in > 7 days), due-soon (1-7), due-today, overdue (N days). */
function feeStatus(fee, t) {
  const days = diffDays(t, fee.dueDate);
  if (days > 7) return { code: 'paid', label: 'Paid', days };
  if (days > 0) return { code: 'due-soon', label: `Due in ${days} day${days === 1 ? '' : 's'}`, days };
  if (days === 0) return { code: 'due-today', label: 'Due today', days };
  return { code: 'overdue', label: `Overdue by ${-days} day${days === -1 ? '' : 's'}`, days };
}

/** -1 = goal is a LOWER weight (fat loss), +1 = HIGHER (muscle gain), 0 = maintain. Other types: goal vs start. */
function goalDirection(goal) {
  if (goal.type === 'fat loss') return -1;
  if (goal.type === 'muscle gain') return 1;
  return Math.sign(goal.goalWeightKg - goal.startWeightKg);
}

/**
 * Direction-aware position of weight `kg` (default: current) relative to the goal.
 * toGoKg > 0 while not reached; reached = at or past the goal in the goal's direction; pct is 100 only when reached.
 */
function goalProgress(goal, kg = goal.currentWeightKg) {
  const dir = goalDirection(goal);
  if (!dir) {
    const off = round1(Math.abs(goal.goalWeightKg - kg));
    return { direction: 0, reached: off <= 0.5, toGoKg: off <= 0.5 ? 0 : off, pastByKg: 0, pct: off <= 0.5 ? 100 : 0 };
  }
  const toGo = round1((goal.goalWeightKg - kg) * dir); // <= 0 means at or past the goal
  if (toGo <= 0) return { direction: dir, reached: true, toGoKg: 0, pastByKg: round1(-toGo), pct: 100 };
  const total = (goal.goalWeightKg - goal.startWeightKg) * dir;
  const done = (kg - goal.startWeightKg) * dir;
  const pct = total > 0 ? Math.max(0, Math.min(99, Math.round((done / total) * 100))) : 0;
  return { direction: dir, reached: false, toGoKg: toGo, pastByKg: 0, pct };
}
const progressPct = (goal) => goalProgress(goal).pct;

/** Weekly rate from the last 4 weeks of weigh-ins and a rough ETA to the goal. */
function eta(member, t) {
  const g = member.goal;
  const gp = goalProgress(g);
  if (gp.reached) {
    return { remainingKg: 0, ratePerWeek: 0, weeks: 0, text: gp.pastByKg >= 0.1 ? `Goal reached - past your goal by ${gp.pastByKg} kg. Time to set a new target!` : 'Goal reached - time to set a new target!' };
  }
  const remaining = gp.toGoKg;
  const hist = member.weightHistory;
  const last = hist[hist.length - 1];
  const ref = hist.filter((h) => diffDays(h.date, last.date) >= 21).pop() || hist[0];
  const weeks = diffDays(ref.date, last.date) / 7;
  const rate = weeks > 0 ? round1((last.kg - ref.kg) / weeks) : 0;
  const base = { remainingKg: remaining, ratePerWeek: rate };
  if (!gp.direction || rate * gp.direction <= 0) { // flat, maintaining, or moving away from the goal
    return { ...base, weeks: null, text: `${remaining} kg to go. Target date ${fmtDate(g.targetDate)}.` };
  }
  const w = Math.ceil(remaining / Math.abs(rate));
  return { ...base, weeks: w, text: `${remaining} kg to go - about ${w} week${w === 1 ? '' : 's'} at the current pace (${rate > 0 ? '+' : ''}${rate} kg/week).` };
}

/** Today's session; on a rest day also `next` = the next training day with its first 3 exercises. */
function todaysWorkout(member, t) {
  const week = member.workoutPlan.week;
  const i = weekdayIndex(t);
  const d = week[i];
  const out = { day: DAYS[i], title: d.title, rest: !d.exercises.length, exercises: d.exercises };
  for (let k = 1; out.rest && k < 7; k++) {
    const n = week[(i + k) % 7];
    if (n.exercises.length) { out.next = { day: DAYS[(i + k) % 7], title: n.title, exercises: n.exercises.slice(0, 3), inDays: k }; break; }
  }
  return out;
}

// ---------- seed ----------
function buildMember(spec, t) {
  const plan = gym.plans.find((p) => p.name === spec.plan) || gym.plans[0];
  const joinDate = addDays(t, -spec.joinedDaysAgo);

  // Attendance over the last ~60 days (never before joining).
  const a = spec.attendance;
  const days = new Set();
  const from = Math.min(60, spec.joinedDaysAgo);
  const streakEnd = a.streakEndsYesterday ? 1 : 0;
  for (let ago = from; ago >= 0; ago--) {
    const date = addDays(t, -ago);
    if (a.lastVisit !== undefined && ago < a.lastVisit) continue; // lapsed: nothing after the last visit
    if (a.streak && ago < streakEnd) continue; // streak ends yesterday: not checked in yet today
    const inStreak = a.streak && ago >= streakEnd && ago < streakEnd + a.streak;
    const gapBeforeStreak = a.streak && ago === streakEnd + a.streak; // keeps the streak length exact
    if (inStreak || (!gapBeforeStreak && a.pattern[weekdayIndex(date)] === '1')) days.add(date);
  }
  if (a.lastVisit !== undefined) days.add(addDays(t, -a.lastVisit));
  for (const ago of a.visits || []) days.add(addDays(t, -ago));

  // Weekly weigh-ins from start to current, with a fixed wobble; the newest is 1-3 days old.
  const g = spec.goal;
  const n = spec.weighIns;
  const newest = Math.min(spec.joinedDaysAgo, 2);
  const weightHistory = Array.from({ length: n }, (_, i) => {
    const frac = n > 1 ? i / (n - 1) : 1;
    const wobble = i === 0 || i === n - 1 ? 0 : seed.WOBBLE[i % seed.WOBBLE.length] * (g.current >= g.start ? 0.6 : 1);
    return { date: addDays(t, -(newest + 7 * (n - 1 - i))), kg: round1(n > 1 ? g.start + (g.current - g.start) * frac + wobble : g.current) };
  });

  // Diet: kcal per member, macros from the goal's split, meals from the goal's menu.
  const G = seed.GOALS[g.type];
  const [pPct, cPct, fPct] = G.split;
  const macro = (kcal) => ({ kcal: Math.round(kcal), proteinG: Math.round((kcal * pPct) / 400), carbsG: Math.round((kcal * cPct) / 400), fatG: Math.round((kcal * fPct) / 900) });
  const dietPlan = {
    ...macro(spec.kcal),
    preference: spec.diet === 'veg' ? 'Vegetarian' : 'Non-vegetarian',
    waterL: Math.min(4, Math.max(2.5, round1(g.current * 0.04))),
    meals: seed.MENUS[G.menu].map((m) => ({ name: m.name, time: m.time, veg: m.veg, nonVeg: m.nonVeg, ...macro(spec.kcal * m.share) })),
    notes: G.note,
  };

  const W = seed.WORKOUTS[spec.workout];
  return {
    id: spec.id,
    name: spec.name,
    plan: plan.name,
    joinDate,
    fee: { amount: plan.price, dueDate: addDays(t, spec.feeDueInDays), lastPaid: addDays(t, -spec.lastPaidDaysAgo) },
    attendance: [...days].sort(),
    goal: {
      type: g.type, startWeightKg: g.start, currentWeightKg: g.current, goalWeightKg: g.goal,
      targetDate: addDays(t, g.targetInDays), weeklyTarget: `${g.weeklyTarget} sessions/week`, weeklySessions: g.weeklyTarget,
    },
    weightHistory,
    measurements: Object.fromEntries(Object.entries(spec.measurements).map(([k, [start, now]]) => [k, { startCm: start, nowCm: now }])),
    workoutPlan: { name: W.name, week: W.week.map((d, i) => ({ day: DAYS[i], title: d.title, exercises: d.exercises.map(([name, sets, reps]) => ({ name, sets, reps })) })) },
    dietPlan,
    reminders: [], // simulated reminders "sent" from the owner dashboard (nothing is actually sent)
  };
}

function buildSeed(t = today()) {
  return seed.MEMBERS.map((s) => buildMember(s, t));
}

let members = buildSeed();
/** Restore the seed (fresh, relative to today). */
function reset() { members = buildSeed(); }

// ---------- reads ----------
const ID_RE = /^m\d{1,3}$/;
/** Member by id, or null for anything unknown/malformed. */
function get(id) {
  return typeof id === 'string' && ID_RE.test(id) ? members.find((m) => m.id === id) || null : null;
}
const list = () => members;

function summary(m, t = today()) {
  const d = m.attendance;
  const fs = feeStatus(m.fee, t);
  const gp = goalProgress(m.goal);
  return {
    id: m.id, name: m.name, firstName: firstName(m), plan: m.plan, goalType: m.goal.type, weeklyTarget: m.goal.weeklyTarget,
    joinDate: m.joinDate, lastVisit: lastVisit(d), daysSinceLastVisit: daysSinceLastVisit(d, t), streak: streak(d, t),
    checkedInToday: d.includes(t), visitsThisWeek: visitsThisWeek(d, t), visitsThisMonth: visitsThisMonth(d, t), visitsLast30: visitsLastNDays(d, t, 30),
    last14: lastNDays(d, t, 14),
    fee: { ...m.fee, status: fs.code, label: fs.label, days: fs.days },
    weight: { startKg: m.goal.startWeightKg, currentKg: m.goal.currentWeightKg, goalKg: m.goal.goalWeightKg, progressPct: gp.pct, reached: gp.reached, toGoKg: gp.toGoKg, pastByKg: gp.pastByKg },
  };
}

function detail(m, t = today()) {
  return {
    ...summary(m, t),
    goal: m.goal, eta: eta(m, t), weightHistory: m.weightHistory, measurements: m.measurements,
    workoutPlan: m.workoutPlan, todaysWorkout: todaysWorkout(m, t), dietPlan: m.dietPlan,
    last30: lastNDays(m.attendance, t, 30), reminders: m.reminders,
  };
}

function kpis(t = today()) {
  const s = members.map((m) => summary(m, t));
  const overdue = s.filter((x) => x.fee.status === 'overdue');
  const visits28 = members.reduce((n, m) => n + visitsLastNDays(m.attendance, t, 28), 0);
  return {
    activeMembers: s.length,
    checkedInToday: s.filter((x) => x.checkedInToday).length,
    feesOverdueCount: overdue.length,
    feesOverdueAmount: overdue.reduce((n, x) => n + x.fee.amount, 0),
    feesDueSoonCount: s.filter((x) => x.fee.status === 'due-soon' || x.fee.status === 'due-today').length,
    inactive7: s.filter((x) => x.daysSinceLastVisit === null || x.daysSinceLastVisit >= 7).length,
    avgVisitsPerWeek: s.length ? round1(visits28 / 4 / s.length) : 0,
  };
}

// ---------- actions ----------
/** Record today's visit. Idempotent per day. */
function checkIn(m, t = today()) {
  const already = m.attendance.includes(t);
  if (!already) m.attendance.push(t);
  return { already, date: t, streak: streak(m.attendance, t), visitsThisMonth: visitsThisMonth(m.attendance, t) };
}

/** Parse + range-check a weight. Returns a number rounded to 0.1, or null. */
function validWeight(kg) {
  const n = typeof kg === 'number' ? kg : typeof kg === 'string' && /^\s*\d{1,3}(\.\d{1,2})?\s*$/.test(kg) ? Number(kg) : NaN;
  return Number.isFinite(n) && n >= WEIGHT_MIN && n <= WEIGHT_MAX ? round1(n) : null;
}

/** Log a weigh-in (replaces today's entry if there is one). Caller validates kg with validWeight(). */
function logWeight(m, kg, t = today()) {
  const prev = m.goal.currentWeightKg;
  const last = m.weightHistory[m.weightHistory.length - 1];
  if (last && last.date === t) last.kg = kg;
  else m.weightHistory.push({ date: t, kg });
  if (m.weightHistory.length > MAX_HISTORY) m.weightHistory.splice(0, m.weightHistory.length - MAX_HISTORY);
  m.goal.currentWeightKg = kg;
  const gp = goalProgress(m.goal);
  const deltaKg = round1(kg - prev);
  return {
    kg, previousKg: prev, deltaKg, remainingKg: gp.toGoKg, progressPct: gp.pct, reached: gp.reached, pastByKg: gp.pastByKg,
    awayFromGoal: !gp.reached && gp.direction * deltaKg < 0, // moved the wrong way since the last weigh-in
    bigChange: Math.abs(deltaKg) > 4,
  };
}

/** Demo "payment": next due date moves one plan period forward from the old due date (or today if later). */
function markPaid(m, t = today()) {
  const plan = gym.plans.find((p) => p.name === m.plan) || { durationMonths: 1 };
  const base = m.fee.dueDate > t ? m.fee.dueDate : t;
  m.fee.dueDate = addMonths(base, plan.durationMonths);
  m.fee.lastPaid = t;
  return { ...m.fee, ...feeStatus(m.fee, t) };
}

// ---------- automated messages (WhatsApp formatting; previews only - nothing is sent) ----------
function messageText(m, type, t = today()) {
  const name = firstName(m);
  const fs = feeStatus(m.fee, t);
  if (type === 'fee') {
    const when = fs.code === 'overdue' ? `was due on *${fmtDate(m.fee.dueDate)}* (${fs.label.toLowerCase()})`
      : fs.code === 'due-today' ? `is due *today* (${fmtDate(m.fee.dueDate)})`
        : `is due on *${fmtDate(m.fee.dueDate)}*`;
    return `Hi ${name} 👋 A friendly reminder from ${gym.gym.name}: your *${m.plan}* membership fee of *${fmtMoney(m.fee.amount)}* ${when}.\n\nYou can pay by UPI, card or cash at the front desk. Reply *fee* to see the details. Thank you!`;
  }
  if (type === 'missed') {
    const ds = daysSinceLastVisit(m.attendance, t);
    const gap = ds === null ? "We haven't seen you at the gym yet" : ds === 0 ? 'Great to see you today' : `It's been *${ds} day${ds === 1 ? '' : 's'}* since your last workout`;
    const w = todaysWorkout(m, t);
    return `Hi ${name}, we miss you at ${gym.gym.name}! ${gap}.\n\nToday's plan: *${w.title}*${w.rest ? ' - a good day for a walk' : ` (${w.exercises.length} exercises)`}. Even 30 minutes counts 💪\n\nReply *check in* when you reach the gym, or *workout* to see today's exercises.`;
  }
  // weekly progress summary
  const hist = m.weightHistory;
  const now = hist[hist.length - 1];
  const weekAgo = hist.filter((h) => diffDays(h.date, now.date) >= 6).pop();
  const delta = weekAgo ? round1(now.kg - weekAgo.kg) : 0;
  return [
    `*Weekly progress - ${name}* 📊`,
    `- Workouts this week: *${visitsThisWeek(m.attendance, t)}* (target ${m.goal.weeklyTarget})`,
    `- Current streak: *${streak(m.attendance, t)} day${streak(m.attendance, t) === 1 ? '' : 's'}*`,
    `- Weight: *${m.goal.currentWeightKg} kg*${weekAgo ? ` (${delta > 0 ? '+' : ''}${delta} kg vs last week)` : ''}`,
    `- Goal: ${m.goal.goalWeightKg} kg - *${progressPct(m.goal)}%* of the way there`,
    '',
    progressPct(m.goal) >= 90 ? 'Almost there - fantastic work! 🎉' : 'Keep showing up - consistency wins. 💪',
  ].join('\n');
}

const MESSAGE_LABELS = { fee: 'Fee reminder', missed: 'Missed-workout nudge', weekly: 'Weekly progress summary' };
const sampleMessages = (m, t = today()) => REMINDER_TYPES.map((type) => ({ type, label: MESSAGE_LABELS[type], text: messageText(m, type, t) }));

/** Simulated reminder: logs it on the member and returns the preview. Nothing is sent anywhere. */
function remind(m, type, t = today()) {
  const entry = { type, label: MESSAGE_LABELS[type], text: messageText(m, type, t), at: new Date().toISOString(), simulated: true };
  m.reminders.unshift(entry);
  m.reminders.length = Math.min(m.reminders.length, MAX_REMINDERS);
  return entry;
}

module.exports = {
  // data
  list, get, reset, buildSeed, summary, detail, kpis,
  // actions
  checkIn, validWeight, logWeight, markPaid, remind, messageText, sampleMessages,
  // pure helpers
  today, addDays, diffDays, addMonths, weekdayIndex, fmtDate, fmtMoney, firstName,
  streak, lastVisit, daysSinceLastVisit, visitsThisWeek, visitsThisMonth, visitsLastNDays, lastNDays,
  feeStatus, goalDirection, goalProgress, progressPct, eta, todaysWorkout,
  REMINDER_TYPES, WEIGHT_MIN, WEIGHT_MAX,
};
