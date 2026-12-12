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
tap-to-call link, slot, goal, language, session), with counts, refresh, CSV download and logout.
Login uses an HttpOnly, SameSite=Strict cookie holding an HMAC-signed token that expires after 8 hours.

## Project structure

```
server.js              Express app: API, SSE chat, admin auth, static files
config/gym.json        All gym data (edit this to re-skin)
lib/providers/index.js Picks the provider from env; common interface for server.js
lib/providers/gemini.js  Gemini streaming + tool loop (@google/genai)
lib/providers/claude.js  Claude streaming + tool loop (@anthropic-ai/sdk)
lib/providers/mock.js  Mock mode: canned replies + booking state machine
lib/tools.js           Tool definitions (neutral JSON schema), validation + saving, error messages
lib/prompt.js          System prompt built from config (shared by all providers)
lib/leads.js           Lead storage (JSON file, or MongoDB when MONGODB_URI is set) + phone validation + CSV
lib/sessions.js        In-memory chat sessions (TTL, caps, safe history trimming)
public/                index.html, styles.css, app.js, admin.html, admin.js
tests/run-tests.js     End-to-end tests against a running server
tests/fake-anthropic.js  Fake Anthropic API to test the Claude path offline
tests/fake-gemini.js   Fake Gemini API to test the Gemini path offline
tests/run-fakes.js     Spawns fakes + app per provider and runs the tests (npm run test:fakes)
data/leads.json        Created on first lead (git-ignored)
```

## Tests

Everything in one command (no real keys needed, nothing is sent to Google or Anthropic):

```bash
npm run test:fakes     # mock, claude-fake and gemini-fake runs on ports 5101-5106 (FAKES_BASE_PORT=5100 to move them)
```

It starts each fake API server and a fresh app with a temp `LEADS_FILE`, runs `tests/run-tests.js`, then shuts
everything down; exits non-zero if any run fails. Real keys from your shell or `.env` are blanked for the app under test.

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
