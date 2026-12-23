// @vitest-environment node
//
// The file runs as the image runs it: node loads it before the program. So each case is a real process.
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

const SETTINGS = {
  LIVEKIT_URL: 'wss://value-one',
  LIVEKIT_API_KEY: 'value-two',
  LIVEKIT_API_SECRET: 'value-three',
  WEB_CALL_SESSION_TOKEN_SECRET: 'value-four',
};

describe('require-settings', () => {
  let app: string;

  beforeEach(() => {
    app = mkdtempSync(join(tmpdir(), 'widget-app-'));
  });

  afterEach(() => rmSync(app, { recursive: true, force: true }));

  function start(settings: Record<string, string | undefined>) {
    const file = resolve('lib/require-settings.mjs');
    const run = spawnSync(process.execPath, ['--import', file, '-e', 'console.log("it runs")'], {
      cwd: app,
      env: { NODE_ENV: 'production', ...settings },
      encoding: 'utf8',
    });
    return { status: run.status, output: run.stdout + run.stderr };
  }

  it('lets the server start when the environment has each setting', () => {
    expect(start(SETTINGS)).toEqual({ status: 0, output: 'it runs\n' });
  });

  it('lets the server start when a mounted .env.local has each setting', () => {
    const lines = Object.entries(SETTINGS).map(([name, value]) => `${name}="${value}"\n`);
    writeFileSync(join(app, '.env.local'), lines.join(''));
    expect(start({})).toEqual({ status: 0, output: 'it runs\n' });
  });

  it.each([
    ['LIVEKIT_URL', undefined],
    ['LIVEKIT_API_KEY', undefined],
    ['LIVEKIT_API_SECRET', undefined],
    ['WEB_CALL_SESSION_TOKEN_SECRET', undefined],
    ['LIVEKIT_API_KEY', ''],
    ['LIVEKIT_API_SECRET', '  '],
  ])('stops the start and names only %s when its value is %j', (name, value) => {
    const { status, output } = start({ ...SETTINGS, [name]: value });
    expect(status).toBe(1);
    expect(output).not.toContain('it runs');
    expect(Object.keys(SETTINGS).filter((other) => output.includes(other))).toEqual([name]);
    expect(output).not.toContain('value-');
  });

  it('names a setting that is empty in the file, and no value of the file', () => {
    writeFileSync(join(app, '.env.local'), 'LIVEKIT_API_KEY=\nLIVEKIT_URL=wss://value-one\n');
    const { status, output } = start({});
    expect(status).toBe(1);
    expect(output).toContain('LIVEKIT_API_KEY, LIVEKIT_API_SECRET, WEB_CALL_SESSION_TOKEN_SECRET');
    expect(output).not.toContain('value-one');
  });
});
