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
| `not_owner` | 409 | Another phone is in control of a takeover |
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
Session history, ordered newest first by `createdAt`.

- **`limit`**: an integer from 1 to 100, default 20.
- **`before`**: an exclusive `createdAt` in epoch milliseconds. Only sessions created strictly earlier are returned.
- **Paging:** pass the last item's `createdAt` as `before` to get the next page. A page shorter than `limit` is the last one.
- **Errors:** `400 bad_request` for a `limit` outside 1–100, a non-integer `limit`, or a non-numeric `before`.
```json
{ "sessions": [ { "id": "s_123", "prompt": "...", "status": "done", "createdAt": 0, "endedAt": 0 } ] }
```

### `GET /sessions/:id`
```json
{ "id": "s_123", "prompt": "...", "status": "running", "createdAt": 0, "endedAt": null, "steps": [AgentStep] }
```

### `POST /sessions/:id/message`
Sends a follow-up instruction. Body: `{ "text": "also check Friday" }`. Response: `204`. Errors: `bad_request` for empty text, and `invalid_state` once the session has ended.

### `POST /sessions/:id/pause` | `/resume` | `/stop`
Response: `200 { "status": SessionStatus }`.

- **`stop`** is the kill switch. It must halt all input to the host immediately, whatever state the session is in, and it is idempotent: stopping a session that has already ended returns `200` with that session's final status (`done`, `failed` or `stopped`), unchanged.
- **`pause`** returns `invalid_state` unless the status is `running`.
- **`resume`** returns `invalid_state` unless the status is `paused`, and also while a takeover is on.
- **`pause`** and **`resume`** both return `invalid_state` once the session has ended.

### `POST /sessions/:id/approvals/:reqId`
Body: `{ "approve": boolean }`. Response: `204`. `approve` must be a JSON boolean: a string such as `"false"`, a missing field or a non-JSON body returns `400 bad_request` and leaves the approval pending. If the request was already answered, the Bridge returns `invalid_state`.

- **Approve:** the agent performs the action and the status returns to `running`.
- **Deny:** the agent does not perform that action. The Bridge records a step `Action denied by user` and tells the agent, which then chooses whether to continue another way (status `running`) or give up (status `stopped`). Clients must handle either outcome.
- **Mock:** the mock bridge always ends the session as `stopped` after a Deny.
- **Ended sessions:** when a session ends (stop, done or failed), its pending approval is cancelled. Answering it afterwards returns `409 invalid_state`, and no approval is replayed on connect to an ended session.

### `POST /sessions/:id/takeover`
Turns manual takeover on or off (FR-13). Body: `{ "enabled": boolean }`. Header: `X-Client-Id: <stable per-install id>`, required. Response: `200 { "status": SessionStatus, "takeover": boolean }`.

- **On:** the agent pauses (status becomes `paused`) and the phone that sent the request owns the takeover.
- **Off:** the status returns to whatever it was before the takeover. An agent the user had paused stays `paused`; otherwise it goes back to `running`.
- **Ownership:** only the owning client may send input or turn takeover off. Any other client gets `409 not_owner`.
- **Idle timeout:** after a few minutes with no input (3 minutes in the mock, set with `TAKEOVER_IDLE_MS`), the Bridge hands control back automatically. It records a step, broadcasts `takeover: false`, and sends a push titled "Takeover ended", which can't be muted and, like every push, carries no details.
- **Errors:** `bad_request` if the header is missing. `invalid_state` if the session has ended, or if an approval is pending when turning takeover on.
- While takeover is on, `resume` is rejected with `invalid_state`. `stop` always works: it ends the takeover and broadcasts `takeover: false`.

### `POST /sessions/:id/input`
Sends one input action while taken over. Response: `204`.
```ts
| { kind: 'click'; x: number; y: number } // 0–1, normalized to the frame image (not the phone view)
| { kind: 'type'; text: string }
| { kind: 'key'; key: string }            // e.g. "Enter", "Tab", "Escape", "Backspace", "cmd+c"
```
Requires the owner's `X-Client-Id`. Errors: `invalid_state` if takeover is off, `not_owner` from any other client, and `bad_request` for a malformed body. Each input resets the idle timeout and is recorded as a step in the session. **Typed text is never recorded or replayed**: a `type` input is recorded only as `type(N chars)`, because it may be a password or a 2FA code.

### `GET /sessions/:id/steps/:stepId/screenshot`
Returns the screenshot taken at that step as `image/jpeg` (the mock bridge serves `image/png`). It requires the same `Authorization` header as other requests. Returns `404 not_found` if the step has no screenshot. Clients must use the step's `screenshotUrl` rather than building this path themselves, and a step without `screenshotUrl` has no screenshot (FR-10).

### `POST /devices`
Registers a phone for push notifications (FR-12). Re-sent on every app launch, so it must be idempotent per token.
```json
{ "pushToken": "ExponentPushToken[...]", "platform": "ios" | "android", "hostId": "<app-side host id>" }
```
`pushToken` and `hostId` are required (`400 bad_request` without them). The Bridge echoes `hostId` back in every push's data so that tapping the push can open the right session.
→ `204`

### `DELETE /devices/:pushToken`
Stops pushes to that phone; the app calls it when the host is removed. The token is URL-encoded. Response: `204`, also for an unknown token.

### Push notifications
The Bridge sends pushes through the Expo push API (`https://exp.host/--/api/v2/push/send`) for these events:

| Event | Title |
|---|---|
| `approval` | Approval needed |
| status `done` | Task finished |
| status `failed` | Task failed |
| takeover idle timeout | Takeover ended |

Every push carries `data: { sessionId, hostId }`, and tapping it opens that session in the app.

**Privacy (NFR-2):** a push has only the generic title above, with no body. It never contains the task prompt, step summaries or approval descriptions, because pushes pass through Expo, APNs and FCM and appear on the lock screen. The app fetches the details over the authenticated API once it's opened. The Bridge drops a token when Expo answers `DeviceNotRegistered`.

### `GET /notifications?pushToken=<token>` → `200 NotificationPrefs`
### `PUT /notifications`
Chooses which events send a push to one phone (FR-16). Prefs are stored on the Bridge per push token, like devices, so muting on one phone doesn't silence another. A token with no saved prefs gets the defaults.

- **Body:** `{ "pushToken": string, ...Partial<NotificationPrefs> }`. Every pref value must be a boolean, and the response is the full prefs for that token.
- **Errors:** `bad_request` for a non-object body, a missing `pushToken`, an unknown key, or a non-boolean value.
- **Removal:** the prefs are deleted together with the device (`DELETE /devices/:token`, or a `DeviceNotRegistered` answer from Expo).
- **Muting:** a muted event still goes out on the WebSocket; only the push is skipped.
```ts
interface NotificationPrefs { approval: boolean; done: boolean; failed: boolean } // all default true
```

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
  | { type: 'frame'; data: string } // base64 JPEG (PNG also accepted; the client sniffs the bytes)
  | { type: 'ping' };                // heartbeat every 20 s in every state (see Behavior)
```

### Behavior
- **On connect**, the Bridge sends the current `status`, the latest `frame`, and any pending `approval`. It is not required to replay earlier steps. Clients fetch `GET /sessions/:id` on open and after every reconnect, then merge the steps by `id`. This lets the app resume after a reconnect (NFR-3).
- **Frames**: at least 5 fps while running (NFR-1). The JPEG should be at most 1280px wide at about 60% quality.
- **Close codes**: `4001` means unauthorized and `4004` means the session wasn't found. On those two codes the client does not reconnect; it does on any other close.
- **Heartbeat**: the Bridge sends `{ type: 'ping' }` every 20 s on every open session socket, in every state, including `paused`, `awaiting_approval` and ended sessions that are still connected. React Native can't see WebSocket protocol pings, so this application-level message is how a client detects a dead socket: if no message of any kind arrives for about 2 intervals, it treats the socket as dead and reconnects. The Bridge may also send protocol pings. The ping event carries no data and needs no reply.

### Takeover event (FR-13)
```ts
| { type: 'takeover'; enabled: boolean }
```
The Bridge broadcasts this event whenever takeover changes, including when `stop` or the idle timeout ends it. On connect it always replays the current state, on or off, and clients reset to `false` on every subscribe until this event arrives. Frames keep streaming during takeover even though the status is `paused`.

## Approval Rules (FR-15)
The rules are stored per host on the Bridge, and the app edits them from that host's Approval Rules screen.

### `GET /rules` → `200 ApprovalRules`
### `PUT /rules`
A partial update. The body may contain any subset of the keys, and every value must be a boolean. Returns the full rules. Any unknown key or non-boolean value is rejected with `bad_request`.

```ts
interface ApprovalRules {
  purchases: boolean;    // default true
  messages: boolean;     // default true
  deletions: boolean;    // default true
  credentials: boolean;  // default true
  everyAction: boolean;  // default false; ask before every input action
}
```
Before acting, the Bridge classifies each action into a category. If that category's rule is on, or `everyAction` is on, it sends an `approval` event and waits. Rule changes take effect from the next action, including in a session that is already running.

## Security
- TLS is required outside development.
- Tokens are compared in constant time, and failed attempts are rate-limited.
- The Bridge never sends the token back in a response.

## Mock Bridge only
These behaviors belong to `mock-bridge/server.js` and are not part of the contract:
- It is for local development only. It skips the Security section: no TLS, no constant-time token comparison, and no rate limiting.
- A task prompt containing `fail` (any case) makes the fake agent fail after 3 steps. It records a step and ends with status `failed`, which sends the `failed` push.
- After a Deny, the mock always ends the session as `stopped`.
- Timing comes from the environment: `TICK_MS`, `FRAME_MS`, `TAKEOVER_IDLE_MS` and `PING_MS` (default 20000).
