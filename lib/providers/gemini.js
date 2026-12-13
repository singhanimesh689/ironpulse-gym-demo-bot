// Gemini provider: streams replies via @google/genai (classic generateContent API) and runs
// the shared booking tools. session.history holds Gemini-native Content objects.
const { GoogleGenAI, ThinkingLevel } = require('@google/genai');
const { buildSystemPrompt } = require('../prompt');
const { TOOLS, MAX_TOOL_ROUNDS, runTool, friendlyError, LIMIT_RESULT, stuckText } = require('../tools');
const { detectLang, pick } = require('../lang');

const EMPTY_TURN = {
  en: "Sorry, I can't answer that one. Ask me about plans, timings or a free trial.",
  hinglish: 'Sorry, iska jawab main nahi de sakta. Plans, timings ya free trial ke baare mein poochho.',
  hi: 'माफ़ कीजिए, इसका जवाब मैं नहीं दे सकता। प्लान, समय या फ्री ट्रायल के बारे में पूछें।',
};

const MODEL = process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite';
// ThinkingLevel in SDK 3.9: MINIMAL | LOW | MEDIUM | HIGH | XHIGH.
const THINKING = ThinkingLevel[String(process.env.GEMINI_THINKING || 'low').trim().toUpperCase()] || ThinkingLevel.LOW;
// Thinking tokens share this budget, so leave headroom above the ~700 reply tokens Claude gets.
const MAX_TOKENS = 2048;

let client;
const getClient = () => (client ||= new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY,
  ...(process.env.GEMINI_BASE_URL ? { httpOptions: { baseUrl: process.env.GEMINI_BASE_URL } } : {}),
}));

// parametersJsonSchema takes plain JSON schema, so the neutral defs pass through unchanged.
const DECLARATIONS = TOOLS.map((t) => ({ name: t.name, description: t.description, parametersJsonSchema: t.parameters }));

/** A plain user text turn: the only safe place to cut history (never splits functionCall/functionResponse). */
const isTurnStart = (c) => c.role === 'user' && Array.isArray(c.parts) && c.parts.every((p) => typeof p.text === 'string');

const functionResponse = (fc, r) => ({
  functionResponse: { ...(fc.id ? { id: fc.id } : {}), name: fc.name, response: r.is_error ? { error: r.content } : { result: r.content } },
});

/** Run one user turn. History is only committed if the whole turn succeeds. */
async function chat({ session, sessionId, message, send, signal, gym }) {
  const lang = detectLang(message); // for our own fallback/error texts; the model picks its reply language itself
  const contents = [...session.history, { role: 'user', parts: [{ text: message }] }];
  const config = {
    systemInstruction: buildSystemPrompt(gym, { channel: session.channel, contact: session.contact }),
    tools: [{ functionDeclarations: DECLARATIONS }],
    maxOutputTokens: MAX_TOKENS,
    thinkingConfig: { thinkingLevel: THINKING },
    abortSignal: signal,
  };

  let leadSaved = false;
  try {
    for (let round = 0; ; round++) {
      // Retry transient overloads (503/500/504) a couple of times, but only if nothing was streamed yet.
      let parts, usage, finish;
      for (let attempt = 0; ; attempt++) {
        parts = []; // every part from every chunk, as received (keeps thoughtSignature fields)
        usage = {};
        finish = undefined;
        let streamedText = false;
        try {
          const stream = await getClient().models.generateContentStream({ model: MODEL, contents, config });
          for await (const chunk of stream) {
            const cand = chunk.candidates && chunk.candidates[0];
            for (const p of (cand && cand.content && cand.content.parts) || []) {
              parts.push(p);
              if (p.text && !p.thought) { streamedText = true; send({ type: 'text', text: p.text }); }
            }
            if (chunk.usageMetadata) usage = chunk.usageMetadata;
            if (cand && cand.finishReason) finish = cand.finishReason;
          }
          break;
        } catch (e) {
          const transient = [500, 503, 504].includes(e && e.status);
          if (signal.aborted || streamedText || !transient || attempt >= 2) throw e;
          console.warn(`[gemini] transient ${e.status}, retrying (${attempt + 1}/2)`);
          await new Promise((r) => setTimeout(r, 1500 * (attempt + 1)));
        }
      }
      if (signal.aborted) return;

      console.log(`[gemini] session=${sessionId.slice(0, 8)} round=${round} finish=${finish || '-'} in=${usage.promptTokenCount} out=${usage.candidatesTokenCount} thoughts=${usage.thoughtsTokenCount || 0} cached=${usage.cachedContentTokenCount || 0}`);

      if (!parts.length) {
        // e.g. safety block: an empty model turn would make history invalid, so drop this turn.
        send({ type: 'text', text: pick(EMPTY_TURN, lang) });
        return;
      }
      contents.push({ role: 'model', parts });
      const calls = parts.filter((p) => p.functionCall).map((p) => p.functionCall);
      if (!calls.length) break;

      if (round + 1 >= MAX_TOOL_ROUNDS) {
        // Answer the dangling calls so history stays valid, then stop.
        contents.push({ role: 'user', parts: calls.map((fc) => functionResponse(fc, { is_error: true, content: LIMIT_RESULT })) });
        contents.push({ role: 'model', parts: [{ text: '(stopped)' }] });
        send({ type: 'text', text: stuckText(lang) });
        break;
      }

      const responses = [];
      for (const fc of calls) {
        const r = await runTool(fc.name, fc.args, sessionId, session);
        if (r.lead) { leadSaved = true; send({ type: 'lead', lead: r.lead }); }
        responses.push(functionResponse(fc, r));
      }
      contents.push({ role: 'user', parts: responses });
    }
    session.history = contents;
  } catch (err) {
    if (signal.aborted) return; // browser left; nothing to report
    console.error(`[gemini] API error status=${err.status || '-'} ${err.name}: ${String(err.message).slice(0, 300)}`);
    if (leadSaved) {
      // The tool already saved the lead; only the follow-up wording failed. Confirm anyway and keep history valid.
      const text = 'Your request has been saved \u2713 The owner will contact you on the number you shared.';
      send({ type: 'text', text });
      session.history = [...contents, { role: 'model', parts: [{ text }] }];
      return;
    }
    send({ type: 'error', message: friendlyError(err, lang) });
  }
}

module.exports = { chat, isTurnStart, MODEL, DECLARATIONS, extra: `thinking: ${THINKING}${process.env.GEMINI_BASE_URL ? `, via ${process.env.GEMINI_BASE_URL}` : ''}` };
