# Working on homecheck

- `node --test` before every commit. No dependencies, runtime or development.
- `vendor/fsrouter.mjs` is a copy of `node/fsrouter.mjs` from https://github.com/curtcox/fsrouter. Change it
  there, then copy it here.
- Generic and public: no real addresses, MAC addresses, router keys or names of any network, nor of who
  uses it, in code, tests, commits or issues. Use 192.0.2.0/24, `02:00:00:…` and `example.com`.
- Never sign in to a router, and never put what was learned in a report.
- `src/judge.js` holds the rules, apart from how the facts are gathered. A key is proof; everything else
  is a hint, and the README must not claim more. `src/setup/machine.js` holds the steps of `homecheck setup`
  the same way: a step is done when the computer shows it, never because a button was pressed.
