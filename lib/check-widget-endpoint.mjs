// Stops the image build when the address that the widget calls is missing or made up.
//
// The widget runs on the pages of other sites. With no address it asks the site that it is on, and with a
// made-up one it asks nobody. The build is green both times, and then every call fails.
//
// Usage: node lib/check-widget-endpoint.mjs [BUILT FILE OR FOLDER ...]
// It reads NEXT_PUBLIC_CONN_DETAILS_ENDPOINT. Each path must hold that address, in the file or in one file of
// the folder, so a build that did not take the address stops too. Exit 0: all good. 1: the last line says why.
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const NAME = 'NEXT_PUBLIC_CONN_DETAILS_ENDPOINT';
const PATHNAME = '/api/connection-details';
// The names that never belong to a real server (RFC 2606 and RFC 6761), and an IP address.
const MADE_UP =
  /(^|\.)(invalid|test|example|localhost|local)$|(^|\.)example\.(com|net|org)$|^[\d.]+$|^\[/;

/** What is wrong with the address, or an empty string. */
export function endpointProblem(value) {
  if (!value) return `${NAME} is missing`;
  const url = URL.canParse(value) ? new URL(value) : null;
  if (url?.protocol !== 'https:') return `${NAME} is not an https:// address`;
  // A dot at the end is legal and names the same host, so take it off before the name is judged.
  const host = url.hostname.replace(/\.$/, '');
  if (!host.includes('.') || MADE_UP.test(host)) {
    return `${NAME} has a made-up host: ${url.hostname}`;
  }
  if (value !== `https://${url.host}${PATHNAME}`) {
    return `${NAME} must be https://<your host>${PATHNAME} and nothing more`;
  }
  return '';
}

/** The paths of a build that do not hold the address. */
export function pathsWithout(value, paths) {
  return paths.filter((path) => {
    const files = statSync(path).isDirectory()
      ? readdirSync(path, { recursive: true, withFileTypes: true })
          .filter((entry) => entry.isFile())
          .map((entry) => join(entry.parentPath, entry.name))
      : [path];
    return !files.some((name) => readFileSync(name, 'utf8').includes(value));
  });
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const value = process.env[NAME] ?? '';
  let problem = endpointProblem(value);
  if (!problem) {
    const without = pathsWithout(value, process.argv.slice(2));
    if (without.length > 0) problem = `${NAME} is not in the build: ${without.join(', ')}`;
  }
  console.log(problem ? `STOP: ${problem}` : `${NAME} is good`);
  process.exitCode = problem ? 1 : 0;
}
