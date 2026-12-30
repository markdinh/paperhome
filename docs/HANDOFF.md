# Handoff — PaperHome (Tizen client)

Last updated: 2026-12-29 by Claude Code (client 0.4.20 release). It picks up from an OpenAI Codex session that hit its usage limit on 2026-12-28. Device-specific details (display names, battery levels, addresses) are in the private `HANDOFF-private.md`.

Legend: **[verified]** checked in this repo · **[reported]** from the Codex session or maintainer notes.

## Current state

| Item | State |
|---|---|
| This checkout | Branch `migration/unified-codebase`; GitHub `main` matches it. Pushes use the explicit GitHub URL with maintainer approval; the default push URL stays disabled. [verified] |
| App version | **0.4.20** (`config.xml` and `index.html`) [verified] |
| Deployed | 0.4.20 on both displays since 2026-12-29 19:36 (built from this repo with `tools/configure.py`, signed with `tools/wgt_sign.py`). First cycle: fresh image, 3 verified wake pairs, explicit sleep. [verified] |

## Done (Dec 2026) [reported]

- **0.4.18:** offline image cache with corrupt-slot recovery.
- **0.4.19:** batched diagnostic transmissions, less repetitive logging, structured refresh timing (init about 7 s, prep/wait about 22 s, download about 0.8 s, decode about 1.1 s, settle 30 s), image IDs matched against the server render, and explicit sleep after a failed download when cached art is verified. The three battery reads are kept for drift, and the middle report is skipped when unchanged.
- First 0.4.19 install: installed, refreshed with a matching image, 3/3 wake pairs, sleep requested, no errors. 34% fewer diagnostic entries than 0.4.18.
- Migration prep: originals backed up and verified, this clone made, plan written.
- **Client migration (2026-12-29) [verified]:** 0.4.19 ported (`cache.js` added to configured builds). PR #2 reconciled: 0.4.19 already has the same six launcher metadata keys, and the contributor is credited in CHANGELOG. The private 0.4.19 tests are ported as time-zone-independent `node:test` files (30/30 in 5 time zones), plus an opt-in Playwright cache test (not run here). The demo server speaks the batched protocol. README, CHANGELOG, `backend-protocol.md` and `scheduling.md` are updated.
- **0.4.20 (2026-12-29) [verified]:** offline wakes where the JavaScript clock started at 1970 had planned wakes on 1970 time (seen on one display away from home). The cycle clock now falls back to Samsung's clock with projected drift, keeps a registered schedule on that fallback, and never saves a correction made against an epoch clock. `tests/epoch.test.js` replays the logged sessions (36/36 Node tests).

## Pending verification

- [ ] First scheduled sunrise wake on 0.4.20 (both displays).
- [ ] An offline wake away from home on 0.4.20: look for `CLOCK SOURCE samsung` or `device restored` and an unchanged schedule.
- [ ] Run `tests/test_cache_browser.py` where Playwright and Chrome are available.

## Next steps

1. Legacy-ack compatibility (optional): 0.4.19+ accepts only 200 or 404 for legacy `GET /diagnostic`; PaperHome Server answers 200. Restoring "any 2xx" for third-party backends is a device-code change and needs a real display.
2. Battery consumption and clock drift evaluation, done separately from other changes.
3. Deferred: hide the four-dot startup screen if Samsung offers a supported option.

## Known issues [reported]

- The Samsung midday maintenance wake is classified as a manual wake, which triggers a manual render request. Planned fix on the server side.
- The drift coefficients are tuned to the original devices. Other units are unverified (see issue #1).
- Physical sleep can't be confirmed from logs, only the sleep request.

## Rollback [reported]

A signed recovery package equivalent to 0.4.18 (new revision number) is on the server's package host. The production server can route either display back to stable. Original repos and verified snapshots are in the private workspace.
