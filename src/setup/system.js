/** What setting up needs from each system: the job's place, whether it runs, and installing it. */
import { mkdir, readFile, stat, writeFile } from 'node:fs/promises';
import { homedir, userInfo } from 'node:os';
import { join } from 'node:path';
import { jobText } from '../job.js';
import { run } from '../run.js';
import { PLIST, units } from '../schedule.js';

const ASK_MS = 280_000;
const LABEL = 'homecheck';
const unitDirectory = () => join(process.env.XDG_CONFIG_HOME || join(homedir(), '.config'), 'systemd', 'user');
const worked = async (argv) => (await run(argv)).code === 0;
const fileAt = async (path) => {
  try {
    return { text: await readFile(path, 'utf8'), since: (await stat(path)).mtimeMs };
  } catch {
    return null;
  }
};

/** Run it, and fail with what it said. */
async function must(argv, options) {
  const { code, output } = await run(argv, options);
  if (code !== 0) throw new Error(output.trim().slice(0, 1000) || `${argv[0]} failed (${code ?? 'stopped'})`);
  return output.trim();
}

const shell = (text) => `'${text.replaceAll("'", `'\\''`)}'`;

/**
 * As root, in one go. The job travels inside the command and not in a file, which another program
 * of this user could change between the click and the password.
 */
export function macScript(plist, path = PLIST) {
  const [file, fresh] = [shell(path), shell(`${path}.new`)];
  return [
    'set -e',
    `echo ${Buffer.from(plist).toString('base64')} | /usr/bin/base64 -D > ${fresh}`,
    `/usr/sbin/chown root:wheel ${fresh}`,
    `/bin/chmod 644 ${fresh}`,
    `/bin/mv ${fresh} ${file}`,
    `if /bin/launchctl print system/${LABEL} >/dev/null 2>&1; then /bin/launchctl bootout system/${LABEL}; sleep 2; fi`,
    `/bin/launchctl bootstrap system ${file}`,
  ].join('\n');
}
export const appleScript = (script) =>
  `do shell script "${script.replaceAll('\\', '\\\\').replaceAll('"', '\\"')}" with prompt "homecheck wants to install its job." with administrator privileges`;

const encoded = (script) => Buffer.from(script, 'utf16le').toString('base64');
/** As on a Mac: the task travels inside the elevated command. */
export function windowsScript(xml) {
  const inner = `$ErrorActionPreference = 'Stop'; try { $xml = [Text.Encoding]::Unicode.GetString([Convert]::FromBase64String('${encoded(xml)}')); Register-ScheduledTask -TaskName ${LABEL} -Xml $xml -Force | Out-Null; Start-ScheduledTask -TaskName ${LABEL} } catch { exit 1 }`;
  return `$ErrorActionPreference = 'Stop'; $p = Start-Process powershell -Verb RunAs -WindowStyle Hidden -Wait -PassThru -ArgumentList '-NoProfile -NonInteractive -EncodedCommand ${encoded(inner)}'; exit $p.ExitCode`;
}

const NONE = { installed: false, started: false, lingers: false, other: false, since: 0 };

export const SYSTEMS = {
  darwin: {
    tools: [],
    async job({ dir }) {
      const file = await fileAt(PLIST);
      if (!file) return NONE;
      // Another folder means other routers and another place for reports: not the job set up here.
      const ours = file.text.includes(`<string>${dir}</string>`);
      if (!ours) return { ...NONE, other: true };
      return { ...NONE, installed: true, started: await worked(['/bin/launchctl', 'print', `system/${LABEL}`]), since: file.since };
    },
    install: (job) =>
      must(['/usr/bin/osascript', '-e', appleScript(macScript(jobText(job, 'darwin')))], { timeoutMs: ASK_MS }),
    commands: ({ node, script }) => ({
      install: [`${shell(node)} ${shell(script)} schedule | sudo tee ${PLIST}`, `sudo launchctl bootout system/${LABEL}   (only if a job is running)`, `sudo launchctl bootstrap system ${PLIST}`],
    }),
  },
  linux: {
    tools: [
      { name: 'ip', argv: ['ip', '-V'], needed: true, help: 'Install iproute2 (Debian, Ubuntu) or iproute (Fedora).' },
      { name: 'ping', argv: ['ping', '-V'], needed: true, help: 'Install iputils-ping (Debian, Ubuntu) or iputils (Fedora).' },
      { name: 'systemd for users', argv: ['systemctl', '--user', 'show-environment'], needed: true, help: 'Sign in on the computer itself and start setup again. Without systemd, run "homecheck report" every five minutes with another scheduler.' },
    ],
    async job(job) {
      const files = await Promise.all(Object.keys(units(job)).map((name) => fileAt(join(unitDirectory(), name))));
      if (files.includes(null)) return NONE;
      const ours = files[0].text.includes(`HOMECHECK_DIR=${job.dir}"`);
      if (!ours) return { ...NONE, other: true };
      const [started, linger] = await Promise.all([
        worked(['systemctl', '--user', 'is-active', `${LABEL}.timer`]),
        run(['loginctl', 'show-user', userInfo().username, '--property=Linger']),
      ]);
      return { installed: true, started, lingers: linger.output.includes('Linger=yes'), other: false, since: files[1].since };
    },
    async install(job) {
      await mkdir(unitDirectory(), { recursive: true });
      for (const [name, text] of Object.entries(units(job))) await writeFile(join(unitDirectory(), name), text);
      return must(['systemctl', '--user', 'daemon-reload']);
    },
    start: () => must(['systemctl', '--user', 'enable', '--now', `${LABEL}.timer`]),
    linger: () => must(['loginctl', 'enable-linger'], { timeoutMs: ASK_MS }),
    commands: (job) => ({
      install: [...Object.keys(units(job)).map((name) => `write ${join(unitDirectory(), name)}`), 'systemctl --user daemon-reload'],
      start: [`systemctl --user enable --now ${LABEL}.timer`],
      linger: ['loginctl enable-linger'],
    }),
  },
  win32: {
    tools: [
      { name: 'PowerShell', argv: ['powershell', '-NoProfile', '-Command', 'exit 0'], needed: true, help: 'It comes with Windows; check that it is not blocked.' },
    ],
    /** Without elevation Windows may not show the task, so what was installed from here counts too. */
    async job(_, installedAt) {
      const installed = (await worked(['schtasks', '/Query', '/TN', LABEL])) || Boolean(installedAt);
      return { ...NONE, installed, started: installed, since: installedAt ?? 0 };
    },
    install: (job) =>
      must(['powershell', '-NoProfile', '-NonInteractive', '-Command', windowsScript(jobText(job, 'win32'))], { timeoutMs: ASK_MS }),
    commands: ({ node, script }) => ({
      install: [`& "${node}" "${script}" schedule > homecheck.xml`, `schtasks /Create /TN ${LABEL} /XML homecheck.xml   (as administrator)`],
    }),
  },
};
