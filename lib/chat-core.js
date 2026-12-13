// Channel-neutral chat turn, shared by the web SSE route and the WhatsApp channel.
const gym = require('../config/gym.json');
const sessions = require('./sessions');
const provider = require('./providers');
const { keywordReply } = require('./providers/mock');
const { pickLang } = require('./lang');

/**
 * Run one user turn against the active provider.
 * onEvent receives the provider events as they happen ({type:'text'|'lead'|'error', ...}) for streaming.
 * Returns { text, leads, error, fallback, lang } with everything collected; { busy: true } if a turn is already running.
 * Live AI failed before any text: answer from the keyword matcher in the user's language instead of the error,
 * if a keyword matches; otherwise the (localized) error with fallback=true so WhatsApp adds buttons.
 */
async function runTurn({ sessionKey, message, channel = 'web', contact = '', onEvent, signal }) {
  const session = sessions.get(sessionKey);
  if (session.busy) return { busy: true, text: '', leads: [], error: null };
  session.busy = true;
  session.channel = channel;
  session.contact = contact;
  session.userTurns = (session.userTurns || 0) + 1;
  session.lastUserText = message;
  const lang = session.lang = pickLang(message, session.lang);

  const sig = signal || new AbortController().signal;
  const out = { text: '', leads: [], error: null, fallback: false, lang };
  let held = null;
  const emit = (event) => {
    if (sig.aborted) return;
    if (event.type === 'text') out.text += event.text;
    else if (event.type === 'lead') out.leads.push(event.lead);
    else if (event.type === 'error') out.error = event.message;
    else if (event.type === 'fallback') out.fallback = true;
    if (onEvent) onEvent(event);
  };
  const send = (event) => {
    if (event.type === 'error' && !provider.mockMode && !out.text) held = event;
    else emit(event);
  };

  try {
    await provider.chat({ session, sessionId: sessionKey, message, send, signal: sig, gym });
    if (held) {
      const k = keywordReply(message, gym, lang);
      if (k.intent !== 'fallback') emit({ type: 'text', text: k.text });
      else { emit(held); emit({ type: 'fallback' }); }
    }
    session.history = sessions.trimHistory(session.history, provider.isTurnStart);
  } catch (err) {
    console.error('[chat] unexpected error:', err.message);
    send({ type: 'error', message: 'Sorry, something went wrong. Please try again.' });
  } finally {
    session.busy = false;
  }
  return out;
}

module.exports = { runTurn };
