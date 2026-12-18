/* eslint-disable */
// PROBE (temporary; replaced by the real tests)
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as SecureStore from 'expo-secure-store';
import { act, render, screen, userEvent } from '@testing-library/react-native';
import { AppState } from 'react-native';
import Session from '../../../app/session/[id]';
import { addHost } from '../../store/hosts';

jest.mock('expo-router', () => {
  const React = require('react');
  return {
    __esModule: true,
    router: { push: jest.fn(), replace: jest.fn(), back: jest.fn(), canDismiss: jest.fn(() => false), dismissAll: jest.fn() },
    useLocalSearchParams: jest.fn(() => ({ id: 's1', host: 'h1' })),
    useFocusEffect: (effect: () => void | (() => void)) => React.useEffect(() => effect(), [effect]),
    usePreventRemove: jest.fn(),
  };
});
jest.mock('react-native-safe-area-context', () => require('react-native-safe-area-context/jest/mock').default);
jest.mock('../../notifications', () => ({ setOnScreenSession: jest.fn() }));
jest.mock('../../api/bridge', () => ({
  ...jest.requireActual('../../api/bridge'),
  subscribe: jest.fn(),
  control: jest.fn(),
  sendMessage: jest.fn(),
  answerApproval: jest.fn(),
}));
jest.mock('../../api/history', () => ({ getSession: jest.fn(), screenshotSource: jest.fn() }));
jest.mock('../../api/takeover', () => ({ setTakeover: jest.fn(), sendInput: jest.fn() }));

const bridge = jest.requireMock('../../api/bridge');
const history = jest.requireMock('../../api/history');

describe('probe', () => {
  beforeEach(async () => {
    jest.useFakeTimers();
    await AsyncStorage.clear();
    (SecureStore as unknown as { __reset(): void }).__reset();
  });
  afterEach(() => {
    jest.useRealTimers();
  });

  it('renders', async () => {
    await addHost({ id: 'h1', name: 'Studio Mac', url: 'https://mac.local:8787' }, 'tok');
    let onEvent: any, onState: any;
    const close = jest.fn();
    bridge.subscribe.mockImplementation((_h: any, _id: any, ev: any, st: any) => { onEvent = ev; onState = st; st('connecting'); return close; });
    history.getSession.mockResolvedValue({ id: 's1', prompt: 'p', status: 'running', createdAt: 1, endedAt: null, steps: [{ id: 'a', at: 1, summary: 'Opened browser', action: 'click(1, 2)' }] });
    console.log('AppState.currentState', typeof AppState.currentState, 'DEV', __DEV__);
    await render(<Session />);
    console.log('subscribe calls', bridge.subscribe.mock.calls.length);
    screen.debug();
    await act(async () => { onState('live'); onEvent({ type: 'status', status: 'running' }); onEvent({ type: 'frame', data: 'iVBORw0KGgoAAAA' }); onEvent({ type: 'approval', request: { id: 'r1', description: 'Buy the thing' } }); onEvent({ type: 'status', status: 'awaiting_approval' }); });
    screen.debug();
    const user = userEvent.setup();
    await user.press(screen.getByRole('button', { name: 'Stop session' }));
  });
});
