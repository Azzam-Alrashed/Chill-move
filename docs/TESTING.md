# Testing

## Commands

| Command | What it does |
|---|---|
| `npm test` | Runs every test (jest) |
| `npm run typecheck` | TypeScript, no emit |
| `npm run lint` | ESLint with the Expo config |
| `npm run check` | All three, in that order. Run it before committing. |
| `npx jest path/to/file.test.ts` | Runs one file |

CI (`.github/workflows/ci.yml`) runs the same three steps on every push to `main` and on pull requests.

## Layout

Jest runs two projects (`jest.config.js`):

- **app**: `src/**/*.test.ts(x)`, under the `jest-expo` preset. `jest.setup.js` replaces AsyncStorage and SecureStore with in-memory fakes. Screen tests live in `src/__tests__/screens/`, never in `app/`, because expo-router treats every file in `app/` as a route.
- **bridge**: `mock-bridge/**/*.test.js`, plain Node. These are conformance tests: they check the mock bridge against `docs/BRIDGE_API.md`, so a real bridge can be held to the same suite later.

`mock-bridge/testing/harness.js` starts the mock bridge as a child process on a free port and offers helpers for REST calls, WebSocket event streams, captured pushes and a proxy for cutting connections. `src/__tests__/e2e.bridge.test.ts` uses it to run the app's real client code against the real mock.

## Conventions

- **The spec wins.** A test asserts what `docs/SRS.md` and `docs/BRIDGE_API.md` say, not what the code happens to do.
- **Known bugs are `it.failing`.** A test for a bug that is not fixed yet is written for the correct behaviour and marked `it.failing`, with a `// BUG:` comment saying what is wrong and where. It passes while the bug exists. When you fix the bug the test fails: change `it.failing` to `it` in the same commit.
- **Changed behaviour on purpose? Update the test in the same commit.** If you are not sure whether the test or the code is right, ask before changing the test.
- **No sleeping.** App tests use jest fake timers. Bridge tests wait for events (`ev.waitFor(...)`) with a timeout.
- **Query screens by what the user sees** (text, role, label). No snapshots and no test ids.
- **Mock bridge speed.** The harness starts the mock with `TICK_MS=40` and `FRAME_MS=100`. Pass `env` to `startBridge` when a test needs it slower.
