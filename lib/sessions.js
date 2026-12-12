// In-memory per-session state (conversation history + mock-mode flow state).
// Map insertion order doubles as LRU order: every access re-inserts the entry.
const TTL_MS = 2 * 60 * 60 * 1000;
const MAX_SESSIONS = 1000;
const MAX_HISTORY = 40; // messages (user + assistant + tool results)

const store = new Map();

function get(id) {
  const now = Date.now();
  let s = store.get(id);
  if (s && now - s.lastSeen > TTL_MS) s = null;
  store.delete(id);
  if (!s) {
    while (store.size >= MAX_SESSIONS) store.delete(store.keys().next().value);
    s = { history: [], mock: null, busy: false }; // history is in the active provider's native format
  }
  s.lastSeen = now;
  store.set(id, s);
  return s;
}

function reset(id) {
  store.delete(id);
}

/**
 * Drop old messages from the front. The cut only lands where the provider's isTurnStart
 * says a plain user text turn begins, so tool call / tool result pairs are never split.
 */
function trimHistory(messages, isTurnStart) {
  if (messages.length <= MAX_HISTORY) return messages;
  let i = messages.length - MAX_HISTORY;
  while (i < messages.length && !isTurnStart(messages[i])) i++;
  return messages.slice(i);
}

setInterval(() => {
  const cutoff = Date.now() - TTL_MS;
  for (const [id, s] of store) if (s.lastSeen < cutoff && !s.busy) store.delete(id);
}, 10 * 60 * 1000).unref();

module.exports = { get, reset, trimHistory, MAX_HISTORY };
