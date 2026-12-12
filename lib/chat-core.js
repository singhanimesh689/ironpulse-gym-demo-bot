// Channel-neutral chat turn, shared by the web SSE route and the WhatsApp channel.
const gym = require('../config/gym.json');
const sessions = require('./sessions');
const provider = require('./providers');

/**
 * Run one user turn against the active provider.
 * onEvent receives the provider events as they happen ({type:'text'|'lead'|'error', ...}) for streaming.
 * Returns { text, leads, error } with everything collected; { busy: true } if a turn is already running.
 */
async function runTurn({ sessionKey, message, channel = 'web', contact = '', onEvent, signal }) {
  const session = sessions.get(sessionKey);
  if (session.busy) return { busy: true, text: '', leads: [], error: null };
  session.busy = true;
  session.channel = channel;
  session.contact = contact;
  session.userTurns = (session.userTurns || 0) + 1;
  session.lastUserText = message;

  const sig = signal || new AbortController().signal;
  const out = { text: '', leads: [], error: null };
  const send = (event) => {
    if (sig.aborted) return;
    if (event.type === 'text') out.text += event.text;
    else if (event.type === 'lead') out.leads.push(event.lead);
    else if (event.type === 'error') out.error = event.message;
    if (onEvent) onEvent(event);
  };

  try {
    await provider.chat({ session, sessionId: sessionKey, message, send, signal: sig, gym });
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
