// Mock Bridge: implements docs/BRIDGE_API.md v0.1 with a fake agent.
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

// FR-16: which events push. Stored per host (this Bridge).
const NOTIFY_KEYS = ['approval', 'done', 'failed'];
let notifyPrefs = { approval: true, done: true, failed: true };

// FR-12: push via Expo push service. Skipped when no devices are registered or the event is muted (FR-16).
async function push(s, event, title, body) {
  if (!devices.size) return;
  if (!notifyPrefs[event]) return console.log('push muted', event);
  const tokens = [...devices.keys()];
  const messages = [...devices].map(([to, d]) => ({ to, title, body, sound: 'default', priority: 'high', data: { sessionId: s.id, hostId: d.hostId } }));
  try {
    const r = await fetch(process.env.PUSH_URL || 'https://exp.host/--/api/v2/push/send', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(messages) });
    console.log('push', title, r.status);
    const { data = [] } = await r.json().catch(() => ({}));
    data.forEach((t, i) => { if (t.details?.error === 'DeviceNotRegistered') devices.delete(tokens[i]); });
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
  if (['done', 'failed', 'stopped'].includes(status)) { s.endedAt = Date.now(); clearInterval(s.timer); clearInterval(s.frames); if (activeId === s.id) activeId = null; }
  broadcast(s, { type: 'status', status });
  if (status === 'done') push(s, 'done', 'Task complete ✅', s.prompt);
  if (status === 'failed') push(s, 'failed', 'Task failed ❌', s.prompt);
};

function tick(s) {
  if (s.status !== 'running') return;
  const def = FAKE_STEPS[s.cursor];
  if (!def) return setStatus(s, 'done');
  const [summary, action, category] = def;
  if (needsApproval(action, category) && !s.approvedAt?.[s.cursor]) {
    s.pending = { id: `a_${s.cursor}`, description: summary, cursor: s.cursor };
    setStatus(s, 'awaiting_approval');
    push(s, 'approval', 'Approval needed ⚠️', summary);
    return broadcast(s, { type: 'approval', request: { id: s.pending.id, description: s.pending.description } });
  }
  const step = { id: `st_${s.steps.length + 1}`, at: Date.now(), summary, ...(action && { action }), screenshotUrl: `/sessions/${s.id}/steps/st_${s.steps.length + 1}/screenshot` };
  s.steps.push(step);
  s.cursor++;
  broadcast(s, { type: 'step', step });
}

function startSession(prompt) {
  const id = `s_${Date.now().toString(36)}`;
  const s = { id, prompt, status: 'running', createdAt: Date.now(), endedAt: null, steps: [], cursor: 0, clients: new Set(), pending: null, approvedAt: {}, takeover: false };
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
    return send(res, 204);
  }
  if (url.pathname === '/notifications') {
    if (req.method === 'GET') return send(res, 200, notifyPrefs);
    if (req.method === 'PUT') {
      const b = await readBody(req);
      if (!b || Object.entries(b).some(([k, v]) => !NOTIFY_KEYS.includes(k) || typeof v !== 'boolean'))
        return err(res, 400, 'bad_request', `notifications must be booleans for: ${NOTIFY_KEYS.join(', ')}`);
      notifyPrefs = { ...notifyPrefs, ...b };
      return send(res, 200, notifyPrefs);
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
    if (!b?.pushToken) return err(res, 400, 'bad_request', 'pushToken required');
    devices.set(b.pushToken, { platform: b.platform, hostId: b.hostId });
    console.log('device registered', b.platform);
    return send(res, 204);
  }

  if (p[0] === 'sessions' && p.length === 1) {
    if (req.method === 'GET') {
      const before = Number(url.searchParams.get('before') || Infinity);
      const limit = Number(url.searchParams.get('limit') || 20);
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
      if (b.enabled && s.status === 'awaiting_approval') return err(res, 409, 'invalid_state', 'Answer the pending approval first');
      if (s.takeover !== b.enabled) {
        s.takeover = b.enabled;
        broadcast(s, { type: 'takeover', enabled: s.takeover });
        const step = { id: `st_${s.steps.length + 1}`, at: Date.now(), summary: b.enabled ? 'User took over' : 'User handed control back' };
        s.steps.push(step); broadcast(s, { type: 'step', step });
        setStatus(s, b.enabled ? 'paused' : 'running');
      }
      return send(res, 200, { status: s.status, takeover: s.takeover });
    }
    if (req.method === 'POST' && p[2] === 'input') {
      if (!s.takeover) return err(res, 409, 'invalid_state', 'Take over first');
      const b = await readBody(req);
      let action;
      if (b?.kind === 'click' && [b.x, b.y].every(v => typeof v === 'number' && v >= 0 && v <= 1)) action = `click(${b.x.toFixed(3)}, ${b.y.toFixed(3)})`;
      else if (b?.kind === 'type' && typeof b.text === 'string' && b.text) action = `type(${JSON.stringify(b.text)})`;
      else if (b?.kind === 'key' && typeof b.key === 'string' && b.key) action = `key(${JSON.stringify(b.key)})`;
      else return err(res, 400, 'bad_request', 'Expected {kind:"click",x,y in 0..1} | {kind:"type",text} | {kind:"key",key}');
      const step = { id: `st_${s.steps.length + 1}`, at: Date.now(), summary: 'User input', action, screenshotUrl: `/sessions/${s.id}/steps/st_${s.steps.length + 1}/screenshot` };
      s.steps.push(step); broadcast(s, { type: 'step', step });
      return send(res, 204);
    }
    if (req.method === 'POST' && ['pause', 'resume', 'stop'].includes(p[2])) {
      if (p[2] === 'resume' && s.takeover) return err(res, 409, 'invalid_state', 'End takeover to resume');
      if (p[2] === 'stop') s.takeover = false;
      if (ended) return err(res, 409, 'invalid_state', 'Session ended');
      if (p[2] === 'stop') setStatus(s, 'stopped');
      else if (p[2] === 'pause') { if (s.status !== 'running') return err(res, 409, 'invalid_state', 'Not running'); setStatus(s, 'paused'); }
      else { if (s.status !== 'paused') return err(res, 409, 'invalid_state', 'Not paused'); setStatus(s, 'running'); }
      return send(res, 200, { status: s.status });
    }
    if (req.method === 'POST' && p[2] === 'approvals' && p[3]) {
      if (!s.pending || s.pending.id !== p[3]) return err(res, s.pending ? 404 : 409, s.pending ? 'not_found' : 'invalid_state', 'No such pending approval');
      const b = await readBody(req);
      const { cursor } = s.pending; s.pending = null;
      if (b?.approve) { s.approvedAt[cursor] = true; setStatus(s, 'running'); }
      else { const step = { id: `st_${s.steps.length + 1}`, at: Date.now(), summary: 'Action denied by user' }; s.steps.push(step); broadcast(s, { type: 'step', step }); setStatus(s, 'stopped'); }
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
    if (s.takeover) ws.send(JSON.stringify({ type: 'takeover', enabled: true }));
    if (s.pending) ws.send(JSON.stringify({ type: 'approval', request: { id: s.pending.id, description: s.pending.description } }));
    const ping = setInterval(() => ws.ping(), 20000);
    ws.on('close', () => clearInterval(ping));
  });
});

server.listen(PORT, () => {
  const pairing = JSON.stringify({ name: 'Mock Bridge', url: `http://localhost:${PORT}`, token: TOKEN });
  console.log(`Mock Bridge on http://localhost:${PORT}\nPairing: ${pairing}`);
});
