# Bridge API v0.1

This is the contract between the Chill Move app and the Bridge running on the host.

## Basics
- **Base URL**: `https://<host>:<port>`. Plain `http` is allowed only on a LAN in development.
- **Auth**: every request sends the header `Authorization: Bearer <token>`. The WebSocket sends `?token=<token>` instead.
- **Format**: JSON in UTF-8. Times are Unix epoch milliseconds.
- **Errors**: `4xx`/`5xx` with the body `{ "error": { "code": string, "message": string } }`.

| Code | HTTP | Meaning |
|---|---|---|
| `unauthorized` | 401 | Bad or missing token |
| `not_found` | 404 | Unknown session or approval |
| `busy` | 409 | The host is already running a session |
| `invalid_state` | 409 | The action isn't valid in the current status |
| `bad_request` | 400 | Validation failed |

## Pairing
The Bridge shows a QR code that encodes:
```json
{ "name": "My Mac", "url": "https://192.168.1.10:8787", "token": "<random 32+ bytes, base64url>" }
```
Manual pairing uses the same three fields. Tokens are long-lived until revoked on the host.

## REST

### `GET /status`
```json
{ "status": "online" | "busy", "version": "0.1.0", "activeSessionId": "s_123" | null }
```
The app treats an unreachable host as `offline`.

### `POST /sessions`
Starts a session.
```json
// req
{ "prompt": "Book a table for 2 at 7pm" }
// 201
{ "id": "s_123", "status": "running", "createdAt": 1766000000000 }
```
Errors: `busy`, `bad_request` (empty prompt).

### `GET /sessions?limit=20&before=<ts>`
Session history.
```json
{ "sessions": [ { "id": "s_123", "prompt": "...", "status": "done", "createdAt": 0, "endedAt": 0 } ] }
```

### `GET /sessions/:id`
```json
{ "id": "s_123", "prompt": "...", "status": "running", "createdAt": 0, "endedAt": null, "steps": [AgentStep] }
```

### `POST /sessions/:id/message`
Sends a follow-up instruction. Body: `{ "text": "also check Friday" }`. Response: `204`.

### `POST /sessions/:id/pause` | `/resume` | `/stop`
Response: `200 { "status": SessionStatus }`. `stop` is the kill switch: it must halt all input to the host immediately, whatever state the session is in.

### `POST /sessions/:id/approvals/:reqId`
Body: `{ "approve": true }`. Response: `204`. If the request was already answered, the Bridge returns `invalid_state`.

### `GET /sessions/:id/steps/:stepId/screenshot`
Returns `image/jpeg`.

### `POST /devices`
Registers a phone for push notifications (FR-12). Re-sent on every app launch, so it must be idempotent per token.
```json
{ "pushToken": "ExponentPushToken[...]", "platform": "ios" | "android", "hostId": "<app-side host id>" }
```
→ `204`

### `DELETE /devices/:pushToken`
Stops pushes to that phone; the app calls it when the host is removed. The token is URL-encoded. Response: `204`, also for an unknown token.

### Push notifications
The Bridge sends pushes through the Expo push API (`https://exp.host/--/api/v2/push/send`) for these events:

| Event | Title |
|---|---|
| `approval` | Approval needed |
| status `done` | Task complete |
| status `failed` | Task failed |

Every push carries `data: { sessionId, hostId }`, and tapping it opens that session in the app. The Bridge drops a token when Expo answers `DeviceNotRegistered`.

## WebSocket
`wss://<host>/sessions/:id/events?token=<token>`

The Bridge sends one JSON event per message:

```ts
type SessionStatus = 'running' | 'paused' | 'awaiting_approval' | 'done' | 'failed' | 'stopped';

interface AgentStep {
  id: string;
  at: number;
  summary: string;        // short reasoning or description
  action?: string;        // e.g. "click(412, 230)", "type('hello')"
  screenshotUrl?: string; // relative to the base URL
}

type BridgeEvent =
  | { type: 'step'; step: AgentStep }
  | { type: 'status'; status: SessionStatus }
  | { type: 'approval'; request: { id: string; description: string } }
  | { type: 'frame'; data: string }; // base64 JPEG
```

### Behavior
- **On connect**, the Bridge sends the current `status`, the latest `frame`, and any pending `approval`. This lets the app resume after a reconnect (NFR-3).
- **Frames**: at least 5 fps while running (NFR-1). The JPEG should be at most 1280px wide at about 60% quality.
- **Close codes**: `4001` means unauthorized and `4004` means the session wasn't found. On those two codes the client does not reconnect; it does on any other close.
- **Keepalive**: the Bridge sends a ping every 20 s.

### Planned (v0.2)
The app will be able to send these client-to-server messages for takeover (FR-13):
```ts
| { type: 'takeover'; enabled: boolean }
| { type: 'input'; kind: 'click'; x: number; y: number }     // x and y are 0–1, normalized to the frame
| { type: 'input'; kind: 'type'; text: string }
| { type: 'input'; kind: 'key'; key: string }                // e.g. "Enter", "cmd+c"
```

## Approval Rules (FR-15)
These are configured in the host's Bridge config and are not part of the app API in v0.1. The Bridge sends an `approval` event before any action that matches a rule, for example purchases, sending messages, deleting files, or entering credentials.

## Security
- TLS is required outside development.
- Tokens are compared in constant time, and failed attempts are rate-limited.
- The Bridge never sends the token back in a response.
