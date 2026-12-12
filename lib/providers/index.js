// Picks the AI provider from env (AI_PROVIDER, else whichever key is set, else mock).
// Every provider exports the same interface: chat({ session, sessionId, message, send, signal, gym }),
// isTurnStart(historyEntry), MODEL. Keys are only read here and inside the providers.
const env = (k) => String(process.env[k] || '').trim();
const KEYS = { gemini: () => env('GEMINI_API_KEY') || env('GOOGLE_API_KEY'), claude: () => env('ANTHROPIC_API_KEY') };

let warning = null;
function pick() {
  const want = env('AI_PROVIDER').toLowerCase();
  if (want === 'mock') return 'mock';
  if (want) {
    if (!KEYS[want]) { warning = `AI_PROVIDER="${want}" is not one of gemini | claude | mock - falling back to MOCK mode.`; return 'mock'; }
    if (!KEYS[want]()) { warning = `AI_PROVIDER=${want} but its API key is not set - falling back to MOCK mode.`; return 'mock'; }
    return want;
  }
  if (KEYS.gemini()) return 'gemini';
  if (KEYS.claude()) return 'claude';
  return 'mock';
}

const name = pick();
const impl = require(`./${name}`);

/** "gemini-3.8-flash" -> "Gemini 3.8 Flash", "claude-haiku-5-5" -> "Claude Haiku 5.5". */
const pretty = (id) => id.replace(/-(\d+)-(\d+)$/, '-$1.$2').split('-').map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(' ');

module.exports = {
  name,
  mockMode: name === 'mock',
  model: impl.MODEL || null,
  label: impl.MODEL ? pretty(impl.MODEL) : 'Mock mode',
  chat: impl.chat,
  isTurnStart: impl.isTurnStart,
  warning,
  describe: () => (name === 'mock' ? 'Provider: MOCK (canned replies, no API calls)' : `Provider: ${name} with model ${impl.MODEL} (${impl.extra})`),
};
