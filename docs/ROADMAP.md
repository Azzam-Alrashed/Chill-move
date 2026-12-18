# Roadmap: Chill Move

## Phase 0: Foundation ✅
- [x] README and SRS
- [x] Expo + TypeScript + expo-router scaffold
- [x] Core screens: hosts, pairing, new task, live session

## Phase 1: Bridge & MVP
- [x] Define the Bridge API spec (REST + WebSocket) in `docs/BRIDGE_API.md`
- [x] Mock bridge server for local development
- [ ] End-to-end flow: pair → start task → live steps → stop (FR-1–FR-9, FR-14)
- [ ] Run on the iOS simulator and an Android emulator

## Phase 2: Control & Safety
- [x] Approval requests UI (FR-11)
- [ ] Push notifications (FR-12, NFR-5)
- [ ] Per-host approval rules (FR-15)
- [ ] Reconnect and session resume hardening (NFR-3)

## Phase 3: Takeover & History
- [ ] Manual takeover: tap-to-click and keyboard (FR-13)
- [ ] Session history and step screenshots (FR-7, FR-10)
- [ ] Voice input for prompts (FR-4)

## Phase 4: Polish & Release
- [ ] Notification settings (FR-16)
- [ ] Performance tuning: stream at 5 fps or more, steps in under 1 s (NFR-1)
- [ ] Security review: token storage, TLS (NFR-2)
- [ ] EAS builds → TestFlight and Play internal testing

## Open Decisions
- Bridge: build our own, or adopt an existing CUA backend?
- Connectivity: relay or tunnel?
- Agent model/provider support
