/** What every handler under setup/api does: refuse strangers, act, and answer with the new state. */
import { timingSafeEqual } from 'node:crypto';
import { RUN } from './actions.js';
import { facts } from './facts.js';
import { allowed, view } from './machine.js';

const MAX_BODY = 64 * 1024;

/**
 * This app runs commands, so a page elsewhere must not reach it. Only the link printed in the
 * terminal has the token, which the page sends in a header of its own: another site cannot know the
 * one or send the other. The host is checked too, against a name that was pointed at this computer.
 */
export function trusted(env) {
  const [given, token] = [env.HTTP_X_HOMECHECK_TOKEN, env.HOMECHECK_SETUP_TOKEN].map((text) => Buffer.from(text ?? ''));
  return (
    token.length > 0 &&
    given.length === token.length &&
    timingSafeEqual(given, token) &&
    env.HTTP_HOST === `127.0.0.1:${env.SERVER_PORT}` &&
    (env.HTTP_ORIGIN ?? `http://${env.HTTP_HOST}`) === `http://${env.HTTP_HOST}`
  );
}

async function input() {
  let text = '';
  for await (const chunk of process.stdin) {
    text += chunk;
    if (text.length > MAX_BODY) throw new Error('That is too much.');
  }
  return text ? JSON.parse(text) : {};
}

/** Exit code 1 becomes 400 (fsrouter §5.3.6). */
export async function handle(action) {
  let answer;
  try {
    if (!trusted(process.env)) throw Object.assign(new Error('Open the link that setup printed in the terminal.'), { stranger: true });
    // The commands run from here have no use for it.
    delete process.env.HOMECHECK_SETUP_TOKEN;
    if (!action) answer = { state: view(await facts()) };
    else {
      const given = await input();
      if (!allowed(await facts(), action)) throw new Error('An earlier step has to be done first.');
      const said = await RUN[action](given);
      answer = { said, state: view(await facts()) };
    }
  } catch (error) {
    process.exitCode = 1;
    answer = { error: error.message, stranger: error.stranger };
    if (!error.stranger) answer.state = view(await facts());
  }
  process.stdout.write(JSON.stringify(answer));
}
