# Handoff — PaperHome (Tizen client)

Last updated: 2026-12-28 by Claude Code, taking over from an OpenAI Codex session that hit its usage limit. Device-specific details (display names, battery levels, addresses) are in the private `HANDOFF-private.md`.

Legend: **[verified]** checked in this repo · **[reported]** from the Codex session or maintainer notes.

## Current state

| Item | State |
|---|---|
| This checkout | `main` at `8eed179` "Initial source preview v0.1.0" (= `origin/main`). Docs were added untracked. No code changes. [verified] |
| Public app version | 0.4.15 [verified `config.xml`] |
| Deployed | 0.4.19 trial on one display, 0.4.18 stable on the other [reported] |
| Push | Disabled locally [verified] |

## Done (Dec 2026) [reported]

- **0.4.18:** offline image cache with corrupt-slot recovery.
- **0.4.19:** batched diagnostic transmissions, less repetitive logging, structured refresh timing (init about 7 s, prep/wait about 22 s, download about 0.8 s, decode about 1.1 s, settle 30 s), image IDs matched against the server render, and explicit sleep after a failed download when cached art is verified. The three battery reads are kept for drift, and the middle report is skipped when unchanged.
- First 0.4.19 install: installed, refreshed with a matching image, 3/3 wake pairs, sleep requested, no errors. 34% fewer diagnostic entries than 0.4.18.
- Migration prep: originals backed up and verified, this clone made, plan written. No code changes yet.

## Pending verification [reported]

- [ ] Physical sleep and the first scheduled **sunrise** refresh on the 0.4.19 display, with the 0.4.18 display as control.
- [ ] Upgrade the second display to 0.4.19 if that succeeds. Only the maintainer does this.
- [ ] Repeat offline-recovery testing now that 0.4.19 has explicit sleep.
- [ ] Below-20% battery Home Assistant notification (likely to trigger naturally soon).

## Next steps

1. **Unified codebase migration** (when the maintainer asks to resume): branch from `origin/main`, port the 0.4.19 modules (`index.html`, `battery.js`, `clock.js`, `prediction.js`, `sleep.js`, new `cache.js`, `config.xml`), reconcile PR #2, port the tests with synthetic data, update README, CHANGELOG and `backend-protocol.md` (batched diagnostics, image IDs), and check that `tools/configure.py` builds 0.4.19. Don't install on any device as part of the migration.
2. Battery consumption and clock drift evaluation, done separately from other changes.
3. Deferred: hide the four-dot startup screen if Samsung offers a supported option.

## Known issues [reported]

- The Samsung midday maintenance wake is classified as a manual wake, which triggers a manual render request. Planned fix on the server side.
- The drift coefficients are tuned to the original devices. Other units are unverified (see issue #1).
- Physical sleep can't be confirmed from logs, only the sleep request.

## Rollback [reported]

A signed recovery package equivalent to 0.4.18 (new revision number) is on the server's package host. The production server can route either display back to stable. Original repos and verified snapshots are in the private workspace.
