# Development — PaperHome (Tizen client)

Status legend: **[verified]** · **[reported]** · **[planned]**.

## 1. Setup [verified against README]

- Python 3.9+ for the tools and Node.js for the JS tests.
- To build installable packages: Tizen Studio with the Samsung TV and Certificate extensions, the `tv-samsung` profile, Tizen 8.0, and a certificate profile that has the Samsung device-control privilege.

## 2. Tests

```sh
python3 -m unittest discover -s tests -v
node --test 'tests/*.test.js'          # Node 18+; Node 24 needs the glob, not a directory
PAPERHOME_BROWSER_TESTS=1 python3 -m unittest tests.test_cache_browser -v   # optional, needs Playwright + Chrome
```

- **[verified 2026-12-29]** Python: 6 tests, 5 pass and 1 skipped (the browser test is opt-in). Node: 30/30 pass, checked under TZ=America/Los_Angeles, UTC, Europe/London, Australia/Sydney and Pacific/Kiritimati.
- The Node tests are ported from the private 0.4.19 scripts (batching, manual refresh, sleep gate, drift and schedule) and load the app through `tests/helpers.js`.
- **[not verified here]** `tests/test_cache_browser.py` (ported from the private cache check, which passed in Chrome per the Codex session) couldn't run on the maintainer's Mac, because no complete Playwright install was available.
- The tests don't emulate firmware, hardware wakes, signing or power. Real-device verification is a separate step that only the maintainer performs.

## 3. Build → sign → deploy

```sh
python3 tools/configure.py YOUR_SERVER_HOST --telemetry-port 8088 --dashboard-port 8080 --output build/app
# sign build/app with your own certificate profile in Tizen Studio → your-signed.wgt
python3 tools/deployment.py /path/to/your-signed.wgt --revision N   # → dist/ (SSSP files)
```

`build/` and `dist/` are ignored by Git. Never commit them.

**Maintainer production rollout [reported]:** The production server hosts packages on port 8088 and can assign a package (stable, trial or recovery) to each display. The procedure that worked for 0.4.19:

1. Build and sign. Check the signing certificates match the installed app.
2. Prepare a signed **recovery** package equivalent to the current stable release, with a new, higher revision number. Never reuse a deployed version or revision (a legacy recovery package already used 0.4.19's number, so it was preserved separately).
3. Put the trial on **one** display only. The maintainer switches that display's content source (Custom → Phone → Custom) to trigger the install.
4. Check from the server logs: package download, version launched, image fetched and matching the latest render, 3/3 wake pairs, sleep requested, battery and drift.
5. Leave the other display on stable as a control through at least one scheduled sunrise refresh before upgrading it.

## 4. Privacy scan before every commit

```sh
git diff --cached --name-only
git diff --cached | grep -nEi '([0-9]{1,3}\.){3}[0-9]{1,3}|@[a-z0-9-]+\.[a-z]{2,}|token|secret|password|serial|duid|mac address' \
  | grep -vE '192\.0\.2\.|198\.51\.100\.|203\.0\.113\.|127\.0\.0\.1|0\.0\.0\.0'
```

Also make sure no `*.wgt`, signature XML, certificate, `build/`, `dist/` or log files are staged.

## 5. Private configuration (maintainers)

Signed packages, certificate profiles and real server origins belong in `~/Projects/PaperHomePrivate/tizen/` (folders created 2026-12-28, nothing moved yet). The private repo's `panel.local.json` and `prepare_panel.py` hold the real origins. In the unified codebase, `tools/configure.py` with private arguments replaces them [planned].

## 6. Git and GitHub

- `origin` = `https://github.com/markdinh/paperhome` (fetch). The push URL is `file:///dev/null` locally on purpose.
- Open public items to reconcile in the migration: issue #1 (EM32DX hardware compatibility report) and PR #2 (start the app after every boot, including a power press). The same behavior was built and tested independently in the private tree. Reconcile it and credit the contributor.

## 7. MCP

**No MCP server is required.** Neither repo has a project MCP config [verified]. Codex uses the ChatGPT app's built-in `node_repl` server and Claude Code uses its built-in tools. See the server repo's `docs/DEVELOPMENT.md` §7 for the optional private Design Studio MCP (server-side only) and the rules for adding one: per-user registration, credentials only through env vars, never committed.
