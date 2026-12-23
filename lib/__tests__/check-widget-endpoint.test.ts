import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { endpointProblem, pathsWithout } from '../check-widget-endpoint.mjs';

const GOOD = 'https://widget.acme-calls.io/api/connection-details';

describe('endpointProblem', () => {
  it('accepts the whole address of a server', () => {
    expect(endpointProblem(GOOD)).toBe('');
  });

  it('accepts the address that the production image gets', () => {
    const line = readFileSync('deploy/public-values/main.env', 'utf8')
      .split('\n')
      .find((text) => text.startsWith('NEXT_PUBLIC_CONN_DETAILS_ENDPOINT='));
    expect(endpointProblem(line?.slice(line.indexOf('=') + 1) ?? '')).toBe('');
  });

  it.each([
    ['nothing', ''],
    ['the word undefined', 'undefined'],
    ['the path alone', '/api/connection-details'],
    ['no TLS', 'http://widget.acme-calls.io/api/connection-details'],
    ['a laptop', 'https://localhost:3091/api/connection-details'],
    ['a laptop with a dot at the end', 'https://localhost./api/connection-details'],
    ['a reserved ending with a dot', 'https://widget.example.com./api/connection-details'],
    ['an IP address', 'https://127.0.0.1/api/connection-details'],
    ['an IPv6 address', 'https://[::1]/api/connection-details'],
    ['a name with no domain', 'https://your-server/api/connection-details'],
    ['a reserved ending', 'https://build.invalid/api/connection-details'],
    ['an example name', 'https://widget.example.com/api/connection-details'],
    ['no path', 'https://widget.acme-calls.io/'],
    ['a login in the address', 'https://user:word@widget.acme-calls.io/api/connection-details'],
    ['a query', `${GOOD}?key=1`],
    ['a space at the end', `${GOOD} `],
  ])('refuses %s', (_name, value) => {
    expect(endpointProblem(value)).not.toBe('');
  });
});

// A public value with no ARG does not reach the build, and Docker only warns about it.
describe('deploy/public-values/main.env', () => {
  it('has an ARG in the Dockerfile for each of its names', () => {
    const names = readFileSync('deploy/public-values/main.env', 'utf8').match(/^[A-Z]\w*(?==)/gm);
    const args = readFileSync('Dockerfile', 'utf8').match(/(?<=^ARG )\w+$/gm);
    expect(args).toEqual(expect.arrayContaining(names ?? ['a name']));
  });
});

describe('pathsWithout', () => {
  let build: string;

  beforeEach(() => {
    build = mkdtempSync(join(tmpdir(), 'widget-build-'));
    mkdirSync(join(build, 'pages/chunks'), { recursive: true });
    writeFileSync(join(build, 'pages/chunks/a.js'), 'fetch("/other")');
    writeFileSync(join(build, 'popup.js'), `fetch("${GOOD}")`);
  });

  afterEach(() => rmSync(build, { recursive: true, force: true }));

  it('names the file or the folder that does not hold the address', () => {
    const paths = [join(build, 'popup.js'), join(build, 'pages')];
    expect(pathsWithout(GOOD, paths)).toEqual([join(build, 'pages')]);
  });

  it('finds the address in one file of a folder', () => {
    writeFileSync(join(build, 'pages/chunks/b.js'), `x="${GOOD}"`);
    expect(pathsWithout(GOOD, [join(build, 'pages')])).toEqual([]);
  });
});
