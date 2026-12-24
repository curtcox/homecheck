/**
 * The job that reports every five minutes, for launchd, systemd or Windows' Task Scheduler.
 *
 * On macOS it is a daemon, run as this user: it starts without anyone signing in, and macOS does not
 * hide the local network from daemons as it does from an agent's programs (Apple TN3179).
 */
import { realpathSync } from 'node:fs';

export const PLIST = '/Library/LaunchDaemons/homecheck.plist';

const xml = (text) =>
  text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');

/**
 * Homebrew keeps Node in a folder named by its version, which the next upgrade deletes. It also
 * keeps a link that always leads to the current one: a job has to use that.
 */
export function lastingNode(node, resolve = realpathSync) {
  const [, prefix, formula] = node.match(/^(.*)\/Cellar\/([^/]+)\/[^/]+\/bin\/node$/) ?? [];
  if (!prefix) return node;
  const link = `${prefix}/opt/${formula}/bin/node`;
  try {
    return resolve(link) === resolve(node) ? link : node;
  } catch {
    return node;
  }
}

export function launchd({ node, script, path, user, home, dir }) {
  const environment = Object.entries({ PATH: path, HOME: home, HOMECHECK_DIR: dir })
    .map(([name, value]) => `    <key>${name}</key>\n    <string>${xml(value)}</string>`)
    .join('\n');
  const strings = [node, script, 'report'].map((part) => `    <string>${xml(part)}</string>`).join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key>
  <string>homecheck</string>
  <key>UserName</key>
  <string>${xml(user)}</string>
  <key>ProgramArguments</key>
  <array>
${strings}
  </array>
  <key>EnvironmentVariables</key>
  <dict>
${environment}
  </dict>
  <key>RunAtLoad</key>
  <true/>
  <key>StartInterval</key>
  <integer>300</integer>
</dict>
</plist>
`;
}

const quote = (text) => `"${text.replaceAll('\\', '\\\\').replaceAll('"', '\\"').replaceAll('%', '%%')}"`;

/** The two units, by file name. */
export const units = ({ node, script, path, dir }) => ({
  'homecheck.service': `[Service]
Type=oneshot
Environment=${quote(`PATH=${path}`)}
Environment=${quote(`HOMECHECK_DIR=${dir}`)}
ExecStart=${[node, script, 'report'].map(quote).join(' ')}
`,
  'homecheck.timer': `[Timer]
OnBootSec=1min
OnUnitActiveSec=5min

[Install]
WantedBy=timers.target
`,
});

export const systemd = (job) =>
  Object.entries(units(job))
    .map(([name, text]) => `# ~/.config/systemd/user/${name}\n${text}`)
    .join('\n');

/**
 * A task that runs as this user whether or not they are signed in, without keeping a password
 * (S4U). A task cannot set variables, so it always uses the default folder.
 */
export const taskXml = ({ node, script, user }) => `<?xml version="1.0" encoding="UTF-16"?>
<Task version="1.2" xmlns="http://schemas.microsoft.com/windows/2004/02/mit/task">
  <Triggers>
    <TimeTrigger>
      <Repetition><Interval>PT5M</Interval></Repetition>
      <StartBoundary>2026-01-01T00:00:00</StartBoundary>
    </TimeTrigger>
  </Triggers>
  <Principals>
    <Principal id="Author">
      <UserId>${xml(user)}</UserId>
      <LogonType>S4U</LogonType>
      <RunLevel>LeastPrivilege</RunLevel>
    </Principal>
  </Principals>
  <Settings>
    <MultipleInstancesPolicy>IgnoreNew</MultipleInstancesPolicy>
    <DisallowStartIfOnBatteries>false</DisallowStartIfOnBatteries>
    <StopIfGoingOnBatteries>false</StopIfGoingOnBatteries>
    <StartWhenAvailable>true</StartWhenAvailable>
    <ExecutionTimeLimit>PT4M</ExecutionTimeLimit>
  </Settings>
  <Actions Context="Author">
    <Exec>
      <Command>${xml(node)}</Command>
      <Arguments>${xml(`"${script}" report`)}</Arguments>
    </Exec>
  </Actions>
</Task>
`;
