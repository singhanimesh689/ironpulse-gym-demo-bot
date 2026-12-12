// Booking tools defined once in neutral JSON-schema form, plus shared validation/execution
// and error messages. Each provider translates TOOLS into its own wire format.
const { normalizePhone, leadSource, saveLead } = require('./leads');

// ---------- booking confirmation gate ----------
// Flash-Lite sometimes calls book_free_trial as soon as it has all the details, before the
// user confirms. So the server only saves a trial when a pending booking from an EARLIER
// user turn exists and the user's latest message reads like a confirmation.
const CONFIRM_RE = /\b(yes|yeah|yep|yup|confirm(ed)?|ok|okay|sure|correct|right|go ahead|book it|please book|proceed|haan|han|haa|ji|theek|thik|sahi|bilkul|kar do|kardo)\b|हाँ|हां|जी|ठीक|सही|बिल्कुल|ಹೌದು|ಸರಿ|ಆಯ್ತು/i;
const NEGATIVE_RE = /\b(no|nope|nahi|nahin|not|wrong|change|cancel|wait)\b|नहीं|नही|ಬೇಡ|ಇಲ್ಲ/i;
const looksLikeYes = (t) => CONFIRM_RE.test(String(t || '')) && !NEGATIVE_RE.test(String(t || ''));
const CONFIRM_MSG = 'NOT BOOKED YET - the user must confirm first. Show the user these exact details (name, phone, slot, goal) and ask them to confirm. Do not say it is booked. When the user replies yes in a later message, call book_free_trial again with the same details.';

const MAX_TOOL_ROUNDS = 4;

const TOOLS = [
  {
    name: 'book_free_trial',
    description: 'Book a free trial session at the gym. Call only after collecting all fields and the user has confirmed them.',
    parameters: {
      type: 'object',
      properties: {
        name: { type: 'string', description: "User's name" },
        phone: { type: 'string', description: 'Indian mobile number, 10 digits' },
        preferred_slot: { type: 'string', description: 'Concrete day and time inside the trial windows, e.g. "Sat 14 Dec, 7:00 AM"' },
        goal: { type: 'string', description: 'Fitness goal, e.g. weight loss, muscle gain' },
        language: { type: 'string', description: 'Language the user is chatting in' },
      },
      required: ['name', 'phone', 'preferred_slot', 'goal'],
    },
  },
  {
    name: 'request_callback',
    description: 'Ask the gym owner to call the user back (human escalation).',
    parameters: {
      type: 'object',
      properties: {
        phone: { type: 'string', description: 'Indian mobile number, 10 digits' },
        name: { type: 'string', description: "User's name, if given" },
        topic: { type: 'string', description: 'What the user wants to discuss' },
      },
      required: ['phone'],
    },
  },
];

const str = (v) => (typeof v === 'string' ? v.trim() : '');
const PHONE_ERR = 'Invalid phone: need a 10-digit Indian mobile number starting with 6-9. Ask the user to re-check it.';

async function execute(name, input, sessionId, session) {
  const phone = normalizePhone(input.phone);

  if (name === 'book_free_trial') {
    const missing = ['name', 'preferred_slot', 'goal'].filter((k) => !str(input[k]));
    if (missing.length) return { is_error: true, content: `Missing: ${missing.join(', ')}. Ask the user for it.` };
    if (!phone) return { is_error: true, content: PHONE_ERR };
    if (session) {
      const turn = session.userTurns || 0;
      const pending = session.pendingTrial;
      // Either a pending booking from an earlier turn, or the model asked for confirmation in
      // plain text (no tool call) on an earlier turn and the user has now said yes.
      const confirmedEarlier = looksLikeYes(session.lastUserText) && ((pending && pending.turn < turn) || (!pending && turn > 1));
      if (!confirmedEarlier) {
        session.pendingTrial = { turn };
        return { content: CONFIRM_MSG };
      }
      session.pendingTrial = null;
    }
    const lead = await saveLead({
      type: 'trial', name: str(input.name), phone, preferredSlot: str(input.preferred_slot),
      goal: str(input.goal), language: str(input.language), sessionId, ...leadSource(session),
    });
    return { content: `Booked. Free trial request saved for ${lead.name} (${lead.phone}) at ${lead.preferredSlot}. The gym will confirm on this number.`, lead };
  }

  if (name === 'request_callback') {
    if (!phone) return { is_error: true, content: PHONE_ERR };
    const lead = await saveLead({
      type: 'callback', name: str(input.name), phone, goal: str(input.topic), language: str(input.language), sessionId, ...leadSource(session),
    });
    return { content: `Callback request saved for ${lead.phone}. The owner will call back.`, lead };
  }

  return { is_error: true, content: `Unknown tool: ${name}` };
}

/** Validate + run one tool call. Never throws. Returns { content, is_error?, lead? }. */
async function runTool(name, input, sessionId, session) {
  try {
    return await execute(name, input && typeof input === 'object' ? input : {}, sessionId, session);
  } catch (err) {
    console.error('[tools] tool failed:', err.message);
    return { is_error: true, content: 'Could not save right now. Apologise and offer to have the owner call back.' };
  }
}

const LIMIT_RESULT = 'Tool limit reached.';
const STUCK_TEXT = '\n\nSorry, I got stuck there - could you rephrase?';

/** User-facing message for an API error, based on HTTP status (+ message for Gemini's 400 bad-key). */
function friendlyError(err) {
  const status = err && err.status;
  const msg = String((err && err.message) || '');
  if (status === 401 || status === 403 || (status === 400 && /api[ _-]?key/i.test(msg))) return 'The AI service rejected the API key. Please check the server configuration.';
  if (status === 429) return 'The AI service is rate limited right now (free tier limits are low). Please try again in a minute.';
  if (status === 529 || status === 503 || status === 500) return 'The AI service is busy right now. Please try again in a few seconds.';
  return 'Sorry, something went wrong on my side. Please try again.';
}

module.exports = { TOOLS, MAX_TOOL_ROUNDS, runTool, friendlyError, LIMIT_RESULT, STUCK_TEXT };
