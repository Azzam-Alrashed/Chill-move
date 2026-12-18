export type HostStatus = 'online' | 'offline' | 'busy';

export interface Host {
  id: string;
  name: string;
  url: string; // https://host:port
}

export type SessionStatus = 'running' | 'paused' | 'awaiting_approval' | 'done' | 'failed' | 'stopped';

export interface AgentStep {
  id: string;
  at: number;
  summary: string;
  action?: string;
  screenshotUrl?: string;
}

export interface ApprovalRequest {
  id: string;
  description: string;
}

export type BridgeEvent =
  | { type: 'step'; step: AgentStep }
  | { type: 'status'; status: SessionStatus }
  | { type: 'approval'; request: ApprovalRequest }
  | { type: 'frame'; data: string } // base64 image: JPEG per spec, PNG accepted (see src/frame.ts)
  | { type: 'takeover'; enabled: boolean } // FR-13
  | { type: 'ping' }; // heartbeat every 20 s in every state; lets the client detect a dead socket

/** Which actions the agent must ask before doing (FR-15). */
export interface ApprovalRules {
  purchases: boolean;
  messages: boolean;
  deletions: boolean;
  credentials: boolean;
  everyAction: boolean;
}

/** GET /sessions item (FR-7). */
export interface SessionSummary {
  id: string;
  prompt: string;
  status: SessionStatus;
  createdAt: number;
  endedAt: number | null;
}

/** Manual input while taken over (FR-13). x/y are 0–1, relative to the frame image. */
export type TakeoverInput =
  | { kind: 'click'; x: number; y: number }
  | { kind: 'type'; text: string }
  | { kind: 'key'; key: string };

/** Which events push to this phone, per host (FR-16). */
export interface NotificationPrefs {
  approval: boolean;
  done: boolean;
  failed: boolean;
}
