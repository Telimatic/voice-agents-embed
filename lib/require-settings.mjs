// Stops the container before the server starts when a setting that a call needs is missing or empty.
//
// Without this the server starts and its health check is green, and then each call fails with a 500. The image
// loads this file first (Dockerfile: node --import). "next dev" and "next start" do not load it.
//
// It names the settings that are missing and never prints a value. Exit 1: the server did not start.
import { createRequire } from 'node:module';

const SETTINGS = [
  'LIVEKIT_URL',
  'LIVEKIT_API_KEY',
  'LIVEKIT_API_SECRET',
  'WEB_CALL_SESSION_TOKEN_SECRET',
];

// The loader of Next.js itself. The server takes its settings from the environment and from a mounted .env.local,
// so this check must read both, with the same rules.
const { resolve } = createRequire(import.meta.url);
createRequire(resolve('next/package.json'))('@next/env').loadEnvConfig(process.cwd(), false);

const missing = SETTINGS.filter((name) => !process.env[name]?.trim());
if (missing.length > 0) {
  console.error(
    `STOP: the server did not start. These settings have no value: ${missing.join(', ')}`
  );
  process.exit(1);
}
