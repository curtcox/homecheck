/**
 * The page: it shows the state the computer is in and offers that state's actions. It decides
 * nothing. What routers say about themselves is shown as text only, never as markup.
 */
const LOOK_AGAIN_MS = 10_000;
const token = location.hash.slice(1) || sessionStorage.getItem('token') || '';
sessionStorage.setItem('token', token);
history.replaceState(null, '', '/');

const byId = (id) => document.getElementById(id);
/** An element with properties, and children that are elements or text. */
function make(tag, properties = {}, ...children) {
  const element = Object.assign(document.createElement(tag), properties);
  element.append(...children.filter((child) => child !== null));
  return element;
}

let state = null;
/** The step being shown, when it is not the current one. */
let chosen = null;
let busy = false;
let said = { text: '', bad: false };

async function ask(path, body) {
  const headers = { 'X-Homecheck-Token': token };
  try {
    const response = await fetch(`/api/${path}`, body ? { method: 'POST', headers, body: JSON.stringify(body) } : { headers });
    return await response.json();
  } catch {
    return { error: 'Setup does not answer. Start "homecheck setup" again in the terminal, and open the new link.' };
  }
}

async function act(action, body) {
  busy = true;
  said = { text: 'Working…', bad: false };
  const before = state.current;
  drawBusy();
  const answer = await ask(action, body);
  busy = false;
  state = answer.state ?? state;
  // A mistake in a form is said beside it, without emptying what was typed.
  const typed = answer.error && state.current === before;
  said = { text: answer.error ?? answer.said, bad: Boolean(answer.error) };
  if (typed) return drawBusy();
  if (state.current !== before) chosen = null;
  draw();
  byId('step').focus();
}

function drawBusy() {
  for (const button of document.querySelectorAll('button.act')) button.disabled = busy;
  const box = byId('said');
  if (!box) return;
  box.textContent = said.text;
  box.className = said.bad ? 'bad' : '';
}

/* Forms, for the actions that need more than a click */

const field = (label, input) => make('label', {}, label, input);

function router({ address, hop, mac, page, keys, name }) {
  const rows = [
    ['Address', address],
    ['Place', hop === 1 ? 'nearest to this computer' : `${hop} steps out`],
    ['MAC address', mac ?? (hop === 1 ? 'hidden from this program' : 'not visible from here')],
    ...(page ? [['Page', JSON.parse(page).filter((part) => part !== null).join(' · ')]] : []),
    ...keys.map(({ kind, port, sha256 }) => [`${kind === 'ssh' ? 'SSH' : 'HTTPS'} key, port ${port}`, sha256]),
    ...(keys.length ? [] : [['Key', 'none: it cannot prove itself']]),
  ];
  return make(
    'div',
    { className: 'router' },
    make('dl', {}, ...rows.flatMap(([term, value]) => [make('dt', {}, term), make('dd', {}, value)])),
    field('Name, used in reports', make('input', { name: 'name', value: name, maxLength: 40, required: true, autocomplete: 'off' })),
  );
}

const FORMS = {
  accept() {
    const { found } = state;
    if (!found) return null;
    const hidden = !found.routers[0].mac;
    return {
      fields: [
        ...found.routers.map(router),
        ...(found.alternates.length ? [make('p', {}, 'On your other connection, leading to the same routers:')] : []),
        ...found.alternates.map(router),
        ...found.unrelated.map((address) => make('p', {}, `Left out: ${address}, on another connection, does not lead to the same routers.`)),
        ...(hidden ? [make('p', {}, 'The MAC address of the nearest router is hidden. On a Mac, start setup from Terminal with a Node from nodejs.org to see it: macOS hides it from others, such as Homebrew\'s. You can go on without it.')] : []),
        field('Do these match the labels on your routers? Type "accept" to trust them.', make('input', { name: 'word', required: true, autocomplete: 'off', spellcheck: false })),
      ],
      body: (form) => ({ id: found.id, names: form.getAll('name'), word: form.get('word') }),
    };
  },
  send() {
    const value = make('input', { name: 'value', placeholder: 'https://example.com/report', autocomplete: 'off', spellcheck: false });
    const where = field('Address', value);
    const HINTS = { url: ['Address', 'https://example.com/report'], command: ['Command, as a JSON list', '["my-program", "--option"]'] };
    const choice = (kind, text) =>
      make('label', { className: 'choice' }, make('input', {
        type: 'radio', name: 'kind', value: kind, checked: kind === 'url',
        onchange() {
          where.hidden = kind === 'file';
          if (HINTS[kind]) [where.firstChild.data, value.placeholder] = HINTS[kind];
        },
      }), ` ${text}`);
    return {
      fields: [
        choice('url', 'Post them to a web address'),
        choice('command', 'Give them to a command of your own'),
        choice('file', 'Keep them in a file on this computer, reports.jsonl'),
        where,
      ],
      body: (form) => ({ kind: form.get('kind'), value: form.get('value') }),
    };
  },
};

function actionForm({ id, label, admin, commands }, again) {
  const special = FORMS[id];
  const form = special?.();
  if (special && !form) return null;
  const button = make('button', { className: again ? 'act again' : 'act' }, again ? `${label} again` : label);
  return make(
    'form',
    {
      onsubmit(event) {
        event.preventDefault();
        if (!busy) act(id, form ? form.body(new FormData(event.target)) : {});
      },
    },
    ...(form?.fields ?? []),
    button,
    commands.length
      ? make('details', {}, make('summary', {}, admin ? 'What this does, as administrator' : 'What this does'), make('pre', {}, commands.join('\n')))
      : null,
  );
}

/* The page */

function draw() {
  const { states, system, others } = state;
  const shown = states.find(({ id }) => id === (chosen ?? state.current));
  const number = states.findIndex(({ id }) => id === state.current) + 1;
  byId('steps').replaceChildren(
    ...states.map(({ id, title, status }, i) =>
      make('li', { className: status }, make('button', {
        type: 'button',
        disabled: status === 'later',
        ariaCurrent: id === shown?.id ? 'step' : null,
        onclick() {
          chosen = id === state.current ? null : id;
          said = { text: '', bad: false };
          draw();
          byId('step').focus();
        },
      }, make('span', { className: 'mark', ariaHidden: 'true' }, status === 'done' ? '✓' : String(i + 1)), make('span', {}, title))),
    ),
  );
  if (!shown) {
    byId('place').textContent = `homecheck does not run on this system (${system}).`;
    byId('step').replaceChildren(make('p', {}, 'It runs on a Mac, on Windows and on Linux.'));
  } else {
    byId('place').textContent = shown.final && !chosen ? `${system} · done` : `${system} · step ${number} of ${states.length}`;
    const past = shown.status === 'done';
    byId('step').replaceChildren(
      make('h2', {}, shown.title),
      make('p', { className: 'goal' }, past ? `Done: ${shown.goal}` : shown.final ? shown.goal : `Done when: ${shown.goal}`),
      ...shown.notes.map((note) => make('p', {}, note)),
      ...shown.actions.map((action) => actionForm(action, past || (action.id === 'look' && state.found))).filter(Boolean),
      ...(shown.actions.length || shown.final ? [] : [make('form', { onsubmit(event) { event.preventDefault(); refresh(); } }, make('button', { className: 'act' }, 'Look again'))]),
      make('p', { id: 'said', role: 'status' }),
    );
  }
  byId('others').replaceChildren(
    make('details', {}, make('summary', {}, `The steps on ${others.map(({ name }) => name).join(' and ')}`),
      ...others.flatMap(({ name, states: steps }) => [make('h3', {}, name), make('ol', {}, ...steps.map(({ title, goal }, i) => make('li', {}, `${i + 1}. ${title}. ${goal}`)))]),
    ),
  );
  drawBusy();
}

async function refresh() {
  const answer = await ask('state');
  if (busy) return;
  if (answer.state) {
    const same = JSON.stringify(answer.state) === JSON.stringify(state);
    if (state && answer.state.current !== state.current) chosen = null;
    state = answer.state;
    if (same) return;
    said = { text: '', bad: false };
    return draw();
  }
  byId('place').textContent = answer.error;
}

await refresh();
// Only while a step waits for the computer; the others change by a click here.
setInterval(() => {
  const waiting = state?.states.find(({ id }) => id === state.current)?.waits;
  if (waiting && !busy && !chosen && !document.hidden) refresh();
}, LOOK_AGAIN_MS);
