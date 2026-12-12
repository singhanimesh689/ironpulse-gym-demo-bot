// Lead storage: a JSON array on disk. Writes are serialised through a promise
// queue and done atomically (write temp file, then rename).
const fs = require('fs/promises');
const path = require('path');
const crypto = require('crypto');

// Optional MongoDB storage (e.g. MongoDB Atlas free tier): set MONGODB_URI. Without it, leads go to the JSON file.
const USE_MONGO = !!process.env.MONGODB_URI;
let collPromise;
function collection() {
  if (!collPromise) {
    const { MongoClient } = require('mongodb');
    collPromise = new MongoClient(process.env.MONGODB_URI, { serverSelectionTimeoutMS: 8000 }).connect()
      .then(async (client) => {
        const c = client.db(process.env.MONGODB_DB || 'ironpulse_demo').collection('leads');
        await c.createIndex({ createdAt: -1 });
        return c;
      })
      .catch((err) => { collPromise = undefined; throw err; });
  }
  return collPromise;
}

const LEADS_FILE = path.resolve(process.env.LEADS_FILE || path.join(__dirname, '..', 'data', 'leads.json'));

let queue = Promise.resolve();
// Run fn after every previously queued operation, so reads never see a half-done write.
function enqueue(fn) {
  const run = queue.then(fn, fn);
  queue = run.catch(() => {});
  return run;
}

async function readAll() {
  let raw;
  try {
    raw = await fs.readFile(LEADS_FILE, 'utf8');
  } catch (err) {
    if (err.code === 'ENOENT') return [];
    throw err;
  }
  try {
    const data = JSON.parse(raw);
    return Array.isArray(data) ? data : [];
  } catch {
    // Keep the corrupt file for manual recovery instead of overwriting it.
    const backup = `${LEADS_FILE}.corrupt-${Date.now()}`;
    await fs.rename(LEADS_FILE, backup);
    console.warn(`[leads] ${LEADS_FILE} was not valid JSON - moved to ${backup}`);
    return [];
  }
}

async function writeAll(leads) {
  await fs.mkdir(path.dirname(LEADS_FILE), { recursive: true });
  const tmp = `${LEADS_FILE}.${process.pid}.${Date.now()}.tmp`;
  await fs.writeFile(tmp, JSON.stringify(leads, null, 2));
  await fs.rename(tmp, LEADS_FILE);
}

/** Indian mobile: strip spaces/dashes, +91/91/0 prefix; must be 10 digits starting 6-9. Returns null if invalid. */
function normalizePhone(input) {
  let digits = String(input || '').replace(/[\s\-().]/g, '');
  if (digits.startsWith('+91')) digits = digits.slice(3);
  else if (digits.length === 12 && digits.startsWith('91')) digits = digits.slice(2);
  else if (digits.length === 11 && digits.startsWith('0')) digits = digits.slice(1);
  return /^[6-9]\d{9}$/.test(digits) ? digits : null;
}

/** Lead source fields from a chat session (channel/contact are set by lib/chat-core.js). */
const leadSource = (session) => (session && session.channel === 'whatsapp'
  ? { source: 'whatsapp', contact: session.contact || '' }
  : { source: 'web', contact: '' });

const clean =(v, max = 200) => String(v ?? '').replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, max);

/** Save a lead. Caller must validate first; this only sanitises. */
function saveLead({ type, name, phone, preferredSlot, goal, language, sessionId, source, contact }) {
  const lead = {
    id: crypto.randomUUID(),
    createdAt: new Date().toISOString(),
    type: type === 'callback' ? 'callback' : 'trial',
    name: clean(name, 80),
    phone: clean(phone, 20),
    preferredSlot: clean(preferredSlot, 120),
    goal: clean(goal, 200),
    language: clean(language, 30),
    sessionId: clean(sessionId, 64),
    source: source === 'whatsapp' ? 'whatsapp' : 'web',
    contact: clean(contact, 64), // WhatsApp number or BSUID; '' for web
  };
  return enqueue(async () => {
    if (USE_MONGO) { await (await collection()).insertOne({ ...lead }); return lead; }
    const leads = await readAll();
    leads.push(lead);
    await writeAll(leads);
    return lead;
  });
}

/** All leads, newest first. */
function listLeads() {
  return enqueue(async () => {
    const leads = USE_MONGO
      ? await (await collection()).find({}, { projection: { _id: 0 } }).toArray()
      : await readAll();
    // Leads saved before the WhatsApp channel existed have no source/contact.
    for (const l of leads) { l.source ||= 'web'; l.contact ??= ''; }
    return leads.sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
  });
}

const CSV_FIELDS = ['createdAt', 'type', 'name', 'phone', 'preferredSlot', 'goal', 'language', 'source', 'contact', 'sessionId', 'id'];
function csvCell(v) {
  let s = String(v ?? '');
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`; // block spreadsheet formula injection
  return `"${s.replace(/"/g, '""')}"`;
}
function toCSV(leads) {
  return [CSV_FIELDS.join(','), ...leads.map((l) => CSV_FIELDS.map((f) => csvCell(l[f])).join(','))].join('\r\n') + '\r\n';
}

module.exports = { USE_MONGO, LEADS_FILE, normalizePhone, leadSource, saveLead, listLeads, toCSV };
