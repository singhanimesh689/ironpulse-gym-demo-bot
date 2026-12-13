# SPEC: member-management demo (IronPulse Fitness)

Goal: show gym owners what the agency can build for **existing members** (diet, workouts, targets, attendance,
fees, goal weight, progress) on the web and on WhatsApp - with fictional data and no AI key required.

## Design

- **Data** (`lib/members.js`, specs in `lib/members-seed.js`): 8 fictional members in memory. Seed specs hold
  offsets from today (join, fee due, streak length, last visit, weekly pattern, number of weigh-ins), so
  `buildSeed(today)` produces fresh data at startup and on reset. Dates are `YYYY-MM-DD` strings in IST.
  Workout plans come from 4 templates (5-day PPL/UL, 3-day full body, 4-day upper/lower strength, 4-day fat-loss
  circuits); diet plans come from a goal-type menu (veg + non-veg option per meal) scaled to each member's kcal,
  with macros from the goal's split. Plans and fee amounts come from `config/gym.json`.
- **Pure helpers** take data + `today` and are unit-tested: `streak`, `daysSinceLastVisit`, `visitsThisWeek/Month`,
  `feeStatus` (paid > 7 days, due soon 1-7, due today, overdue N days), `goalProgress` / `progressPct`
  (direction-aware: fat loss = toward a lower weight, muscle gain = higher, others by goal vs start; 100% only when
  the goal is reached, with "past your goal by X kg"), `eta` (4-week weigh-in trend), `todaysWorkout` (by weekday;
  on rest days also the next training day with its first 3 exercises), `messageText` (fee / missed / weekly).
  Weight logs also flag moving away from the goal and changes over 4 kg ("double-check the scale?").
- **Actions** mutate the shared store: `checkIn` (idempotent per day), `logWeight` (one entry per day, 20-300 kg),
  `markPaid`, `remind` (simulated: returns text, appends to a capped log, sends nothing), `reset`.
- **API + pages** (`lib/members-routes.js`): JSON API under `/api/members`, pages `/owner`, `/dashboard`,
  `/member`, `/member/:id` (unknown id → static 404 HTML, id never echoed). Strict id regex `^m\d{1,3}$`.
  Mutating routes use the server's sliding-window limiter (60 / 10 min / IP). No auth: data is fictional.
  The server sends raw text; the front-end (`public/members-ui.js`) escapes everything before `innerHTML`.
- **WhatsApp** (`lib/member-bot.js`): `matchIntent()` is an ordered list of regexes (English + Hinglish);
  `reply()` answers from member data in WhatsApp formatting. `lib/whatsapp.js` takes an optional `member` in the
  simulator request; when set, `processMemberMessage()` runs instead of the greeting/AI path, so no provider call
  happens. Unmatched member messages get the member menu (deterministic). The real webhook is unchanged (members
  are only reachable through the simulator).
- **Front-end**: static HTML + vanilla JS, existing dark theme (`styles.css`) plus `members.css`. Charts are inline
  SVG (weight line + dashed goal line, progress ring) and CSS grids (30-day calendar, 14-day dots).

## Limits (demo shortcuts)

- In-memory and shared by all visitors; resets on restart. A real build would need a database, auth for
  owners/members, and real WhatsApp template messages for reminders outside the 24-hour window.
- Mapping a real WhatsApp number to a member is not implemented (the simulator's "Chat as" picks the member).
