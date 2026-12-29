# Handoff — PaperHome (Tizen client)

Last updated: 2026-12-29 by Claude Code (client 0.4.19 port). It picks up from an OpenAI Codex session that hit its usage limit on 2026-12-28. Device-specific details (display names, battery levels, addresses) are in the private `HANDOFF-private.md`.

Legend: **[verified]** checked in this repo · **[reported]** from the Codex session or maintainer notes.

## Current state

| Item | State |
|---|---|
| This checkout | Local branch `migration/unified-codebase`, 3 commits ahead of `origin/main` (`8eed179`): handoff docs, the 0.4.19 port, and 0.4.19 docs. Not pushed. [verified] |
| App version in this branch | **0.4.19** (`config.xml` and `index.html`). `battery.js`, `cache.js`, `clock.js`, `prediction.js` and `sleep.js` match the private 0.4.19 build byte for byte. `index.html` differs only in reading its origins from `settings.js`, and `config.xml` only in using documentation access origins, as in the public 0.4.15. [verified] |
| Deployed | 0.4.19 trial on one display, 0.4.18 stable on the other [reported] |
| Push | Disabled locally [verified] |

## Done (Dec 2026) [reported]

- **0.4.18:** offline image cache with corrupt-slot recovery.
- **0.4.19:** batched diagnostic transmissions, less repetitive logging, structured refresh timing (init about 7 s, prep/wait about 22 s, download about 0.8 s, decode about 1.1 s, settle 30 s), image IDs matched against the server render, and explicit sleep after a failed download when cached art is verified. The three battery reads are kept for drift, and the middle report is skipped when unchanged.
- First 0.4.19 install: installed, refreshed with a matching image, 3/3 wake pairs, sleep requested, no errors. 34% fewer diagnostic entries than 0.4.18.
- Migration prep: originals backed up and verified, this clone made, plan written.
- **Client migration (2026-12-29) [verified]:** 0.4.19 ported (`cache.js` added to configured builds). PR #2 reconciled: 0.4.19 already has the same six launcher metadata keys, and the contributor is credited in CHANGELOG. The private 0.4.19 tests are ported as time-zone-independent `node:test` files (30/30 in 5 time zones), plus an opt-in Playwright cache test (not run here). The demo server speaks the batched protocol. README, CHANGELOG, `backend-protocol.md` and `scheduling.md` are updated.

## Pending verification [reported]

- [ ] Physical sleep and the first scheduled **sunrise** refresh on the 0.4.19 display, with the 0.4.18 display as control.
- [ ] Upgrade the second display to 0.4.19 if that succeeds. Only the maintainer does this.
- [ ] Repeat offline-recovery testing now that 0.4.19 has explicit sleep.
- [ ] Below-20% battery Home Assistant notification (likely to trigger naturally soon).

## Next steps

1. **Finish the client migration:** run `tests/test_cache_browser.py` where Playwright and Chrome are available. Have the maintainer build a package from this branch with `tools/configure.py` and private origins, then compare it file by file with the deployed 0.4.19 WGT. Only `settings.js` and the `index.html` origin lines should differ. Don't install on any device as part of the migration.
2. **Legacy-ack compatibility:** 0.4.19 accepts only 200 or 404 for legacy `GET /diagnostic`, while 0.4.15 accepted any 2xx. **Server side resolved 2026-12-29 [verified]:** PaperHome Server 2.5.0 on `migration/unified-codebase` answers 200 and also accepts `POST /diagnostic-batch` (with tests), and the demo server does the same. Still optional: restore "any 2xx" in a future client release for third-party backends. That's a device-code change, so it needs testing on a real display.
3. When ready, publish (push, release notes, PR #2 reply and close). Maintainer approval only.
4. Battery consumption and clock drift evaluation, done separately from other changes.
5. Deferred: hide the four-dot startup screen if Samsung offers a supported option.

## Known issues [reported]

- The Samsung midday maintenance wake is classified as a manual wake, which triggers a manual render request. Planned fix on the server side.
- The drift coefficients are tuned to the original devices. Other units are unverified (see issue #1).
- Physical sleep can't be confirmed from logs, only the sleep request.

## Rollback [reported]

A signed recovery package equivalent to 0.4.18 (new revision number) is on the server's package host. The production server can route either display back to stable. Original repos and verified snapshots are in the private workspace.
