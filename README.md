# IronPulse Fitness - AI receptionist demo

A demo-ready gym website with a floating **AI receptionist chatbot** powered by Google Gemini or Anthropic Claude
(or a built-in mock mode with no API at all).
It answers questions about plans, timings, trainers and facilities (in English, Hindi, Hinglish and Kannada),
books free trials, takes callback requests, and saves every lead to a small admin dashboard.

> IronPulse Fitness is a **fictional gym**. All names, prices, addresses and phone numbers are sample data.

- Backend: Node.js + Express 5 (`server.js`, `lib/`)
- Frontend: vanilla HTML/CSS/JS (`public/`), no CDN, works offline
- AI providers (`lib/providers/`):
  - **Gemini** via `@google/genai`, model `gemini-3.5-flash-lite` by default (models: https://ai.google.dev/gemini-api/docs/models)
  - **Claude** via `@anthropic-ai/sdk`, model `claude-haiku-5-5` by default (models: https://docs.claude.com/en/docs/about-claude/models/overview)
  - **Mock**: canned replies, no key needed

## Quick start

```bash
npm install
cp .env.example .env
# edit .env: set GEMINI_API_KEY (free, see below) or ANTHROPIC_API_KEY - or leave both empty for mock mode
npm start
```

### Get a free Gemini key

1. Go to https://aistudio.google.com and sign in with your Google account.
2. Click **Get API key** → **Create API key**.
3. Paste it into `.env` as `GEMINI_API_KEY=...` and restart.

Free tier caveats:

- It is **rate limited**: a low number of requests per minute and per day, and the limits vary by model. Check AI Studio
  for your current limits. When you hit them the bot says "the AI service is rate limited, try again in a minute".
- On the free tier Google **may use your prompts and responses to improve its products** ("Used to improve our products:
  Yes" on the free tier, "No" on the paid tier, per https://ai.google.dev/gemini-api/docs/pricing). So use a paid-tier key
  for real clients' customer conversations, and **never put real customers' personal data through the free tier**.

### Which provider should I use?

- **Demos and pitches:** Gemini free tier. $0, good enough quality, just mind the rate limit during a live demo.
- **Real clients:** a paid key, either Gemini (paid tier) or Claude. Claude Haiku 5.5 is the cheapest per conversation (see costs below).
- **No key / offline:** mock mode still runs the whole booking flow and admin page.
- WhatsApp Business API fees are separate from all of this and set by Meta.

- Website + chat widget: http://localhost:3000/
- Admin (leads): http://localhost:3000/admin (default password `demo123`)

## Mock mode

If no API key is set (or `AI_PROVIDER=mock`) the server still runs and replies with canned answers built from `config/gym.json`.
Every reply starts with `[mock mode – add API key]`. Mock mode covers greetings, plans, timings, trainers, facilities,
location, parking, personal training, diet consult, a step-by-step free-trial booking (name → phone → slot → goal),
callback requests, simple Hindi/Hinglish/Kannada replies, off-topic refusals and a "not sure" fallback.
Leads booked in mock mode are saved and appear in the admin page, so the full demo works without a key.

## Live mode

Set a key in `.env` and restart. The boot log shows the active provider and model, e.g.
`Provider: gemini with model gemini-3.5-flash-lite (thinking: LOW)`. The chat widget and admin page show a small
"Powered by ..." line (or "Mock mode"), taken from `/api/config` (which exposes `provider`, `model`, `mockMode`, never keys).

Provider selection: `AI_PROVIDER` if set; otherwise Gemini if `GEMINI_API_KEY` (or `GOOGLE_API_KEY`) is set, else Claude
if `ANTHROPIC_API_KEY` is set, else mock. If `AI_PROVIDER` names a provider whose key is missing, the server falls back
to mock mode and prints a warning at boot.

| Variable | Default | Purpose |
|---|---|---|
| `AI_PROVIDER` | (auto) | `gemini`, `claude` or `mock`. |
| `GEMINI_API_KEY` | (empty) | Gemini key (server-side only). `GOOGLE_API_KEY` is also accepted. |
| `GEMINI_MODEL` | `gemini-3.5-flash-lite` | Cheapest, free tier, fast. Alternatives: `gemini-4-hydrogen` (Gemini 4 family, free tier) or `gemini-3.8-flash` (smarter Flash; **its free tier allowed only 20 requests per day when we tested on 12 Dec 2026**, so use it only with a paid key). |
| `GEMINI_THINKING` | `low` | `thinkingConfig.thinkingLevel`: minimal / low / medium / high / xhigh. |
| `GEMINI_BASE_URL` | (empty) | Only for the offline fake server in tests. |
| `ANTHROPIC_API_KEY` | (empty) | Claude key (server-side only). |
| `CLAUDE_MODEL` | `claude-haiku-5-5` | Model id. |
| `CLAUDE_EFFORT` | `low` | `output_config.effort`: low / medium / high / xhigh / max. |
| `ANTHROPIC_BASE_URL` | (empty) | Only for the offline fake server in tests. |
| `ADMIN_PASSWORD` | `demo123` | Admin login. **Change it before deploying.** |
| `ADMIN_SECRET` | random per process | Signs admin cookies. Set it so logins survive restarts. |
| `PORT` | `3000` | HTTP port. |
| `LEADS_FILE` | `data/leads.json` | Where leads are stored. |
| `TRUST_PROXY` | (empty) | Set `1` behind Render/Railway so rate limiting uses real client IPs. |

Replies stream token by token. When the user confirms a booking, the model calls the `book_free_trial` or
`request_callback` tool; the server validates the phone number (10-digit Indian mobile) and saves the lead,
and the chat shows a "Free trial request saved ✓" card. Token usage is logged to the console per turn.
Both providers share the same system prompt (`lib/prompt.js`), tool definitions and validation (`lib/tools.js`),
a 4-round tool loop cap, friendly error messages (bad key, rate limit, overloaded), and stop when the browser disconnects.

Gemini notes: the provider uses the classic `generateContent` streaming API (`ai.models.generateContentStream`).
Google now recommends the newer Interactions API, but says `generateContent` "remains fully supported", and it is
stable and well typed in the SDK. Gemini 3+ models attach thought signatures to function calls; the provider stores
the model's parts exactly as received so they are sent back unchanged, and handles function calls itself
(no automatic function calling).

## Re-skin for a new gym

Edit **only `config/gym.json`**. The landing page and the bot's system prompt are both generated from it.

| Field | What it is |
|---|---|
| `botName` | Name of the receptionist in the chat header and prompt |
| `builderCredit` | Your name, shown in the footer ("AI receptionist by ...") |
| `greeting` | First chat message shown when the widget opens |
| `gym.name`, `gym.tagline`, `gym.heroHeadline`, `gym.heroSubtext` | Branding and hero text |
| `gym.area`, `gym.city`, `gym.address` | Location |
| `gym.phone`, `gym.email`, `gym.ownerName` | Contact details |
| `brand.primary`, `brand.accent`, `brand.background`, `brand.surface` | Colours (hex), applied as CSS variables |
| `currencySymbol` | e.g. `₹` |
| `hours[]` | `{days, open, close}` opening hours |
| `trialSlots[]` | `{days, windows[]}` - when free trials can be booked |
| `joiningFee` | One-time joining fee (number) |
| `plans[]` | `{name, durationMonths, price, features[], highlight?}` |
| `personalTraining` | `{price, period, sessions, description}` |
| `dietConsult` | `{price, description}` |
| `facilities[]` | `{name, description}` |
| `parking` | Parking text |
| `trainers[]` | `{name, speciality, languages[]}` |
| `freeTrial` | `{duration, description, bring[]}` |
| `faqs[]` | `{q, a}` extra facts the bot can answer |
| `languages[]` | Languages supported |
| `escalationText` | What the bot says after a callback request |

The bot only answers from these facts, so anything not in the file gets "I'm not sure - the owner can call you back".
Restart the server after editing. Remove the demo banners in `public/index.html` for a real client.

## Admin page

`/admin` → log in with `ADMIN_PASSWORD`. Shows all leads newest first (time in IST, trial/callback, name, phone with
tap-to-call link, slot, goal, language, session), plus a Source badge (Web / WhatsApp) and the WhatsApp number when it
differs from the phone given, with counts, refresh, CSV download (includes `source` and `contact` columns) and logout.
Leads saved before the WhatsApp channel existed show as Web.
Login uses an HttpOnly, SameSite=Strict cookie holding an HMAC-signed token that expires after 8 hours.

## WhatsApp channel

The same receptionist can answer on WhatsApp through the official **Meta WhatsApp Cloud API** (Graph API **v26.0**;
set `WHATSAPP_API_VERSION` to change it, v25.0 is also supported).

**Architecture.** Meta POSTs each incoming message to `/webhook/whatsapp`. The server checks the
`X-Hub-Signature-256` HMAC against the raw body, answers `200` straight away, then processes the message in the
background: duplicates (Meta retries) are dropped, each sender's messages run one after another, and the text goes
through `runTurn()` in `lib/chat-core.js`, the same provider + booking-tool logic as the web chat (including the
confirmation gate). The reply is converted to WhatsApp formatting, split under the 4096-char limit, and sent with
`POST https://graph.facebook.com/v26.0/{phone-number-id}/messages`. A first "hi" gets the greeting with three reply
buttons (Book free trial / Plans & prices / Talk to owner) instead of a model call. Sessions are keyed `wa:<number>`,
and leads get `source: "whatsapp"` and `contact: "<number>"`. Images, voice notes and other message types get
"I can only read text messages for now". Limits: 500 chars per message (longer is truncated) and 20 messages per
10 minutes per sender.

**Simulator.** `/whatsapp-demo` is a phone-style preview that calls `POST /api/whatsapp-sim`. That endpoint runs the
exact same handler as the webhook but returns the outbound messages in the HTTP response instead of calling Meta, so
formatting, splitting, buttons and sessions all match. It works without any `WHATSAPP_*` variable (sessions
`wa:sim:<digits>`, 30 requests / 10 min per IP), and its leads also have `source: "whatsapp"`.

| Variable | Required | What it is |
|---|---|---|
| `WHATSAPP_TOKEN` | yes (secret) | Access token (temporary from API Setup, or a permanent System User token) |
| `WHATSAPP_PHONE_NUMBER_ID` | yes | Phone number ID from WhatsApp > API Setup |
| `WHATSAPP_VERIFY_TOKEN` | yes | Any random string you choose; the same value goes into Meta's webhook config |
| `WHATSAPP_APP_SECRET` | strongly recommended (secret) | App Secret, used to verify webhook signatures. If it's not set, signatures are not checked and a warning is logged |
| `WHATSAPP_API_VERSION` | no | Default `v26.0` |
| `WHATSAPP_MARK_READ` | no | `1` (default) marks incoming messages as read; `0` turns this off |
| `GRAPH_API_BASE` | tests only | Points sends at `tests/fake-graph.js` |

`/api/config` returns `whatsapp: { enabled, simulator: true }` (no secrets), and the boot log prints the WhatsApp status
or the names of the missing variables. Without the token and phone number ID, `POST /webhook/whatsapp` returns 503
with a JSON error naming them.

### Local testing

- **Simulator:** `npm start`, open http://localhost:3000/whatsapp-demo, say hi.
- **curl against the real webhook** (with the fake Graph API so nothing is sent to Meta):

```bash
node tests/fake-graph.js    # terminal 1 (port 4012)
WHATSAPP_TOKEN=t WHATSAPP_PHONE_NUMBER_ID=123 WHATSAPP_VERIFY_TOKEN=myverify WHATSAPP_APP_SECRET=secret \
  GRAPH_API_BASE=http://localhost:4012 npm start                 # terminal 2

# verification handshake -> prints 42
curl "http://localhost:3000/webhook/whatsapp?hub.mode=subscribe&hub.verify_token=myverify&hub.challenge=42"

# signed message
body='{"object":"whatsapp_business_account","entry":[{"id":"1","changes":[{"field":"messages","value":{"messaging_product":"whatsapp","metadata":{"display_phone_number":"15550001111","phone_number_id":"123"},"contacts":[{"profile":{"name":"Test"},"wa_id":"919876543210"}],"messages":[{"from":"919876543210","id":"wamid.TEST1","timestamp":"1","type":"text","text":{"body":"What are your timings?"}}]}}]}]}'
sig=$(echo -n "$body" | openssl dgst -sha256 -hmac secret | sed 's/^.* //')
curl -X POST http://localhost:3000/webhook/whatsapp -H "Content-Type: application/json" \
  -H "X-Hub-Signature-256: sha256=$sig" -d "$body"
curl http://localhost:4012/sent   # the reply the bot "sent"
```

### Meta setup, step by step

1. Go to https://developers.facebook.com, **create an app** (type **Business**).
2. **Add the WhatsApp product** to the app.
3. **WhatsApp > API Setup:** note the temporary test phone number, copy the **Phone number ID**, then add up to 5
   recipient numbers and verify them (only these can message the test number).
4. **Token:** the temporary access token on that page expires after about 24 hours. For a permanent one, go to
   **Business Settings > System users**, create a System User, assign it the app and the WhatsApp account with full
   control, and generate a token with the `whatsapp_business_messaging` and `whatsapp_business_management` permissions.
5. **App settings > Basic:** copy the **App Secret** into `WHATSAPP_APP_SECRET`.
6. Put `WHATSAPP_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID`, `WHATSAPP_VERIFY_TOKEN` (any random string you choose) and
   `WHATSAPP_APP_SECRET` into the Render environment and redeploy.
7. **WhatsApp > Configuration:** Callback URL `https://ironpulse-gym-demo.onrender.com/webhook/whatsapp`, Verify token =
   the same string, click **Verify and save**, then **subscribe to the `messages` webhook field**.
8. Send a WhatsApp message from a verified recipient number to the test number. The bot should reply.
9. **Going live for a real client:** add a real business phone number, complete business verification, get the display
   name approved, and add a payment method to the WhatsApp Business Account (Meta may block service messages without
   one). Message templates are only needed to message users outside the 24-hour customer service window.

Note: free Render instances sleep, so the first webhook after a pause may be slow. Meta then retries, and the
duplicate check handles that. For real clients, consider a paid always-on instance or an uptime pinger.

### WhatsApp costs

- Meta charges only for messages **from the business to the user**, per delivered message, by category and country;
  user-to-business messages are free.
- Replies inside the 24-hour customer service window opened by the user are **"service"** messages.
- As of 1 Oct 2026, Meta gives **1,000 free service messages per business phone number per month**, then charges per
  delivered service message. In India the rate is **INR 0.115 per delivered service message** (Marketing INR 0.8631,
  utility and authentication INR 0.115). There are no volume tiers for service messages.
- Replies within a free-entry-point window (e.g. Click-to-WhatsApp ads, up to 7 days) are free.
- Rates change: Meta announced an update effective 1 Jan 2027 (the INR card has no change for India in INR).
  **Check the live rate card.**
- A solution provider (BSP) may add its own fees.

**Worked example:** a 6-turn chat = 6 service messages from the bot (plus the AI cost from the cost section below).
Outside the free quota that's about INR 0.69 (6 x 0.115). In practice it's INR 0 for the first 1,000 bot messages a
month per number, so about 160+ such conversations a month carry no Meta fees.

Sources: Meta pricing page https://developers.facebook.com/docs/whatsapp/pricing ,
Meta INR rate card (Gupshup-hosted copy of Meta's INR card) https://www.gupshup.ai/resources/wp-content/uploads/2026/11/INR_Oct2026.pdf ,
Mint article https://www.livemint.com/technology/whatsapp-business-platform-gets-costlier-from-today-what-indian-businesses-need-to-know-about-new-messaging-charges-11790836512655.html

## Member management demo

A second pitch for gym owners: what the gym can run for its **existing members** - diet plans, workout plans,
targets, attendance, fee reminders, goal weight and progress. Everything uses **8 fictional members** (m1-m8,
names like "Rahul K.", no phone numbers) kept **in memory**: changes are shared by all visitors and are lost on
restart/redeploy (or with the "Reset demo data" button). The data is **seeded relative to today** at every start
(join dates, check-ins over the last 60 days, weekly weigh-ins, fee due dates), so it never looks stale: there is
always a mix of paid / due soon / due today / overdue fees, members with 10+ day streaks, members not seen for
6-14 days and one brand-new member. "Today" is the date in India (IST).

It works **without any AI key**: member features are plain code. Even with `AI_PROVIDER=gemini`/`claude`, member
messages in the WhatsApp simulator are answered by `lib/member-bot.js` before the AI provider is ever involved.

| Page | What it shows |
|---|---|
| `/owner` (alias `/dashboard`) | Owner / trainer dashboard: KPI cards, members table (plan, goal, last visit, streak, fee badge, weight now → goal with progress bar), filters (fees overdue / not seen 7+ days / goal reached or close) and search, 14-day attendance strip, "not seen in 3/7/14 days" list, per-member detail (weight chart with goal line, measurements, targets, weekly workout plan, diet plan, 30-day calendar, fee status) with simulated actions: fee reminder, missed-workout nudge, weekly summary, mark paid, check in, log weight, bulk "remind all overdue". |
| `/member/:id` (and `/member` to choose) | Member view, mobile first: greeting, today's workout, today's diet, goal ring + ETA, weight chart, measurements, attendance (streak, calendar, "Check in" button), fee status, link to chat. Unknown id → 404 page. |
| `/whatsapp-demo?member=m2` | WhatsApp simulator "Chat as" a member: "today's workout" / "aaj ka workout", "my diet" / "khana", "my progress", "log weight 78" / "mera weight 78", "check in" / "I'm at the gym", "fees due?" / "kab due hai", "my goal", "attendance" / "streak", "help" (with 3 reply buttons). Unmatched messages get the member menu (never the AI). "Simulate automated message" adds a fee reminder, missed-workout nudge or weekly summary as an incoming bubble. Default "New visitor" mode is the unchanged receptionist bot. |

**Reminders are simulated.** Nothing is sent to WhatsApp, SMS or e-mail: the API returns the exact message text that
would be sent and logs it on the member as "sent (simulated)".

API (JSON, every response has `demo: true`; mutating routes are rate limited to 60 per 10 min per IP):

| Method + path | Notes |
|---|---|
| `GET /api/members` | Summary list + KPIs (active, checked in today, fees overdue count + amount, not seen 7+ days, avg visits/week) |
| `GET /api/members/:id` | Full detail (plans, history, measurements, 30-day attendance, ETA, simulated reminder log) |
| `GET /api/members/:id/messages` | The three sample automated messages (fee reminder, missed-workout nudge, weekly progress) |
| `POST /api/members/:id/checkin` | Records today's visit; a second call the same day returns `already: true` |
| `POST /api/members/:id/weight` `{kg}` | 20-300 kg, else 400; updates history + current weight |
| `POST /api/members/:id/pay` | Demo payment: next due date moves one plan period forward |
| `POST /api/members/:id/remind` `{type: fee\|missed\|weekly}` | Returns the preview text, `sent: false`; logs it |
| `POST /api/members-demo/reset` | Restores the seed |

Ids must look like `m1`..`m8`; anything else is a 404. Design notes: [SPEC-MEMBERS.md](SPEC-MEMBERS.md).

## Project structure

```
server.js              Express app: API, SSE chat, WhatsApp routes, admin auth, static files
config/gym.json        All gym data (edit this to re-skin)
lib/providers/index.js Picks the provider from env; common interface for server.js
lib/providers/gemini.js  Gemini streaming + tool loop (@google/genai)
lib/providers/claude.js  Claude streaming + tool loop (@anthropic-ai/sdk)
lib/providers/mock.js  Mock mode: canned replies + booking state machine
lib/tools.js           Tool definitions (neutral JSON schema), validation + saving, error messages
lib/prompt.js          System prompt built from config (shared by all providers)
lib/leads.js           Lead storage (JSON file, or MongoDB when MONGODB_URI is set) + phone validation + CSV
lib/sessions.js        In-memory chat sessions (TTL, caps, safe history trimming)
lib/chat-core.js       Channel-neutral runTurn() shared by the web chat and WhatsApp
lib/whatsapp.js        WhatsApp channel: webhook verify/signature, parsing, dedupe, rate limit, greeting buttons, Graph sends, simulator
lib/whatsapp-format.js Markdown -> WhatsApp formatting + splitting long replies
lib/members.js         Member demo: in-memory fictional members, relative seeding, pure helpers, actions, message texts
lib/members-seed.js    Member specs + workout/diet templates (offsets from today)
lib/member-bot.js      Deterministic member intents (English + Hinglish) for the WhatsApp simulator, no AI
lib/members-routes.js  /owner, /member/:id pages + /api/members... routes
public/                index.html, styles.css, app.js, admin.html, admin.js, whatsapp-demo.html/.js (simulator),
                       owner.html/.js, member.html/.js, members-ui.js (shared escaping + SVG charts), members.css
tests/run-tests.js     End-to-end tests against a running server
tests/run-whatsapp-tests.js  WhatsApp webhook + simulator tests (needs tests/fake-graph.js)
tests/run-member-tests.js    Member demo: unit checks + API, pages and member chat in the simulator
tests/fake-anthropic.js  Fake Anthropic API to test the Claude path offline
tests/fake-gemini.js   Fake Gemini API to test the Gemini path offline
tests/fake-graph.js    Fake Graph API (WhatsApp send endpoint) to test the WhatsApp channel offline
tests/run-fakes.js     Spawns fakes + app per run and runs the tests (npm run test:fakes)
data/leads.json        Created on first lead (git-ignored)
```

## Tests

Everything in one command (no real keys needed, nothing is sent to Google or Anthropic):

```bash
npm run test:fakes     # all 8 runs on ports 5101-5124 (FAKES_BASE_PORT=5100 to move them)
npm run test:whatsapp  # only the 3 WhatsApp runs
npm run test:members   # only the 2 member-demo runs
```

The `members` (mock) and `members-gemini-fake` runs execute `tests/run-member-tests.js`: unit checks of the seed and
helpers in `lib/members.js` and the intent matcher in `lib/member-bot.js`, the `/api/members` API (validation, 404s,
check-in idempotence, weight log, pay, simulated reminders, reset), the pages, and member chat through
`/api/whatsapp-sim`. The gemini-fake run asserts the fake Gemini server received **no** request for member intents.

Runs: `mock`, `claude-fake`, `gemini-fake` (web chat, `tests/run-tests.js`), then `whatsapp` (mock provider) and
`whatsapp-gemini-fake` (webhook + simulator against `tests/fake-graph.js`, `tests/run-whatsapp-tests.js`) and
`unconfigured` (no `WHATSAPP_*`: webhook returns 503, simulator still works). Each run starts its fake servers and a
fresh app with a temp `LEADS_FILE`, then shuts everything down; exits non-zero if any run fails. Real keys, WhatsApp
variables and `MONGODB_URI` from your shell or `.env` are blanked for the app under test.

The WhatsApp tests cover: the verify handshake, signed/unsigned/badly signed webhooks, status webhooks, duplicate
message ids, a full booking over webhook payloads (lead has `source: "whatsapp"` + the number), greeting buttons and
button replies, image messages, retry after Graph 500s, BSUID-only senders, the simulator, and unit checks of
`lib/whatsapp-format.js`.

Manually, against a server you started yourself (`npm test` = `npm run test:mock`, the default):

```bash
# mock mode
LEADS_FILE=/tmp/test-leads.json AI_PROVIDER=mock npm start   # terminal 1
npm run test:mock                                            # terminal 2

# Claude code path via the fake Anthropic API (port 4010)
node tests/fake-anthropic.js
LEADS_FILE=/tmp/test-leads.json AI_PROVIDER=claude ANTHROPIC_API_KEY=fake ANTHROPIC_BASE_URL=http://localhost:4010 npm start
TEST_PROVIDER=claude-fake npm test

# Gemini code path via the fake Gemini API (port 4011)
node tests/fake-gemini.js
LEADS_FILE=/tmp/test-leads.json AI_PROVIDER=gemini GEMINI_API_KEY=fake GEMINI_BASE_URL=http://localhost:4011 npm start
TEST_PROVIDER=gemini-fake npm test
```

`TEST_PROVIDER` (`claude-fake` default, or `gemini-fake`) selects which fake-server payload checks run when the server
is not in mock mode. The Gemini checks cover systemInstruction, functionDeclarations (`parametersJsonSchema`),
thinkingConfig, thought-signature round-tripping, the functionResponse shape, and history replay on the next turn.

The test prints PASS/FAIL lines and exits non-zero on failure. The last test deliberately hits the chat rate limit,
so restart the server (or wait 10 minutes) before chatting from the same machine.

## Deployment (free tiers: Render or Railway)

Create a **web service** from this repo: build command `npm install`, start command `npm start`.
Set env vars `GEMINI_API_KEY` or `ANTHROPIC_API_KEY` (optionally `AI_PROVIDER`), `ADMIN_PASSWORD`, `ADMIN_SECRET` and `TRUST_PROXY=1` (the platform sets `PORT`).
Free instances sleep when idle, so the first request after a while is slow. Their filesystem is also
**ephemeral**: `data/leads.json` is wiped on redeploy/restart. For a real client, attach a persistent disk and point
`LEADS_FILE` at it, or swap `lib/leads.js` (three functions: `saveLead`, `listLeads`, `toCSV`) for a database such as
MongoDB Atlas free tier. Add the client's custom domain in the platform settings.

Idea for clients with an existing website: host this as the bot backend and add a small embed (e.g. an `<iframe>`
or a script tag that injects the chat widget) pointing at your deployed URL. The widget is currently part of
`index.html`; extracting it into a standalone embed script is a small follow-up.



### Deploy on Render (free web service)

The repo includes `render.yaml` (a Render Blueprint). Either:

- **Blueprint:** Render dashboard → **New → Blueprint** → pick this repo → Render reads `render.yaml` and asks for
  `GEMINI_API_KEY` and `ADMIN_PASSWORD`; or
- **Manual:** **New → Web Service** → connect this repo → settings:
  - Service type: Web Service, Language/Runtime: Node, Instance type: **Free**
  - Build command: `npm install`
  - Start command: `npm start`
  - Health check path: `/health`
  - Environment variables: `AI_PROVIDER=gemini`, `GEMINI_MODEL=gemini-3.5-flash-lite`, `TRUST_PROXY=1`,
    `GEMINI_API_KEY` (secret), `ADMIN_PASSWORD` (secret, choose a strong one), `ADMIN_SECRET` (long random string).
    Render sets `PORT` itself; the server listens on `process.env.PORT`.

**Leads on the free tier are ephemeral.** Render's free instances have no persistent disk, and restarts, redeploys or
sleeping wipe `data/leads.json`. That is acceptable for a demo. For persistent leads, set `MONGODB_URI`
(MongoDB Atlas has a free tier; optionally `MONGODB_DB`, default `ironpulse_demo`) and leads are stored in MongoDB
instead of the file. Allow network access from anywhere (0.0.0.0/0) in Atlas, since Render's outbound IPs vary.

Free Gemini keys are rate limited (and `gemini-3.8-flash` had only 20 requests/day on the free tier when tested).
The free instance also sleeps after inactivity, so the first visit can take ~30-60 s.

### Booking confirmation

A free trial is only saved after the user confirms. If the model calls `book_free_trial` before the user has said
yes, the server does not save anything and tells the model to show the details and ask for confirmation. The lead is
saved when the model calls the tool again after the user's next message is a "yes"-type reply (English, Hindi,
Hinglish or Kannada).

## Security notes

- API keys live only in the server environment and are never sent to the browser (`/api/config` exposes gym data plus provider/model names only).
- Per-IP rate limit (30 messages / 10 minutes), 500-character message cap, capped session count and history length.
- Admin login is rate limited (10 tries / 10 minutes) and compared in constant time.
- **Change `ADMIN_PASSWORD`** (the server warns at boot if the default is in use) and set `ADMIN_SECRET`.
- The system prompt tells the bot to ignore attempts to change its rules or reveal its instructions, but treat
  anything it says as untrusted; booking data is validated server-side.

## Cost per conversation

All figures are **estimates** for a typical 6-turn conversation: about **15,000 input tokens** (system prompt + tool
definitions re-sent every turn, plus growing history) and about **2,000 output tokens** (replies plus thinking; thinking
tokens are billed as output). Converted at ~₹90/$.

| Provider / model | Price per MTok (input / output) | Input cost | Output cost | Total | ≈ ₹ |
|---|---|---|---|---|---|
| Claude Haiku 5.5 | $0.10 / $0.50 | 15k × $0.10 = $0.0015 | 2k × $0.50 = $0.0010 | **$0.0025** | ₹0.23 |
| Gemini 3.8 Flash (paid, until 31 Dec 2026) | $0.75 / $3.75 | 15k × $0.75 = $0.01125 | 2k × $3.75 = $0.0075 | **$0.019** | ₹1.69 |
| Gemini 3.8 Flash (paid, from 1 Jan 2027) | $1.50 / $7.50 | 15k × $1.50 = $0.0225 | 2k × $7.50 = $0.0150 | **$0.0375** | ₹3.38 |
| Gemini 3.5 Flash-Lite (paid) | $0.30 / $2.50 | 15k × $0.30 = $0.0045 | 2k × $2.50 = $0.0050 | **$0.0095** | ₹0.86 |
| Gemini free tier | $0 | - | - | **$0** | ₹0 (rate limited, data may be used by Google) |

("15k × $0.10" means 15,000 / 1,000,000 × $0.10.) Sources: https://docs.claude.com/en/docs/about-claude/pricing and
https://ai.google.dev/gemini-api/docs/pricing. Check the server logs for real per-turn token counts.

### Claude details

Claude Haiku 5.5 pricing (source: https://docs.claude.com/en/docs/about-claude/pricing):

- Input: **$0.10 / million tokens** (prompts up to 100k tokens)
- Output: **$0.50 / million tokens**
- Cache read: $0.01 / MTok, cache write: $0.125 / MTok

Worked estimate for a typical 6-turn conversation:

- The system prompt + tool definitions (~2k tokens) are re-sent every turn, and the history grows,
  so total input ≈ **15,000 tokens** → 15,000 × $0.10 / 1,000,000 = **$0.0015**
- Total output ≈ **2,000 tokens** (replies + low-effort thinking) → 2,000 × $0.50 / 1,000,000 = **$0.0010**
- Total ≈ **$0.0025 per conversation** → at ~₹90/$ that is about **₹0.2-0.3**

A longer 12-turn chat (≈45k input, ≈4k output) is about $0.0045 + $0.0020 = $0.0065 ≈ ₹0.6 - still under ₹1.

This is an estimate; the server logs real input/output token usage for every turn, so check the logs for actual numbers.
For the WhatsApp tier, WhatsApp Business API conversation fees are separate and set by Meta.
