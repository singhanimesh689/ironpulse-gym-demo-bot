// Runs the test suites against mock mode and each fake provider: spawns the fake API(s) + the app on
// spare ports with a temp LEADS_FILE, runs the tests, tears everything down. Exits non-zero on any failure.
// Ports: FAKES_BASE_PORT (default 5100) + 1.. (3 per run: fake AI, app, fake Graph).
const { spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const BASE_PORT = Number(process.env.FAKES_BASE_PORT) || 5100;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Real keys/URLs from the parent env or .env must never reach the app under test; dotenv won't
// override vars that are already set, so blank them explicitly.
const SCRUB = {
  GEMINI_API_KEY: '', GOOGLE_API_KEY: '', ANTHROPIC_API_KEY: '', GEMINI_BASE_URL: '', ANTHROPIC_BASE_URL: '', TRUST_PROXY: '', MONGODB_URI: '',
  WHATSAPP_TOKEN: '', WHATSAPP_PHONE_NUMBER_ID: '', WHATSAPP_VERIFY_TOKEN: '', WHATSAPP_APP_SECRET: '', WHATSAPP_API_VERSION: '', WHATSAPP_MARK_READ: '', GRAPH_API_BASE: '',
};
// Test-only WhatsApp values (shared by the app and tests/run-whatsapp-tests.js).
const WA_ENV = {
  WHATSAPP_TOKEN: 'fake-wa-token', WHATSAPP_PHONE_NUMBER_ID: '1234567890', WHATSAPP_VERIFY_TOKEN: 'fake-verify-token',
  WHATSAPP_APP_SECRET: 'fake-app-secret', WHATSAPP_API_VERSION: 'v26.0', GRAPH_API_BASE: 'GRAPH',
};

const RUNS = [
  { name: 'mock', fake: null, env: { AI_PROVIDER: 'mock' } },
  { name: 'claude-fake', fake: 'fake-anthropic.js', env: { AI_PROVIDER: 'claude', ANTHROPIC_API_KEY: 'fake-key', ANTHROPIC_BASE_URL: 'URL' } },
  { name: 'gemini-fake', fake: 'fake-gemini.js', env: { AI_PROVIDER: 'gemini', GEMINI_API_KEY: 'fake-key', GEMINI_BASE_URL: 'URL' } },
  { name: 'whatsapp', fake: null, graph: true, tests: 'run-whatsapp-tests.js', env: { AI_PROVIDER: 'mock', ...WA_ENV } },
  { name: 'whatsapp-gemini-fake', fake: 'fake-gemini.js', graph: true, tests: 'run-whatsapp-tests.js', env: { AI_PROVIDER: 'gemini', GEMINI_API_KEY: 'fake-key', GEMINI_BASE_URL: 'URL', ...WA_ENV } },
  { name: 'unconfigured', fake: null, tests: 'run-whatsapp-tests.js', testEnv: { WA_MODE: 'unconfigured' }, env: { AI_PROVIDER: 'mock' } },
  // Member-management demo: plain-code answers, so the gemini-fake run proves the AI is never called for member intents.
  { name: 'members', fake: null, tests: 'run-member-tests.js', env: { AI_PROVIDER: 'mock' } },
  { name: 'members-gemini-fake', fake: 'fake-gemini.js', tests: 'run-member-tests.js', env: { AI_PROVIDER: 'gemini', GEMINI_API_KEY: 'fake-key', GEMINI_BASE_URL: 'URL' } },
];

function start(file, env, tag) {
  const child = spawn(process.execPath, [path.join(__dirname, file)], { cwd: ROOT, env: { ...process.env, ...SCRUB, ...env }, stdio: ['ignore', 'pipe', 'pipe'] });
  let log = '';
  child.stdout.on('data', (d) => { log += d; });
  child.stderr.on('data', (d) => { log += d; });
  child.log = () => log.split('\n').map((l) => `  [${tag}] ${l}`).join('\n');
  return child;
}

async function waitFor(url) {
  for (let i = 0; i < 50; i++) {
    if (await fetch(url).then(() => true, () => false)) return true;
    await sleep(100);
  }
  return false;
}

async function runOne(run, i) {
  const fakePort = BASE_PORT + 1 + i * 3;
  const appPort = fakePort + 1;
  const graphPort = fakePort + 2;
  const fakeUrl = `http://127.0.0.1:${fakePort}`;
  const appUrl = `http://127.0.0.1:${appPort}`;
  const graphUrl = `http://127.0.0.1:${graphPort}`;
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), `gym-${run.name}-`));
  const env = Object.fromEntries(Object.entries(run.env).map(([k, v]) => [k, v === 'URL' ? fakeUrl : v === 'GRAPH' ? graphUrl : v]));
  console.log(`\n===== ${run.name}: ${run.fake ? `fake on ${fakePort}, ` : ''}app on ${appPort}${run.graph ? `, fake Graph on ${graphPort}` : ''} =====`);

  const none = { log: () => '', kill() {} };
  const children = [];
  try {
    const fake = run.fake ? start(run.fake, { PORT: String(fakePort) }, 'fake') : none;
    children.push(fake);
    if (run.fake && !(await waitFor(`${fakeUrl}/last-request`))) throw Object.assign(new Error('fake server did not start'), { child: fake });
    const graph = run.graph ? start('fake-graph.js', { PORT: String(graphPort) }, 'graph') : none;
    children.push(graph);
    if (run.graph && !(await waitFor(`${graphUrl}/sent`))) throw Object.assign(new Error('fake Graph did not start'), { child: graph });
    const app = start('../server.js', { ...env, PORT: String(appPort), LEADS_FILE: path.join(tmp, 'leads.json'), ADMIN_PASSWORD: 'fake-test-pass' }, 'app');
    children.push(app);
    if (!(await waitFor(`${appUrl}/health`))) throw Object.assign(new Error('app did not start'), { child: app });

    const code = await new Promise((resolve) => {
      spawn(process.execPath, [path.join(__dirname, run.tests || 'run-tests.js')], {
        cwd: ROOT, stdio: 'inherit',
        env: { ...process.env, ...SCRUB, ...(run.graph ? WA_ENV : {}), BASE_URL: appUrl, FAKE_URL: fakeUrl, GRAPH_URL: graphUrl, TEST_PROVIDER: run.name, ADMIN_PASSWORD: 'fake-test-pass', ...run.testEnv },
      }).on('exit', resolve);
    });
    if (code !== 0) console.log(`\n--- logs (${run.name}) ---\n${children.map((c) => c.log()).join('\n')}`);
    return code === 0;
  } catch (err) {
    console.log(`FAIL  ${run.name}: ${err.message}${err.child ? `\n${err.child.log()}` : ''}`);
    return false;
  } finally {
    for (const c of children) c.kill();
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

(async () => {
  const only = process.argv.slice(2); // e.g. `node tests/run-fakes.js whatsapp unconfigured`
  const results = [];
  for (const [i, run] of RUNS.entries()) if (!only.length || only.includes(run.name)) results.push([run.name, await runOne(run, i)]);
  console.log('\n===== summary =====');
  for (const [name, ok] of results) console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}`);
  process.exit(results.length && results.every(([, ok]) => ok) ? 0 : 1);
})();
