// Tiny fake of POST /v1/messages (stream: true) for testing the LIVE code path offline.
// Run:  node tests/fake-anthropic.js   then start the app with
//       ANTHROPIC_API_KEY=fake ANTHROPIC_BASE_URL=http://localhost:4010 npm start
// GET /last-request returns a summary of the last request body received.
const http = require('http');

const PORT = Number(process.env.PORT) || 4010;
let lastRequest = null;
let counter = 0;

function summarize(body, headers) {
  const msgs = Array.isArray(body.messages) ? body.messages : [];
  return {
    model: body.model,
    stream: body.stream,
    max_tokens: body.max_tokens,
    output_config: body.output_config,
    hasSystem: Array.isArray(body.system) ? body.system.length > 0 : !!body.system,
    languageRule: /Hinglish in Roman script/.test(JSON.stringify(body.system || '')),
    systemCacheControl: Array.isArray(body.system) ? body.system[0] && body.system[0].cache_control : undefined,
    toolNames: (body.tools || []).map((t) => t.name),
    messageCount: msgs.length,
    hasTemperature: 'temperature' in body,
    hasTopP: 'top_p' in body,
    hasThinkingParam: 'thinking' in body,
    // True if an assistant message passed our thinking block back unchanged.
    thinkingPassedBack: msgs.some((m) => m.role === 'assistant' && Array.isArray(m.content) && m.content.some((b) => b.type === 'thinking' && b.signature === 'fake-signature')),
    hasApiKeyHeader: !!headers['x-api-key'],
    receivedAt: new Date().toISOString(),
  };
}

function lastUserKind(msgs) {
  const last = msgs[msgs.length - 1];
  if (!last || last.role !== 'user') return 'other';
  if (Array.isArray(last.content) && last.content.some((b) => b.type === 'tool_result')) return 'tool_result';
  const text = typeof last.content === 'string' ? last.content : (last.content || []).filter((b) => b.type === 'text').map((b) => b.text).join(' ');
  return /book|yes|confirm/i.test(text) ? 'book' : 'text';
}

function sse(res, event, data) {
  res.write(`event: ${event}\ndata: ${JSON.stringify({ type: event, ...data })}\n\n`);
}

function streamResponse(res, body) {
  const kind = lastUserKind(Array.isArray(body.messages) ? body.messages : []);
  const id = `msg_fake_${++counter}`;
  res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive' });

  sse(res, 'message_start', { message: { id, type: 'message', role: 'assistant', model: body.model, content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 1234, output_tokens: 1 } } });

  let index = 0;
  // A thinking block first, like adaptive thinking would produce.
  sse(res, 'content_block_start', { index, content_block: { type: 'thinking', thinking: '', signature: '' } });
  sse(res, 'content_block_delta', { index, delta: { type: 'thinking_delta', thinking: 'The user wants help. ' } });
  sse(res, 'content_block_delta', { index, delta: { type: 'signature_delta', signature: 'fake-signature' } });
  sse(res, 'content_block_stop', { index });
  index++;

  let stopReason = 'end_turn';
  if (kind === 'book') {
    sse(res, 'content_block_start', { index, content_block: { type: 'text', text: '' } });
    sse(res, 'content_block_delta', { index, delta: { type: 'text_delta', text: 'Booking that for you now. ' } });
    sse(res, 'content_block_stop', { index });
    index++;
    const input = JSON.stringify({ name: 'Fake Tester', phone: '+91 98765 43210', preferred_slot: 'Tomorrow 7:00 AM', goal: 'Weight loss', language: 'English' });
    sse(res, 'content_block_start', { index, content_block: { type: 'tool_use', id: `toolu_fake_${counter}`, name: 'book_free_trial', input: {} } });
    sse(res, 'content_block_delta', { index, delta: { type: 'input_json_delta', partial_json: input.slice(0, 30) } });
    sse(res, 'content_block_delta', { index, delta: { type: 'input_json_delta', partial_json: input.slice(30) } });
    sse(res, 'content_block_stop', { index });
    stopReason = 'tool_use';
  } else {
    const text = kind === 'tool_result' ? 'Your free trial is booked! Please bring ID, sports shoes and a towel.' : 'Hello from the fake Claude server.';
    sse(res, 'content_block_start', { index, content_block: { type: 'text', text: '' } });
    for (const word of text.match(/\S+\s*/g)) sse(res, 'content_block_delta', { index, delta: { type: 'text_delta', text: word } });
    sse(res, 'content_block_stop', { index });
  }

  sse(res, 'message_delta', { delta: { stop_reason: stopReason, stop_sequence: null }, usage: { output_tokens: 42 } });
  sse(res, 'message_stop', {});
  res.end();
}

const server = http.createServer((req, res) => {
  if (req.method === 'GET' && req.url === '/last-request') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify(lastRequest));
  }
  if (req.method === 'POST' && req.url.split('?')[0] === '/v1/messages') {
    let raw = '';
    req.on('data', (c) => { raw += c; });
    req.on('end', () => {
      let body;
      try { body = JSON.parse(raw); } catch {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify({ type: 'error', error: { type: 'invalid_request_error', message: 'bad json' } }));
      }
      lastRequest = summarize(body, req.headers);
      console.log('[fake-anthropic]', JSON.stringify(lastRequest));
      if (!body.stream) {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify({ type: 'error', error: { type: 'invalid_request_error', message: 'fake server only supports stream: true' } }));
      }
      streamResponse(res, body);
    });
    return;
  }
  res.writeHead(404, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify({ type: 'error', error: { type: 'not_found_error', message: 'not found' } }));
});

server.listen(PORT, () => console.log(`fake Anthropic API on http://localhost:${PORT}`));
