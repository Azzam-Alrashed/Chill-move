// Mock Bridge: implements docs/BRIDGE_API.md v0.1 with a fake agent. FOR LOCAL DEVELOPMENT ONLY.
// Deliberately skips the spec's security requirements: no TLS (plain http/ws), the token is compared
// with ===, not in constant time, and there is no rate limiting of failed attempts. Never expose it
// beyond this machine or a trusted LAN.
// Run: npm run mock   (PORT=8787 TOKEN=dev by default)
const http = require('http');
const fs = require('fs');
const path = require('path');
const { Server: WebSocketServer } = require('ws');

const PORT = Number(process.env.PORT || 8787);
const TOKEN = process.env.TOKEN || 'dev';
const TICK_MS = Number(process.env.TICK_MS) || 1500; // fake agent step interval
const FRAME_MS = Number(process.env.FRAME_MS) || 200; // screen frame interval (5 fps)
const FRAME = fs.readFileSync(path.join(__dirname, '../assets/icon.png')).toString('base64');

const sessions = new Map(); // id -> session
let activeId = null;
const devices = new Map(); // pushToken -> { platform, hostId }

// FR-16: which events push, per phone (keyed by push token, like devices), so one phone muting
// doesn't silence another. Missing entry = all on.
const NOTIFY_KEYS = ['approval', 'done', 'failed'];
const NOTIFY_DEFAULTS = { approval: true, done: true, failed: true };
const notifyPrefs = new Map(); // pushToken -> prefs
const prefsFor = token => ({ ...NOTIFY_DEFAULTS, ...notifyPrefs.get(token) });

// FR-13: a takeover with no input for this long hands control back automatically.
const TAKEOVER_IDLE_MS = Number(process.env.TAKEOVER_IDLE_MS) || 3 * 60 * 1000;
// Application-level heartbeat on session sockets: RN can't see protocol pings, so the client watches these.
const PING_MS = Number(process.env.PING_MS) || 20000;
const isPlainObject = b => !!b && typeof b === 'object' && !Array.isArray(b);

// FR-12: push via Expo push service. Skipped when no devices are registered or the event is muted (FR-16).
// `event` outside NOTIFY_KEYS (e.g. 'takeover') can't be muted.
// NFR-2: pushes travel through Expo/APNs/FCM and show on the lock screen, so they carry only a
// generic title. No prompt, step or approval text. The app fetches details after it opens.
async function push(s, event, title, body) {
  const targets = [...devices].filter(([to]) => !NOTIFY_KEYS.includes(event) || prefsFor(to)[event]);
  if (!targets.length) return console.log('push skipped', event);
  const tokens = targets.map(([to]) => to);
  const messages = targets.map(([to, d]) => ({ to, title, ...(body && { body }), sound: 'default', priority: 'high', data: { sessionId: s.id, hostId: d.hostId } }));
  try {
    const r = await fetch(process.env.PUSH_URL || 'https://exp.host/--/api/v2/push/send', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(messages) });
    console.log('push', title, r.status);
    const { data = [] } = await r.json().catch(() => ({}));
    data.forEach((t, i) => { if (t.details?.error === 'DeviceNotRegistered') { devices.delete(tokens[i]); notifyPrefs.delete(tokens[i]); } });
  } catch (e) { console.log('push failed', e.message); }
}

// FR-15: per-host approval rules. Step tuples: [summary, action, category?]
const RULE_KEYS = ['purchases', 'messages', 'deletions', 'credentials', 'everyAction'];
let rules = { purchases: true, messages: true, deletions: true, credentials: true, everyAction: false };
const needsApproval = (action, category) => (category && rules[category]) || (rules.everyAction && !!action);

const FAKE_STEPS = [
  ['Taking a screenshot to see the desktop', 'screenshot()'],
  ['Opening the browser', 'click(40, 880)'],
  ['Focusing the address bar', 'key("cmd+l")'],
  ['Typing the search', 'type("restaurants near me")'],
  ['Submitting', 'key("Enter")'],
  ['Reading results', 'scroll(0, 400)'],
  ['Submitting a booking form', 'click(612, 540)', 'purchases'],
  ['Sending confirmation email', 'key("cmd+enter")', 'messages'],
  ['Task complete', null],
];

const send = (res, code, body) => {
  res.writeHead(code, { 'Content-Type': 'application/json' });
  res.end(body === undefined ? '' : JSON.stringify(body));
};
const err = (res, code, c, message) => send(res, code, { error: { code: c, message } });
const readBody = req => new Promise(r => { let d = ''; req.on('data', c => (d += c)); req.on('end', () => { try { r(JSON.parse(d || '{}')); } catch { r(null); } }); });

const broadcast = (s, ev) => s.clients.forEach(ws => ws.readyState === 1 && ws.send(JSON.stringify(ev)));
const setStatus = (s, status) => {
  s.status = status;
  if (['done', 'failed', 'stopped'].includes(status)) { s.pending = null; /* an ended session can't be approved back to life */ clearTimeout(s.idleTimer); s.endedAt = Date.now(); clearInterval(s.timer); clearInterval(s.frames); if (activeId === s.id) activeId = null; }
  broadcast(s, { type: 'status', status });
  if (status === 'done') push(s, 'done', 'Task finished', null);
  if (status === 'failed') push(s, 'failed', 'Task failed', null);
};

function tick(s) {
  if (s.status !== 'running') return;
  // Mock-only: a prompt containing "fail" makes the fake agent fail after a few steps, to exercise
  // the 'failed' status, its push and its UI.
  if (/fail/i.test(s.prompt) && s.cursor === 3) { addStep(s, 'Mock failure: the prompt contains "fail"'); return setStatus(s, 'failed'); }
  const def = FAKE_STEPS[s.cursor];
  if (!def) return setStatus(s, 'done');
  const [summary, action, category] = def;
  if (needsApproval(action, category) && !s.approvedAt?.[s.cursor]) {
    s.pending = { id: `a_${s.cursor}`, description: summary, cursor: s.cursor };
    setStatus(s, 'awaiting_approval');
    push(s, 'approval', 'Approval needed', null);
    return broadcast(s, { type: 'approval', request: { id: s.pending.id, description: s.pending.description } });
  }
  const step = { id: `st_${s.steps.length + 1}`, at: Date.now(), summary, ...(action && { action }), screenshotUrl: `/sessions/${s.id}/steps/st_${s.steps.length + 1}/screenshot` };
  s.steps.push(step);
  s.cursor++;
  broadcast(s, { type: 'step', step });
}

// FR-13 takeover lifecycle. endTakeover restores the status from before takeover (a paused agent stays paused).
function addStep(s, summary, extra = {}) {
  const step = { id: `st_${s.steps.length + 1}`, at: Date.now(), summary, ...extra };
  s.steps.push(step); broadcast(s, { type: 'step', step });
  return step;
}
function armIdle(s) {
  clearTimeout(s.idleTimer);
  s.idleTimer = setTimeout(() => {
    if (!s.takeover) return;
    endTakeover(s, 'Takeover timed out: control handed back');
    push(s, 'takeover', 'Takeover ended', null);
  }, TAKEOVER_IDLE_MS);
}
function startTakeover(s, clientId) {
  s.takeover = true; s.takeoverBy = clientId; s.beforeTakeover = s.status;
  broadcast(s, { type: 'takeover', enabled: true });
  addStep(s, 'User took over');
  setStatus(s, 'paused');
  armIdle(s);
}
function endTakeover(s, summary, status = s.beforeTakeover || 'running') {
  clearTimeout(s.idleTimer);
  s.takeover = false; s.takeoverBy = null; s.beforeTakeover = null;
  broadcast(s, { type: 'takeover', enabled: false });
  if (summary) addStep(s, summary);
  if (status !== s.status) setStatus(s, status);
}

function startSession(prompt) {
  const id = `s_${Date.now().toString(36)}`;
  const s = { id, prompt, status: 'running', createdAt: Date.now(), endedAt: null, steps: [], cursor: 0, clients: new Set(), pending: null, approvedAt: {}, takeover: false, takeoverBy: null, beforeTakeover: null, idleTimer: null };
  s.steps.push({ id: 'st_0', at: Date.now(), summary: `Received task: ${prompt}` });
  s.timer = setInterval(() => tick(s), TICK_MS);
  s.frames = setInterval(() => (s.status === 'running' || s.takeover) && broadcast(s, { type: 'frame', data: FRAME }), FRAME_MS);
  sessions.set(id, s);
  activeId = id;
  return s;
}

const pub = s => ({ id: s.id, prompt: s.prompt, status: s.status, createdAt: s.createdAt, endedAt: s.endedAt });

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  console.log(req.method, url.pathname);
  if (req.headers.authorization !== `Bearer ${TOKEN}`) return err(res, 401, 'unauthorized', 'Bad token');
  const p = url.pathname.split('/').filter(Boolean);
  const s = p[0] === 'sessions' && p[1] ? sessions.get(p[1]) : null;

  if (req.method === 'GET' && url.pathname === '/status')
    return send(res, 200, { status: activeId ? 'busy' : 'online', version: '0.1.0-mock', activeSessionId: activeId });

  if (req.method === 'DELETE' && p[0] === 'devices' && p.length === 2) {
    let token;
    try { token = decodeURIComponent(p[1]); } catch { return err(res, 400, 'bad_request', 'Malformed token'); }
    devices.delete(token);
    notifyPrefs.delete(token);
    return send(res, 204);
  }
  if (url.pathname === '/notifications') {
    if (req.method === 'GET') {
      const token = url.searchParams.get('pushToken');
      if (!token) return err(res, 400, 'bad_request', 'pushToken query parameter required');
      return send(res, 200, prefsFor(token));
    }
    if (req.method === 'PUT') {
      const b = await readBody(req);
      if (!isPlainObject(b) || typeof b.pushToken !== 'string' || !b.pushToken) return err(res, 400, 'bad_request', 'Body must be an object with pushToken');
      const { pushToken, ...prefs } = b;
      if (Object.entries(prefs).some(([k, v]) => !NOTIFY_KEYS.includes(k) || typeof v !== 'boolean'))
        return err(res, 400, 'bad_request', `notifications must be booleans for: ${NOTIFY_KEYS.join(', ')}`);
      notifyPrefs.set(pushToken, { ...prefsFor(pushToken), ...prefs });
      return send(res, 200, prefsFor(pushToken));
    }
  }

  if (url.pathname === '/rules') {
    if (req.method === 'GET') return send(res, 200, rules);
    if (req.method === 'PUT') {
      const b = await readBody(req);
      if (!b || typeof b !== 'object' || Array.isArray(b) || Object.entries(b).some(([k, v]) => !RULE_KEYS.includes(k) || typeof v !== 'boolean'))
        return err(res, 400, 'bad_request', `rules must be booleans for: ${RULE_KEYS.join(', ')}`);
      rules = { ...rules, ...b };
      return send(res, 200, rules);
    }
  }

  if (req.method === 'POST' && url.pathname === '/devices') {
    const b = await readBody(req);
    if (typeof b?.pushToken !== 'string' || !b.pushToken) return err(res, 400, 'bad_request', 'pushToken required');
    if (typeof b.hostId !== 'string' || !b.hostId) return err(res, 400, 'bad_request', 'hostId required: a push without it opens nothing when tapped');
    devices.set(b.pushToken, { platform: b.platform, hostId: b.hostId });
    console.log('device registered', b.platform);
    return send(res, 204);
  }

  if (p[0] === 'sessions' && p.length === 1) {
    if (req.method === 'GET') {
      const rawLimit = url.searchParams.get('limit'), rawBefore = url.searchParams.get('before');
      const limit = rawLimit === null ? 20 : Number(rawLimit);
      if (!Number.isInteger(limit) || limit < 1 || limit > 100) return err(res, 400, 'bad_request', 'limit must be an integer from 1 to 100');
      const before = rawBefore === null ? Infinity : Number(rawBefore);
      if (Number.isNaN(before)) return err(res, 400, 'bad_request', 'before must be a createdAt timestamp');
      return send(res, 200, { sessions: [...sessions.values()].filter(x => x.createdAt < before).sort((a, b) => b.createdAt - a.createdAt).slice(0, limit).map(pub) });
    }
    if (req.method === 'POST') {
      const b = await readBody(req);
      if (!b || !b.prompt?.trim()) return err(res, 400, 'bad_request', 'prompt required');
      if (activeId) return err(res, 409, 'busy', 'A session is already running');
      return send(res, 201, pub(startSession(b.prompt.trim())));
    }
  }

  if (p[0] === 'sessions' && p[1]) {
    if (!s) return err(res, 404, 'not_found', 'Unknown session');
    const ended = ['done', 'failed', 'stopped'].includes(s.status);
    if (req.method === 'GET' && p.length === 2) return send(res, 200, { ...pub(s), steps: s.steps });
    if (req.method === 'GET' && p[2] === 'steps' && p[4] === 'screenshot') {
      if (!s.steps.some(st => st.id === p[3] && st.screenshotUrl)) return err(res, 404, 'not_found', 'No screenshot for that step');
      res.writeHead(200, { 'Content-Type': 'image/png' });
      return res.end(Buffer.from(FRAME, 'base64'));
    }
    if (req.method === 'POST' && p[2] === 'message') {
      const b = await readBody(req);
      if (!b?.text?.trim()) return err(res, 400, 'bad_request', 'text required');
      if (ended) return err(res, 409, 'invalid_state', 'Session ended');
      const step = { id: `st_${s.steps.length + 1}`, at: Date.now(), summary: `User: ${b.text.trim()}` };
      s.steps.push(step); broadcast(s, { type: 'step', step });
      return send(res, 204);
    }
    // FR-13: manual takeover. While on, the agent is paused and the user drives input.
    if (req.method === 'POST' && p[2] === 'takeover') {
      const b = await readBody(req);
      if (typeof b?.enabled !== 'boolean') return err(res, 400, 'bad_request', 'enabled must be boolean');
      if (ended) return err(res, 409, 'invalid_state', 'Session ended');
      const clientId = req.headers['x-client-id'];
      if (!clientId) return err(res, 400, 'bad_request', 'X-Client-Id header required');
      if (b.enabled && s.status === 'awaiting_approval') return err(res, 409, 'invalid_state', 'Answer the pending approval first');
      if (s.takeover && s.takeoverBy !== clientId) return err(res, 409, 'not_owner', 'Another phone is in control');
      if (b.enabled && !s.takeover) startTakeover(s, clientId);
      else if (!b.enabled && s.takeover) endTakeover(s, 'User handed control back');
      return send(res, 200, { status: s.status, takeover: s.takeover });
    }
    if (req.method === 'POST' && p[2] === 'input') {
      if (!s.takeover) return err(res, 409, 'invalid_state', 'Take over first');
      if (req.headers['x-client-id'] !== s.takeoverBy) return err(res, 409, 'not_owner', 'Another phone is in control');
      const b = await readBody(req);
      let action;
      if (b?.kind === 'click' && [b.x, b.y].every(v => typeof v === 'number' && v >= 0 && v <= 1)) action = `click(${b.x.toFixed(3)}, ${b.y.toFixed(3)})`;
      else if (b?.kind === 'type' && typeof b.text === 'string' && b.text) action = `type(${[...b.text].length} chars)`; // never record typed text: may be a password or code
      else if (b?.kind === 'key' && typeof b.key === 'string' && b.key) action = `key(${JSON.stringify(b.key)})`;
      else return err(res, 400, 'bad_request', 'Expected {kind:"click",x,y in 0..1} | {kind:"type",text} | {kind:"key",key}');
      addStep(s, 'User input', { action, screenshotUrl: `/sessions/${s.id}/steps/st_${s.steps.length + 1}/screenshot` });
      armIdle(s);
      return send(res, 204);
    }
    if (req.method === 'POST' && ['pause', 'resume', 'stop'].includes(p[2])) {
      if (p[2] === 'resume' && s.takeover) return err(res, 409, 'invalid_state', 'End takeover to resume');
      if (ended && p[2] === 'stop') return send(res, 200, { status: s.status }); // kill switch is idempotent
      if (ended) return err(res, 409, 'invalid_state', 'Session ended');
      if (p[2] === 'stop') { if (s.takeover) endTakeover(s, null, 'stopped'); else setStatus(s, 'stopped'); }
      else if (p[2] === 'pause') { if (s.status !== 'running') return err(res, 409, 'invalid_state', 'Not running'); setStatus(s, 'paused'); }
      else { if (s.status !== 'paused') return err(res, 409, 'invalid_state', 'Not paused'); setStatus(s, 'running'); }
      return send(res, 200, { status: s.status });
    }
    if (req.method === 'POST' && p[2] === 'approvals' && p[3]) {
      if (ended) return err(res, 409, 'invalid_state', 'Session ended');
      if (!s.pending || s.pending.id !== p[3]) return err(res, s.pending ? 404 : 409, s.pending ? 'not_found' : 'invalid_state', 'No such pending approval');
      const b = await readBody(req);
      // Only a real boolean counts: "false" (a string) must not approve, and a garbled body must not deny.
      if (typeof b?.approve !== 'boolean') return err(res, 400, 'bad_request', 'approve must be true or false');
      const { cursor } = s.pending; s.pending = null;
      if (b.approve) { s.approvedAt[cursor] = true; setStatus(s, 'running'); }
      // Deny (spec): the action is not performed and the agent is told. A real agent may carry on another
      // way; the mock always ends the task as 'stopped'.
      else { addStep(s, 'Action denied by user'); setStatus(s, 'stopped'); }
      return send(res, 204);
    }
  }
  err(res, 404, 'not_found', 'No route');
});

const wss = new WebSocketServer({ noServer: true });
server.on('upgrade', (req, socket, head) => {
  const url = new URL(req.url, 'http://x');
  const m = url.pathname.match(/^\/sessions\/([^/]+)\/events$/);
  wss.handleUpgrade(req, socket, head, ws => {
    if (url.searchParams.get('token') !== TOKEN) return ws.close(4001, 'unauthorized');
    const s = m && sessions.get(m[1]);
    if (!s) return ws.close(4004, 'not_found');
    s.clients.add(ws);
    ws.on('close', () => s.clients.delete(ws));
    // Resume snapshot on connect.
    ws.send(JSON.stringify({ type: 'status', status: s.status }));
    s.steps.forEach(step => ws.send(JSON.stringify({ type: 'step', step })));
    ws.send(JSON.stringify({ type: 'frame', data: FRAME }));
    ws.send(JSON.stringify({ type: 'takeover', enabled: s.takeover })); // always, so a reconnecting phone can't keep a stale state
    if (s.pending && !['done', 'failed', 'stopped'].includes(s.status)) ws.send(JSON.stringify({ type: 'approval', request: { id: s.pending.id, description: s.pending.description } }));
    // Sent in every state (paused, awaiting approval, ended) for as long as the socket is open.
    const ping = setInterval(() => { if (ws.readyState === 1) { ws.send(JSON.stringify({ type: 'ping' })); ws.ping(); } }, PING_MS);
    ws.on('close', () => clearInterval(ping));
  });
});

server.listen(PORT, () => {
  const pairing = JSON.stringify({ name: 'Mock Bridge', url: `http://localhost:${PORT}`, token: TOKEN });
  console.log(`Mock Bridge on http://localhost:${PORT}\nPairing: ${pairing}`);
});
