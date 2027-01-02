import { useEffect } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { APP_CONFIG_DEFAULTS } from '@/app-config';

// The end of a call is the clean-up of the widget: see components/__tests__/end-call.test.tsx.
const callEnds = vi.hoisted(() => vi.fn());
vi.mock('@/components/embed-popup/agent-client', () => ({
  default: function Widget() {
    useEffect(() => callEnds, []);
    return <button>Start call</button>;
  },
}));
vi.mock('@/styles/globals.css', () => ({ default: '' }));
vi.mock('@/lib/env', () => ({ getAppConfig: async () => ({ ...APP_CONFIG_DEFAULTS }) }));

// Only for a widget that never comes or never goes.
const HANG_GUARD = { timeout: 30_000 };
vi.setConfig({ testTimeout: 60_000 });

const widget = () => document.getElementById('voice-agent-embed-wrapper');

beforeEach(() => {
  vi.resetModules();
  callEnds.mockReset();
});
afterEach(() => {
  document.body.replaceChildren();
});

it.each([
  { how: 'the widget', remove: () => widget()!.remove() },
  {
    how: 'the whole body',
    remove: () => document.body.replaceWith(document.createElement('body')),
  },
])('ends the call when the page removes $how', async ({ remove }) => {
  const script = document.createElement('script');
  script.dataset.agentId = 'agent-1';
  document.body.append(script);
  await import('@/components/embed-popup/standalone-bundle-root');
  await vi.waitFor(
    () => expect(widget()?.shadowRoot?.querySelector('button')).toBeTruthy(),
    HANG_GUARD
  );
  expect(callEnds).not.toHaveBeenCalled();

  remove();

  await vi.waitFor(() => expect(callEnds).toHaveBeenCalledOnce(), HANG_GUARD);
});
