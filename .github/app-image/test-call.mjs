// The two requests that a call starts with, asked inside the container of the image test (test-image.sh).
// The answers need no LiveKit server: the app makes and checks the tokens itself. Exit 1: the first line says why.
async function ask(body) {
  const answer = await fetch(`http://127.0.0.1:${process.env.PORT}/api/connection-details`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(20000),
  });
  const text = await answer.text();
  // The widget runs on other sites, so a browser drops an answer without this header.
  const open = answer.headers.get('access-control-allow-origin') === '*';
  return { status: answer.status, open, text, said: `${answer.status} ${text.slice(0, 200)}` };
}

function check(what, good, answer) {
  if (good) return;
  console.log(`${what}: the answer was ${answer.said} (open to other sites: ${answer.open})`);
  process.exit(1);
}

const call = await ask({ agentId: 'image-test' });
const details = call.status === 200 ? JSON.parse(call.text) : {};
check(
  'a call gets a token',
  call.open &&
    details.serverUrl?.startsWith('wss://') &&
    details.participantToken?.split('.').length === 3,
  call
);

const session = await ask({ agentId: 'image-test', sessionToken: 'not-a-token' });
check(
  'a wrong session token is refused',
  session.open && session.status === 401 && session.text.includes('invalid_session_token'),
  session
);
