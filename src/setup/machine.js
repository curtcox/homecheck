/**
 * The way from a fresh computer to one that reports, as a state machine for each system. A state
 * is left when the computer shows that its goal is met (`done`), never because a button was pressed:
 * the current state is always worked out from facts, so it is right after a restart, after a step
 * done by hand, and when something that worked stops working. Pure: facts.js gathers the facts and
 * actions.js acts.
 */

/**
 * @typedef {{
 *   platform: string, tools: { name: string, ok: boolean, needed: boolean, help: string }[],
 *   baseline: number | null, found: object | null, verdict: { verdict: string, faults: object[] } | null,
 *   send: string[] | null, tried: boolean,
 *   job: { installed: boolean, started: boolean, lingers: boolean, other: boolean }, reporting: boolean,
 *   commands: Record<string, string[]> }} Facts
 */

const PROBLEMS = {
  'not-answering': 'is not answering',
  'route-changed': 'is not where it was on the way out',
  'page-changed': 'shows another page',
  'other-address': 'has another address',
  'other-mac': 'has another MAC address',
  'other-key': 'has another key',
};
const faultNotes = ({ faults }) =>
  faults.map(({ router, problem }) => `${router} ${PROBLEMS[problem] ?? 'has a problem'}.`);

const TOOLS = {
  title: 'Check this computer',
  goal: 'Everything homecheck uses is here.',
  done: ({ tools }) => tools.every(({ ok, needed }) => ok || !needed),
  notes: ({ tools }) => tools.filter(({ ok }) => !ok).map(({ name, help }) => `${name} is missing. ${help}`),
  actions: [],
};
const ROUTERS = {
  title: 'Learn your routers',
  goal: 'You have compared the routers with their labels and accepted them.',
  done: ({ baseline }) => baseline !== null,
  notes: () => ['Do this at home, connected the way this computer will stay connected. If it uses both Ethernet and Wi-Fi, connect both.'],
  actions: ['look', 'accept'],
};
const HOME = {
  title: 'Check that this is home',
  goal: 'The verdict is "home".',
  done: ({ verdict }) => verdict?.verdict === 'home',
  notes: ({ verdict }) =>
    verdict && verdict.verdict !== 'home'
      ? [`The last verdict was "${verdict.verdict}".`, ...faultNotes(verdict), 'If you replaced or updated a router, learn the routers again.']
      : [],
  actions: ['check'],
};
const SEND = {
  title: 'Choose where reports go',
  goal: 'homecheck has a command to give each report to.',
  done: ({ send }) => send !== null,
  notes: () => ['A report has the verdict and any faults, by the router names you chose. It never has addresses, MAC addresses or keys.'],
  actions: ['send'],
};
const TRY = {
  title: 'Send one report',
  goal: 'One report has arrived, so the job will work too.',
  done: ({ tried }) => tried,
  notes: ({ send }) => (send ? [`It runs: ${send.join(' ')}`] : []),
  actions: ['try'],
};
const REPORTING = {
  title: "Wait for the job's report",
  goal: 'The job has reported by itself within the last 15 minutes.',
  done: ({ reporting }) => reporting,
  notes: () => ['This can take five minutes, and the page keeps looking. If nothing comes, send one report again to see what goes wrong.'],
  actions: [],
  waits: true,
};
const RUNNING = {
  title: 'homecheck is running',
  goal: 'It checks and reports every five minutes, also after a restart.',
  done: () => false,
  notes: ({ verdict }) => (verdict ? faultNotes(verdict) : []),
  actions: [],
  final: true,
  waits: true,
};
const replaces = ({ job }) => (job.other ? ['Another homecheck job is installed here, with other settings. This replaces it.'] : []);

const chain = (prefix, states) => {
  const names = Object.keys(states);
  return Object.fromEntries(
    names.map((name, i) => [`${prefix}.${name}`, { ...states[name], next: names[i + 1] ? `${prefix}.${names[i + 1]}` : null }]),
  );
};
const COMMON = { tools: TOOLS, routers: ROUTERS, home: HOME, send: SEND, try: TRY };

export const MACHINES = {
  darwin: {
    name: 'Mac',
    start: 'mac.tools',
    states: chain('mac', {
      ...COMMON,
      install: {
        title: 'Install the job',
        goal: 'macOS has the job, and it runs as you.',
        done: ({ job }) => job.installed,
        notes: (facts) => ['macOS asks for an administrator password in its own window. homecheck never sees it.', ...replaces(facts)],
        actions: ['install'],
      },
      start: {
        title: 'Start the job',
        goal: 'macOS runs the job, now and after every restart.',
        done: ({ job }) => job.started,
        notes: () => ['The job is installed but not running.'],
        actions: ['install'],
      },
      reporting: REPORTING,
      running: RUNNING,
    }),
  },
  win32: {
    name: 'Windows',
    start: 'windows.tools',
    states: chain('windows', {
      ...COMMON,
      install: {
        title: 'Install the job',
        goal: 'Task Scheduler runs the job as you, signed in or not.',
        done: ({ job }) => job.installed,
        notes: (facts) => ['Windows asks for permission in its own window.', ...replaces(facts)],
        actions: ['install'],
      },
      reporting: REPORTING,
      running: RUNNING,
    }),
  },
  linux: {
    name: 'Linux',
    start: 'linux.tools',
    states: chain('linux', {
      ...COMMON,
      install: {
        title: 'Install the job',
        goal: 'systemd has the job among your own units.',
        done: ({ job }) => job.installed,
        notes: replaces,
        actions: ['install'],
      },
      start: {
        title: 'Start the job',
        goal: 'The timer is on.',
        done: ({ job }) => job.started,
        notes: () => [],
        actions: ['start'],
      },
      linger: {
        title: 'Keep it running when you are signed out',
        goal: 'systemd starts your units when the computer starts.',
        done: ({ job }) => job.lingers,
        notes: () => ['Some systems ask for an administrator password. If this fails, run the command in a terminal.'],
        actions: ['linger'],
      },
      reporting: REPORTING,
      running: RUNNING,
    }),
  },
};

export const ACTIONS = {
  look: { label: 'Look at the routers' },
  accept: { label: 'Accept these routers' },
  check: { label: 'Check now' },
  send: { label: 'Save' },
  try: { label: 'Send one report' },
  install: { label: 'Install and start', admin: true },
  start: { label: 'Start' },
  linger: { label: 'Keep it running' },
};

/** The states passed, and the one the computer is in. Null for a system homecheck does not run on. */
export function locate(facts, machines = MACHINES) {
  const machine = machines[facts.platform];
  if (!machine) return null;
  const passed = [];
  let current = machine.start;
  while (machine.states[current].next && machine.states[current].done(facts)) {
    passed.push(current);
    current = machine.states[current].next;
  }
  return { current, passed };
}

/** An action belongs to the current state, or to one passed, to do again. Nothing can be skipped. */
export function allowed(facts, action) {
  const place = locate(facts);
  if (!place) return false;
  const { states } = MACHINES[facts.platform];
  return [...place.passed, place.current].some((id) => states[id].actions.includes(action));
}

const outline = ({ name, states }) => ({ name, states: Object.values(states).map(({ title, goal }) => ({ title, goal })) });

/** All that the page shows. */
export function view(facts) {
  const others = Object.entries(MACHINES).filter(([platform]) => platform !== facts.platform);
  const place = locate(facts);
  const base = { others: others.map(([, machine]) => outline(machine)) };
  if (!place) return { ...base, system: facts.platform, states: [] };
  const { name, states } = MACHINES[facts.platform];
  return {
    ...base,
    system: name,
    current: place.current,
    found: facts.found,
    states: Object.entries(states).map(([id, state]) => {
      const status = place.passed.includes(id) ? 'done' : id === place.current ? 'current' : 'later';
      return {
        id,
        title: state.title,
        goal: state.goal,
        status,
        final: Boolean(state.final),
        waits: Boolean(state.waits),
        notes: status === 'later' ? [] : state.notes(facts),
        actions: status === 'later' ? [] : state.actions.map((action) => ({ id: action, ...ACTIONS[action], commands: facts.commands[action] ?? [] })),
      };
    }),
  };
}
