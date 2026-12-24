# homecheck

Tells whether a computer that should stay put is still behind the routers it knows, and which of those
routers has a problem. For a home server, a sensor or anything else that reports from a fixed place
and should notice when it has been moved, or when the network around it has changed.

It learns the routers between the computer and the internet provider once, then checks them again
whenever it is asked. It never signs in to a router. It needs Node 22 or later on macOS, Linux or
Windows, and nothing else. IPv4 only. Windows is new: its tests pass there, but
nobody has used it for real yet.

## How much this proves

It is supporting evidence, a layer behind real authentication and never a replacement for it.

| It looks at | What it is worth |
|---|---|
| The key a router's SSH or HTTPS management port presents, in a completed handshake | The strongest: the router has to hold the private key. Weaker if the maker put one key in every unit |
| The nearest router's address, MAC address and HTTP page | Strong hints. Someone who knows them can copy them |
| The routers' order on the way out | A hint, mostly for finding faults |

The verdict is the computer's own word. Someone who controls the computer can make it say anything, and
someone who can relay its traffic back to the real routers can fool it.

## Use

```bash
git clone https://github.com/curtcox/homecheck && cd homecheck
node src/cli.js setup
```

`setup` prints a link to a page on this computer that goes through everything below, one step at a time:
learn the routers, check, choose where reports go, send one, and install the job. It shows each command
before running it. It works out the current step from the computer itself, so you can stop, do a step by
hand, or come back later. Run it from the folder the job should use, at a commit you have read.

The page can run commands, so only the link has the key to it, it answers nobody but this computer, and it
does not start over SSH or as root. The key lasts until you stop `setup`.

By hand instead:

```bash
node src/cli.js learn
node src/cli.js check
```

`learn` has to be run at the computer itself. It shows each router's address, MAC address and keys to
compare with the routers' labels, and saves them when you type `accept`. Run it again after replacing a
router; updating a router's firmware can also change its key.

A computer on both Ethernet and Wi-Fi can have a different nearest router on each. Be connected to both
when you run `learn`: the other one is learned too, if it leads through the same routers after it, and
`check` accepts whichever is in use. One that leads anywhere else is left out.

| Verdict | Exit code | Meaning |
|---|---|---|
| `home` | 0 | The nearest router is recognised, at least one router proved its key, nothing contradicts |
| `elsewhere` | 2 | A router's address, MAC address or key belongs to another router |
| `unproved` | 3 | Not enough answered to tell |

Below the verdict come the faults: `not-answering`, `route-changed`, `page-changed`, or what contradicted
(`other-address`, `other-mac`, `other-key`). At least one router needs HTTPS or SSH management reachable
from inside the network.

## Reports

Set `send` in `~/.config/homecheck/network.json` to a command. `homecheck report` runs the check and gives
the command this JSON on its standard input:

```json
{
  "version": 1,
  "at": "2026-01-01T00:00:00.000Z",
  "baseline": 1,
  "verdict": "home",
  "faults": [{ "router": "router 2", "problem": "not-answering" }]
}
```

```json
"send": ["curl", "-sS", "--fail", "-4", "--json", "@-", "https://example.com/report"]
```

`baseline` grows by one each time new routers are accepted. The report never holds addresses, MAC
addresses or keys, because they can locate a house and map its network. They stay in `network.json`,
which only you can read. A report that cannot be sent is kept for a day and sent as `missed` with the next.

## Every five minutes

`homecheck schedule` prints the job and installs nothing. On macOS:

```bash
node src/cli.js schedule | sudo tee /Library/LaunchDaemons/homecheck.plist
```

```bash
sudo launchctl bootstrap system /Library/LaunchDaemons/homecheck.plist
```

It is a daemon that runs as you, so it starts without anyone signing in. macOS hides MAC addresses from
some programs that are not Apple's; [Apple exempts](https://developer.apple.com/documentation/technotes/tn3179-understanding-local-network-privacy)
daemons and tools run from Terminal. On Linux it prints two systemd user units; put them where their
comments say, then run `systemctl --user enable --now homecheck.timer` and `loginctl enable-linger`.
On Windows it prints a Task Scheduler task, which `setup` installs.

## Updating

There are no dependencies and no automatic updates. Stay on a commit you have read, and update on purpose.

## What it sends to the network

Pings with a short life towards `1.1.1.1` (`target` in `network.json`), which end at your own routers
except when `learn` looks a few hops further; a connection to each router's ports 22, 80, 443 and 8443
when learning, and to the learned ones after that. The SSH connection stops before signing in, but a
router may log it.
