// Session history (FR-7) and step screenshots (FR-10).
// Kept apart from bridge.ts so it can evolve independently.
import { AgentStep, Host, SessionSummary } from '../types';
import { getToken } from '../store/hosts';
import { bridgeError } from './bridge';

const auth = async (host: Host) => ({ Authorization: `Bearer ${await getToken(host.id)}` });

/** Newest first. Pass `before` (createdAt of the last item) to page. */
export async function listSessions(host: Host, opts: { limit?: number; before?: number } = {}): Promise<SessionSummary[]> {
  const q = new URLSearchParams({ limit: String(opts.limit ?? 20), ...(opts.before ? { before: String(opts.before) } : {}) });
  const res = await fetch(`${host.url}/sessions?${q}`, { headers: await auth(host) });
  if (!res.ok) throw await bridgeError(res, '/sessions');
  return (await res.json()).sessions;
}

/** Image source for a step's screenshot; screenshotUrl is relative to the host base URL. */
export async function screenshotSource(host: Host, screenshotUrl: string) {
  return { uri: `${host.url}${screenshotUrl}`, headers: await auth(host) };
}

/** One session with its steps (oldest first). null when the host no longer has it (404). */
export async function getSession(host: Host, id: string): Promise<(SessionSummary & { steps: AgentStep[] }) | null> {
  const res = await fetch(`${host.url}/sessions/${id}`, { headers: await auth(host) });
  if (res.status === 404) return null;
  if (!res.ok) throw await bridgeError(res, `/sessions/${id}`);
  return res.json();
}

/** The session currently running on the host, if any (GET /status → activeSessionId). */
export async function getActiveSession(host: Host): Promise<SessionSummary | null> {
  const res = await fetch(`${host.url}/status`, { headers: await auth(host) });
  if (!res.ok) return null;
  const { activeSessionId } = await res.json();
  if (!activeSessionId) return null;
  const sess = await getSession(host, activeSessionId);
  return sess && { id: sess.id, prompt: sess.prompt, status: sess.status, createdAt: sess.createdAt, endedAt: sess.endedAt };
}
