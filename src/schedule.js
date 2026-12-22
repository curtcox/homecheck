/**
 * The job that reports every five minutes, for launchd or systemd. Printed, never installed.
 *
 * On macOS it is a daemon, run as this user: it starts without anyone signing in, and macOS does not
 * hide the local network from daemons as it does from an agent's programs (Apple TN3179).
 */
const xml = (text) => text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');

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

export const systemd = ({ node, script, path, dir }) => `# ~/.config/systemd/user/homecheck.service
[Service]
Type=oneshot
Environment=${quote(`PATH=${path}`)}
Environment=${quote(`HOMECHECK_DIR=${dir}`)}
ExecStart=${[node, script, 'report'].map(quote).join(' ')}

# ~/.config/systemd/user/homecheck.timer
[Timer]
OnBootSec=1min
OnUnitActiveSec=5min

[Install]
WantedBy=timers.target
`;
