// Tiny fake of POST /v1[beta]/models/<model>:streamGenerateContent?alt=sse for testing the Gemini path offline.
// Run:  node tests/fake-gemini.js   then start the app with
//       AI_PROVIDER=gemini GEMINI_API_KEY=fake GEMINI_BASE_URL=http://localhost:4011 npm start
// GET /last-request returns a summary of the last request body received.
const http = require('http');

const PORT = Number(process.env.PORT) || 4011;
const SIGNATURE = 'fake-gemini-signature';
let lastRequest = null;
let counter = 0;

const partsOf = (c) => (c && Array.isArray(c.parts) ? c.parts : []);

function summarize(body, headers, model) {
  const contents = Array.isArray(body.contents) ? body.contents : [];
  const decls = (body.tools || []).flatMap((t) => t.functionDeclarations || []);
  const gen = body.generationConfig || {};
  const fr = contents.flatMap((c) => partsOf(c)).filter((p) => p.functionResponse).map((p) => p.functionResponse);
  return {
    model,
    systemInstructionText: partsOf(body.systemInstruction).map((p) => p.text || '').join('').length,
    languageRule: /Hinglish in Roman script/.test(partsOf(body.systemInstruction).map((p) => p.text || '').join('')),
    whatsappNote: /replying inside WhatsApp/.test(partsOf(body.systemInstruction).map((p) => p.text || '').join('')),
    functionDeclarations: decls.map((d) => d.name),
    usesParametersJsonSchema: decls.length > 0 && decls.every((d) => d.parametersJsonSchema && d.parametersJsonSchema.type === 'object'),
    maxOutputTokens: gen.maxOutputTokens,
    thinkingConfig: gen.thinkingConfig,
    contentCount: contents.length,
    // The model's functionCall part must come back with its thoughtSignature untouched.
    thoughtSignaturePassedBack: contents.some((c) => c.role === 'model' && partsOf(c).some((p) => p.functionCall && p.thoughtSignature === SIGNATURE)),
    thoughtPartPassedBack: contents.some((c) => c.role === 'model' && partsOf(c).some((p) => p.thought === true)),
    functionResponses: fr.map((f) => ({ id: f.id, name: f.name, hasResult: !!(f.response && 'result' in f.response) })),
    hasAutomaticFunctionCalling: 'automaticFunctionCalling' in body,
    hasApiKeyHeader: !!headers['x-goog-api-key'],
    receivedAt: new Date().toISOString(),
  };
}

function lastKind(contents) {
  const last = contents[contents.length - 1];
  if (!last || last.role !== 'user') return 'other';
  if (partsOf(last).some((p) => p.functionResponse)) return 'function_response';
  return /book|yes|confirm/i.test(partsOf(last).map((p) => p.text || '').join(' ')) ? 'book' : 'text';
}

const usage = { promptTokenCount: 1234, candidatesTokenCount: 42, thoughtsTokenCount: 17, totalTokenCount: 1293 };
const chunk = (parts, extra = {}) => ({ candidates: [{ content: { role: 'model', parts }, index: 0, ...extra }], modelVersion: 'fake', responseId: `resp_${counter}` });

function streamResponse(res, body) {
  const kind = lastKind(Array.isArray(body.contents) ? body.contents : []);
  counter++;
  res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive' });
  const send = (obj) => res.write(`data: ${JSON.stringify(obj)}\r\n\r\n`);

  send(chunk([{ text: 'The user wants help. ', thought: true }])); // must never reach the browser
  if (kind === 'book') {
    send(chunk([{ text: 'Booking that for you now. ' }]));
    send(chunk([{
      functionCall: { id: `fc_fake_${counter}`, name: 'book_free_trial', args: { name: 'Fake Tester', phone: '+91 98765 43210', preferred_slot: 'Tomorrow 7:00 AM', goal: 'Weight loss', language: 'English' } },
      thoughtSignature: SIGNATURE,
    }], { finishReason: 'STOP' }));
  } else {
    const text = kind === 'function_response' ? 'Your free trial is booked! Please bring ID, sports shoes and a towel.' : 'Hello from the fake Gemini server.';
    const words = text.match(/\S+\s*/g);
    words.forEach((w, i) => send(chunk([{ text: w }], i === words.length - 1 ? { finishReason: 'STOP' } : {})));
  }
  send({ ...chunk([{ text: '' }]), usageMetadata: usage });
  res.end();
}

const server = http.createServer((req, res) => {
  if (req.method === 'GET' && req.url === '/last-request') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify(lastRequest));
  }
  // SDK 3.9 calls /v1 by default (/v1beta when GOOGLE_GENAI_API_VERSION=beta), so accept both.
  const m = req.method === 'POST' && req.url.match(/^\/v1(?:beta)?\/models\/([^/:?]+):streamGenerateContent\?(?:.*&)?alt=sse(?:&|$)/);
  if (m) {
    let raw = '';
    req.on('data', (c) => { raw += c; });
    req.on('end', () => {
      let body;
      try { body = JSON.parse(raw); } catch {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify({ error: { code: 400, message: 'bad json', status: 'INVALID_ARGUMENT' } }));
      }
      lastRequest = summarize(body, req.headers, decodeURIComponent(m[1]));
      console.log('[fake-gemini]', JSON.stringify(lastRequest));
      const contents = Array.isArray(body.contents) ? body.contents : [];
      if (partsOf(contents[contents.length - 1]).some((p) => /FAKE_429/.test(p.text || ''))) {
        // Lets tests exercise the keyword fallback when the live AI is rate limited.
        res.writeHead(429, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify({ error: { code: 429, message: 'Resource exhausted (fake)', status: 'RESOURCE_EXHAUSTED' } }));
      }
      streamResponse(res, body);
    });
    return;
  }
  console.log('[fake-gemini] 404', req.method, req.url);
  res.writeHead(404, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify({ error: { code: 404, message: 'not found', status: 'NOT_FOUND' } }));
});

server.listen(PORT, () => console.log(`fake Gemini API on http://localhost:${PORT}`));
