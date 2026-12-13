// Claude provider: streams replies via @anthropic-ai/sdk and runs the shared booking tools.
// session.history holds Anthropic-native messages.
const AnthropicModule = require('@anthropic-ai/sdk');
const { buildSystemPrompt } = require('../prompt');
const { TOOLS: NEUTRAL_TOOLS, MAX_TOOL_ROUNDS, runTool, friendlyError, LIMIT_RESULT, stuckText } = require('../tools');
const { detectLang } = require('../lang');

// The installed SDK (v1.20.0) exposes the client class as `.default`; fall back to the module itself.
const Anthropic = AnthropicModule.default || AnthropicModule;

const MODEL = process.env.CLAUDE_MODEL || 'claude-haiku-5-5';
const EFFORTS = ['low', 'medium', 'high', 'xhigh', 'max'];
const EFFORT = EFFORTS.includes(process.env.CLAUDE_EFFORT) ? process.env.CLAUDE_EFFORT : 'low';
const MAX_TOKENS = 700;

let client;
// API key is read from env only; ANTHROPIC_BASE_URL is honoured by the SDK automatically.
const getClient = () => (client ||= new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY }));

const TOOLS = NEUTRAL_TOOLS.map((t) => ({ name: t.name, description: t.description, input_schema: t.parameters }));

/** A plain user text message: the only safe place to cut history (never splits tool_use/tool_result). */
const isTurnStart = (m) => m.role === 'user' && typeof m.content === 'string';

/**
 * Run one user turn. Only commits to session history if the whole turn succeeds,
 * so an aborted or failed turn never leaves a dangling tool_use behind.
 */
async function chat({ session, sessionId, message, send, signal, gym }) {
  const messages = [...session.history, { role: 'user', content: message }];
  const system = [{ type: 'text', text: buildSystemPrompt(gym, { channel: session.channel, contact: session.contact }), cache_control: { type: 'ephemeral' } }];

  try {
    for (let round = 0; ; round++) {
      const stream = getClient().messages.stream({
        model: MODEL, max_tokens: MAX_TOKENS, system, messages, tools: TOOLS,
        output_config: { effort: EFFORT },
      });
      const onAbort = () => stream.abort();
      signal.addEventListener('abort', onAbort);
      stream.on('text', (delta) => send({ type: 'text', text: delta })); // text only, never thinking
      let final;
      try {
        final = await stream.finalMessage();
      } finally {
        signal.removeEventListener('abort', onAbort);
      }

      const u = final.usage || {};
      console.log(`[claude] session=${sessionId.slice(0, 8)} round=${round} stop=${final.stop_reason} in=${u.input_tokens} out=${u.output_tokens} cache_read=${u.cache_read_input_tokens || 0} cache_write=${u.cache_creation_input_tokens || 0}`);

      // Thinking blocks must go back unchanged, so append the full content array untouched.
      messages.push({ role: 'assistant', content: final.content });
      if (final.stop_reason !== 'tool_use') break;
      const calls = final.content.filter((b) => b.type === 'tool_use');

      if (round + 1 >= MAX_TOOL_ROUNDS) {
        // Close the dangling tool_use so history stays valid, then stop.
        messages.push({ role: 'user', content: calls.map((b) => ({ type: 'tool_result', tool_use_id: b.id, is_error: true, content: LIMIT_RESULT })) });
        messages.push({ role: 'assistant', content: [{ type: 'text', text: '(stopped)' }] });
        send({ type: 'text', text: stuckText(detectLang(message)) });
        break;
      }

      const results = [];
      for (const block of calls) {
        const r = await runTool(block.name, block.input, sessionId, session);
        if (r.lead) send({ type: 'lead', lead: r.lead });
        results.push({ type: 'tool_result', tool_use_id: block.id, content: r.content, ...(r.is_error ? { is_error: true } : {}) });
      }
      messages.push({ role: 'user', content: results });
    }
    session.history = messages;
  } catch (err) {
    if (signal.aborted) return; // browser left; nothing to report
    console.error(`[claude] API error status=${err.status || '-'} ${err.name}: ${err.message}`);
    send({ type: 'error', message: friendlyError(err, detectLang(message)) });
  }
}

module.exports = { chat, isTurnStart, MODEL, EFFORT, TOOLS, extra: `effort: ${EFFORT}${process.env.ANTHROPIC_BASE_URL ? `, via ${process.env.ANTHROPIC_BASE_URL}` : ''}` };
