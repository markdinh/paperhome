# Architecture — PaperHome (Tizen client)

Status legend: **[verified]** means checked against this repository's source on 2026-12-28. **[reported]** comes from maintainer notes or earlier agent sessions. **[planned]** is decided but not implemented.

Detailed behavior is documented in [`backend-protocol.md`](backend-protocol.md) and [`scheduling.md`](scheduling.md). This file covers structure and decisions.

## 1. One refresh cycle

```text
 wake (hardware e-paper wake | Tizen alarm | manual | Samsung maintenance)
   │
   ├─ battery sample (startup)
   ├─ classify wake: scheduled / recovery / manual
   ├─ manual only: GET/POST /display/manual → poll while rendering (15–90 s budget)
   ├─ GET /display/selected.png?schedule=1  → decode, check 1440×2560 or 2560×1440
   │     ├─ HTTP Date → reference clock (HEAD corroboration if large disagreement)
   │     └─ X-PaperHome-Wakes → server wake plan (else 06:10/12:10/18:10 local)
   ├─ show image, cache it (offline fallback: last good image)
   ├─ battery sample (post-render), update drift model
   ├─ keep 3 verified future wake pairs (hardware wake + app alarm), replace before retire
   ├─ 30 s settling, clock check, flush diagnostic queue
   └─ battery sample (pre-sleep) → explicit sleep   (fallback: 5-min native auto-sleep)
```

**[verified]** for the 0.4.19 code in this tree (see `scheduling.md` and `backend-protocol.md`). Since 0.4.15 it adds the IndexedDB image cache (`cache.js`), batched diagnostics with legacy fallback, the structured `CYCLE OUTCOME` record with the `X-PaperHome-Image` identifier, and explicit sleep on a cached wake.

## 2. Modules [verified, 0.4.19]

| File | Responsibility |
|---|---|
| `index.html` | Orchestrates the cycle, network calls, display and diagnostics queue (batched POST with legacy GET fallback) |
| `cache.js` | IndexedDB last-good-image cache: two slots, atomic commit, layout-isolated backup, corrupt-slot recovery |
| `battery.js` | Samples battery and power source, computes drain statistics, rejects charging and discontinuities |
| `clock.js` | Accepts the server reference clock (latency, Age, URL and range checks), OSD correction policy |
| `prediction.js` | Drift model split by power source, bounded effective rate, wake-target lead |
| `sleep.js` | Registers and verifies wake pairs, gates explicit sleep |
| `settings.js` | Two allowed origins (diagnostics, dashboard), written by `tools/configure.py` |

## 3. Key decisions

| # | Decision | Why | Status |
|---|---|---|---|
| C1 | **Thin client.** The server renders and the display only fetches a PNG. | Battery life and firmware constraints | [verified] |
| C2 | **Wake pairs: hardware e-paper wake plus a Tizen relative alarm, three kept ahead.** Replace before retiring. | Either mechanism alone missed wakes in testing | [verified] (`scheduling.md`) |
| C3 | **Server HTTP Date is the clock reference, with drift learned per power source.** | The firmware clock drifts by tens of seconds per hour | [verified]. Coefficients are tuned to the original devices [reported] |
| C4 | **Explicit sleep only after decode, paint proxy, 30 s settle, verified wakes, clock check and log flush.** Otherwise native auto-sleep after 5 minutes. | Avoids sleeping on a blank or partly drawn panel, and caps battery loss | [verified] |
| C5 | **Plain HTTP on a trusted LAN. No secrets on the device.** | Tizen/SSSP constraints | [verified] (README) |
| C6 | **Certificates and signed packages stay out of the repo.** `tools/configure.py` produces an unsigned configured build; `tools/wgt_sign.py` signs it with the maintainer's own certificates, outside the repo. | Certificates are personal, and signed WGTs embed addresses | [verified] |
| C7 | **Staged rollouts per display.** The server's package host can serve stable, trial or recovery packages to each display, and a signed recovery package equivalent to the previous release is kept ready. | Safe real-device trials with fast rollback | [reported] (server 2.5.0) |
| C8 | **Keep the Samsung maintenance wake separate.** The client doesn't schedule it. | It's firmware-driven | [reported]. Planned: the server reuses the noon render for it (server Phase 4) |
| C9 | **Diagnostics are batched (0.4.19) with legacy per-message GET kept on the server.** | Fewer requests and less radio time per wake (44 → 29 entries in the first trial) | [verified] in code. Reduction figures [reported] |
| C10 | **Image bytes live in IndexedDB. Timers, clock and pending diagnostics stay in localStorage.** | Large PNGs exceed localStorage limits, and a failed image write must never touch scheduling state | [verified] (`cache.js`) |
| C11 | **Start after every boot through launcher metadata** (`prelaunch.support` and related keys). | Power-button cold boots left the app stopped. Same change as public PR #2. | [verified] (`config.xml`) |

## 4. Version lineage [reported]

| Line | Version | Where |
|---|---|---|
| Public `origin/main` | App 0.4.15, tag target `v0.1.0-preview` | GitHub, 1 commit |
| This branch (`migration/unified-codebase`) | **0.4.19**, ported 2026-12-29 [verified] | Local, not pushed |
| Deployed stable | 0.4.18 (offline image cache) | One display [reported] |
| Deployed trial | 0.4.19 | One display since 2026-12-28 [reported] |

The private repo keeps a source snapshot per version (`builds/v04xx/`) plus signed packages. Only the newest module set was ported. Snapshots and packages stay private.
