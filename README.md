# Chill Move

A phone app for controlling and watching an AI computer-use agent that runs on another machine. You send it a task, watch its screen and steps live, approve sensitive actions, take over, or stop it.

The app talks to a **Bridge** on the host machine. This repo contains the app and a **mock Bridge** with a fake agent, so everything can be tried without a real agent.

- Requirements: [docs/SRS.md](docs/SRS.md)
- App ↔ Bridge contract: [docs/BRIDGE_API.md](docs/BRIDGE_API.md)
- Roadmap: [docs/ROADMAP.md](docs/ROADMAP.md)

## Setup

Each step says whether it was verified in this repo. "Not verified" means it is the expected route but nobody has confirmed it here yet.

### 1. Install

```bash
npm install
```

The repo's `.npmrc` sets `legacy-peer-deps=true`, so no extra flags are needed. Not verified on a clean checkout; the last check used an existing `node_modules` with Node 26.

### 2. Start the mock Bridge

```bash
npm run mock
```

Verified. It listens on port 8787 and prints a pairing line such as:

```text
Pairing: {"name":"Mock Bridge","url":"http://localhost:8787","token":"dev"}
```

Settings are environment variables:

| Variable | Default | What it does |
|---|---|---|
| `PORT` | `8787` | Port to listen on |
| `TOKEN` | `dev` | Pairing token the app must send |
| `TICK_MS` | `1500` | Time between the fake agent's steps |
| `FRAME_MS` | `200` | Time between screen frames (200 ms is 5 fps) |
| `PUSH_URL` | Expo's push service | Where push notifications are sent; point it at a local server to test without Expo |

For example, a faster agent on another port:

```bash
PORT=9000 TICK_MS=300 npm run mock
```

The mock keeps everything in memory. Restarting it forgets sessions, approval rules and registered phones.

### 3. Run the app in a simulator

```bash
npm run ios
```

```bash
npm run android
```

These run `expo start --ios` and `expo start --android`. Not verified by the author of this guide. There are no `ios/` or `android/` folders in the repo, so this starts from Expo's tooling rather than a native project.

### 4. Pair with the mock

In the app, choose **Pair Host** and enter the values from the pairing line by hand:

- **Name**: anything
- **URL**: `http://localhost:8787` on the iOS simulator
- **Token**: `dev`

The app shows an amber "unencrypted connection" warning for `http` addresses. That is expected: plain `http` is accepted only for this machine and private network addresses, and anything else must be `https`.

Other devices need a different address, because `localhost` there is the device itself:

- Android emulator: `http://10.0.2.2:8787` (not verified).
- Physical phone on the same Wi-Fi: `http://<your computer's LAN IP>:8787` (not verified).

The mock prints the pairing data as text, not as a QR image, so **Scan QR** needs a QR code you generate from that JSON yourself (not verified).

Then open the host, type a task and press **Start**. With default settings the fake agent runs a short scripted task and stops twice to ask for approval before finishing.

### 5. Check your changes

```bash
npm run check
```

Verified. It runs the typecheck (`tsc --noEmit`), ESLint and Jest in that order. Each is also available alone as `npm run typecheck`, `npm run lint` and `npm test`.

## Push notifications

Push does not work out of the box. The code is in place, but real delivery has not been tested end to end. From the code, the app only asks for a push token when all of these hold:

- It runs on a **physical phone**. Simulators never get a token, and the app's notification settings screen says so.
- Notification permission is granted.
- The project has an **EAS project ID**. `app.json` has none yet, and without it the app logs `Push disabled: no EAS projectId` and skips registration.

What that needs in practice (none of it verified in this repo):

- Run `eas init` to create the project ID.
- Use a development build on the phone rather than Expo Go.
- For Android, add Firebase Cloud Messaging config (`google-services.json`); the repo has none.

The Bridge side can be tested without any of that: set `PUSH_URL` to a local server and the mock posts its push messages there instead of to Expo. This was verified with a small fake endpoint.

## Project layout

- `app/`: screens (expo-router): hosts list, pairing, new task, live session, history, approval rules, notification settings
- `src/api/`: Bridge client
- `src/components/`, `src/store/`: shared UI and on-device storage of hosts and tokens
- `mock-bridge/`: the mock Bridge
- `docs/`: SRS, Bridge API and roadmap

## Tech stack

Expo and React Native with TypeScript, expo-router for navigation.

## License

MIT. See [LICENSE](LICENSE).
