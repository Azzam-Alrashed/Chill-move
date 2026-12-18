# Roadmap: Chill Move

What each mark means:
- **[x]** Built and passing `npm run check`.
- **Sim:** run on the iOS simulator in Expo Go.
- **Unverified:** not yet seen on a simulator or device.
- **Android:** not run on an emulator or device for anything yet.

## Phase 0: Foundation ✅
- [x] README (setup guide) and SRS
- [x] Expo + TypeScript + expo-router scaffold
- [x] Core screens: hosts, pairing, new task, live session

## Phase 1: Bridge & MVP
- [x] Bridge API spec, REST and WebSocket (`docs/BRIDGE_API.md`), including errors, paging, Deny semantics, heartbeat and the mock-only notes.
- [x] Mock bridge. The behaviors in the spec were checked with curl/ws scripts.
- [x] End-to-end flow: pair → start task → live steps → stop (FR-1–FR-9, FR-14).
  - Sim: run end to end on the iOS simulator in Expo Go.
  - Later fixes from those simulator rounds are unverified: the blank live frame, the trapped approval sheet, keyboard avoidance, and Return to send.
- [ ] Android emulator: never run.

## Phase 2: Control & Safety
- [x] Approval requests UI (FR-11): sheet with a 700 ms arm delay and its own STOP; Close/back hides it without answering; disabled while disconnected; plain-language errors; cancelled when the session ends.
  - Sim: the sheet was exercised, and that's where the trap was found.
  - The fixed sheet is unverified.
- [x] Push notifications (FR-12, NFR-5): token registration, tap opens the session, silenced while watching the live session, generic titles only.
  - Bridge side verified against a local push capture server.
  - Real delivery is unverified. It needs an EAS project ID, a development build, a physical phone, and FCM config for Android.
- [x] Per-host approval rules (FR-15): stored on the Bridge; the mock gates approvals by category.
  - Unverified.
- [x] Reconnect and session resume (NFR-3). What landed:
  - WebSocket backoff from 1 s to 30 s with jitter.
  - Connection state shown as a banner, with controls disabled while not live and STOP always available.
  - Liveness watchdog fed by the application-level `ping` heartbeat (every 20 s, in every state).
  - REST seeding from `GET /sessions/:id` on open and on every reconnect.
  - Takeover state reset on every subscribe.
  - The stream is dropped only on `background`, not `inactive`.
  - Unverified: the reconnect flow through background and foreground.

## Phase 3: Takeover & History
- [x] Manual takeover (FR-13): tap-to-click with letterbox-aware mapping, typing with a secure toggle (typed text is never recorded), and keys.
  - Owned by one phone, with `not_owner` for others.
  - Idle timeout hands control back.
  - Hand back restores the status from before the takeover.
  - Mock verified; the UI is unverified.
- [x] Session history and step screenshots (FR-7, FR-10), plus "Resume watching" for the running session.
  - Mock verified; the UI is unverified.
- [ ] Voice input for prompts (FR-4): not started.

## Phase 4: Polish & Release
- [x] Notification settings per phone (FR-16), keyed by push token.
  - On the simulator, the screen shows a no-push hint, since a simulator has no push token.
- [x] Accessibility pass on session, host, history, rules, notify and the shared components:
  - roles and labels on every control
  - a modal, announced approval sheet
  - 44 pt targets
  - controls that wrap under Dynamic Type
  - Unverified with VoiceOver or TalkBack.
- [ ] Performance (NFR-1): target 5 fps or more, and steps in under 1 s.
  - The measurement exists: a dev-only fps and step-latency readout on the session screen.
  - No numbers have been recorded yet, and no tuning has been done.
- [ ] Security review (NFR-2). In place so far:
  - Tokens are kept in SecureStore.
  - The https pairing rule allows plain http only on a local network, with a warning.
  - Pushes carry no task content.
  - Typed text is redacted.
  - Not done: the review itself, and TLS and pinning against a real Bridge. The mock deliberately skips TLS, constant-time token checks and rate limiting.
- [ ] EAS builds → TestFlight and Play internal testing: not started. No EAS project ID yet.

## Open Decisions
- Bridge: build our own, or adopt an existing CUA backend?
- Connectivity: relay or tunnel?
- Agent model/provider support.
