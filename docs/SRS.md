# Software Requirements Specification: Chill Move

Version 0.1 · 2026-12-18 · Draft

## 1. Introduction

### 1.1 Purpose
This document specifies the requirements for Chill Move, a React Native (Expo) mobile app for controlling and monitoring a remote AI computer-use agent (CUA).

### 1.2 Scope
With Chill Move, a user can do the following from their phone:
- send tasks to a CUA agent running on a desktop or cloud machine
- watch the agent work live
- approve sensitive actions
- take over or stop the agent

The app is a client only. The agent and its host run elsewhere.

### 1.3 Definitions
- **CUA**: computer-use agent, an AI that operates a computer through screenshots, mouse input and keyboard input.
- **Host**: the machine (desktop or cloud) where the agent runs.
- **Bridge**: the server component on the host that the app talks to.
- **Session**: one run of the agent on one task.

## 2. Overall Description

### 2.1 Product Perspective
```
[Chill Move app] <--WebSocket/HTTPS--> [Bridge on Host] <--> [CUA Agent] <--> [Host desktop]
```

### 2.2 Users
- **Owner**: a single user who pairs their own phone with their own host(s).

### 2.3 Constraints
- Built with React Native, Expo (managed workflow) and TypeScript.
- Runs on iOS and Android.
- All traffic to the host is encrypted (TLS).

### 2.4 Assumptions
- The user already runs a compatible bridge or agent on the host.
- The host is reachable from the phone, either directly, over a tunnel or through a relay.

## 3. Functional Requirements

### 3.1 Pairing & Hosts
- **FR-1**: The user can pair a host by scanning a QR code or entering a URL plus a token.
- **FR-2**: The user can list, rename and remove paired hosts.
- **FR-3**: The app shows each host's status: online, offline or busy.

### 3.2 Tasks & Sessions
- **FR-4**: The user can start a session by sending a task prompt as text (voice input is optional).
- **FR-5**: The user can pause, resume and stop a running session.
- **FR-6**: The user can send follow-up instructions mid-session.
- **FR-7**: The app keeps a history of sessions with their prompt, status, duration and outcome.

### 3.3 Live Monitoring
- **FR-8**: The app shows a live stream of the host's screen, either as frames or as video.
- **FR-9**: The app shows a live feed of the agent's steps: its reasoning summary and the actions it takes.
- **FR-10**: The user can tap a step to see the screenshot taken at that step.

### 3.4 Approvals & Control
- **FR-11**: The agent can request approval for sensitive actions, and the app shows each request as a prompt the user approves or denies.
- **FR-12**: The app sends push notifications for approval requests, session completion and errors.
- **FR-13**: The user can take over manually, using tap-to-click and a keyboard on the streamed screen.
- **FR-14**: A kill switch stops the agent immediately.

### 3.5 Settings
- **FR-15**: The user can configure, per host, which actions always require approval.
- **FR-16**: The user can choose which notifications to receive.

## 4. Non-Functional Requirements
- **NFR-1 Performance**: Step updates appear in under 1 s on a good connection, and the screen stream runs at 5 fps or more.
- **NFR-2 Security**: Pairing tokens are stored in the platform's secure storage, and all traffic is end-to-end encrypted.
- **NFR-3 Reliability**: The app reconnects automatically and resumes the live view without losing session state.
- **NFR-4 Usability**: Every core action is reachable with one hand, and the app supports dark mode.
- **NFR-5 Battery**: The stream pauses while the app is in the background, and the app relies on push notifications instead.

## 5. External Interfaces
- **Bridge API**: REST for host and session management, plus WebSocket for live events and frames. The detailed spec is still to be defined.
- **Push**: Expo Notifications.

## 6. Out of Scope (v1)
- Running the agent on the phone itself
- Multiple users or team sharing
- Building the bridge or agent itself (separate project)

## 7. Open Questions
- Should the bridge be ours or an existing CUA backend?
- How will the phone reach the host: a relay or a tunnel?
- Which models or providers will the agent support?
