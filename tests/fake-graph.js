// Tiny fake of the Graph API send endpoint for testing the WhatsApp channel offline.
// Run:  node tests/fake-graph.js   (PORT, default 4012), then start the app with GRAPH_API_BASE=http://localhost:4012
//   POST /{version}/{phone-number-id}/messages  -> recorded, returns a Graph-like success body
//   GET  /sent      -> recorded requests [{ path, auth, body }] (auth is "Bearer <redacted>", never the token)
//   DELETE /sent    -> clear
//   POST /fail-next?count=N -> the next N sends return 500 (to test retries)
const http = require('http');

const PORT = Number(process.env.PORT) || 4012;
let sent = [];
let failNext = 0;
let counter = 0;

const json = (res, status, obj) => { res.writeHead(status, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(obj)); };

http.createServer((req, res) => {
  const url = new URL(req.url, 'http://x');
  if (url.pathname === '/sent' && req.method === 'GET') return json(res, 200, sent);
  if (url.pathname === '/sent' && req.method === 'DELETE') { sent = []; return json(res, 200, { ok: true }); }
  if (url.pathname === '/fail-next' && req.method === 'POST') { failNext = Number(url.searchParams.get('count')) || 1; return json(res, 200, { ok: true }); }

  if (req.method === 'POST' && /^\/v\d+\.\d+\/[^/]+\/messages$/.test(url.pathname)) {
    let raw = '';
    req.on('data', (c) => { raw += c; });
    req.on('end', () => {
      if (failNext > 0) { failNext--; return json(res, 500, { error: { message: 'fake transient error', code: 1, type: 'OAuthException' } }); }
      let body;
      try { body = JSON.parse(raw); } catch { return json(res, 400, { error: { message: 'bad json', code: 100 } }); }
      const auth = String(req.headers.authorization || '');
      sent.push({ path: url.pathname, auth: /^Bearer \S+$/.test(auth) ? 'Bearer <redacted>' : auth ? 'malformed' : '', body, at: Date.now() });
      if (body.status === 'read') return json(res, 200, { success: true });
      const input = body.to || body.recipient;
      json(res, 200, { messaging_product: 'whatsapp', contacts: [{ input, wa_id: input }], messages: [{ id: `wamid.FAKE${++counter}` }] });
    });
    return;
  }
  json(res, 404, { error: { message: 'not found', code: 803 } });
}).listen(PORT, () => console.log(`fake Graph API on http://localhost:${PORT}`));
