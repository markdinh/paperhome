# Changelog

## Unreleased

- `tools/wgt_sign.py`: sign a configured build with your own author and distributor certificates (Tizen Studio format, RSA-SHA512) and verify any WGT, without Tizen Studio. Tests use throwaway self-signed certificates.

## v0.4.19 (2026-12-29)

Brings the public source up to the release the maintainer runs on real displays (0.4.19 as a trial, 0.4.18 as stable). The private history has no separate source snapshots for 0.4.16 and 0.4.17. Their changes are included in the entries below.

### 0.4.19
- Batched diagnostics: up to 24 queued entries per `POST /diagnostic-batch`, acknowledged as a whole by HTTP 204. On 404 or 501 the client switches to per-message `GET /diagnostic` for the rest of the session.
- Less repetitive logging. Verbose time and schedule lines are only sent when `localStorage["paperhome.verbose"] = "1"` or when they report a failure. The post-render battery report is skipped when the level and power source haven't changed.
- Structured `CYCLE OUTCOME` record: result (fresh, cached or failed), attempts, init, prepare, download, decode, settle and awake durations, and the image identifier from the new optional `X-PaperHome-Image` response header.
- Explicit sleep after a failed download when the cached image is on screen, so a server outage no longer costs five minutes awake. It doesn't wait for an unreachable diagnostics server once the queue is safely stored.
- Launcher metadata (`prelaunch.support` and related keys) so the app starts after every boot, including a Power-button press. This is the same change proposed in [PR #2](https://github.com/markdinh/paperhome/pull/2) by @jpaulgale, developed and hardware-tested independently in the private tree. Thanks to @jpaulgale for the report and patch. The launcher metadata approach was informed by [Tesserae for the EM32DX](https://github.com/partridgeworks/tesserae.em32dx) (Carl Partridge), which builds on [artRybka/Frame](https://github.com/artRybka/Frame); see `notices/`.

### 0.4.18
- Offline image cache (`cache.js`): the last good PNG is stored in IndexedDB in two slots and restored immediately at startup. An interrupted write keeps the previous frame, a corrupt current slot falls back to the other, and backup frames never mix home and guest layouts.

### Tooling
- `cache.js` is included in configured builds.
- The demo server accepts `POST /diagnostic-batch` and acknowledges legacy `GET /diagnostic` with 200.
- Host-side tests for batching, manual refresh, the sleep gate and a week of drift-corrected schedules (`node --test 'tests/*.test.js'`), plus an opt-in Playwright cache test.

## v0.1.0-preview (application 0.4.15)

- First public source preview derived from the deployed 0.4.15 WGT.
- Preserves battery, clock, drift prediction, scheduling and sleep algorithms.
- Replaces production network addresses with documentation placeholders.
- Adds isolated configuration and deployment helpers, a static demo backend, protocol documentation and host-side validation.
- Excludes original package signatures, private certificates, runtime data and deployment history.
- Requires new signing and on-device validation before being considered a tested installation.
