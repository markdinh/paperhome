# Scheduling and power behavior

This document describes the extracted client implementation, not a certification of device behavior.

## Wake pairs

Each intended refresh has two independently registered elements: a Samsung e-paper hardware scheduled wake and a Tizen relative application alarm. PaperHome aims to preserve three fully verified future pairs. It retains an imminent application alarm when the corresponding hardware wake may already have fired. On migration, it creates/verifies replacements before retiring obsolete complete pairs. Incomplete pairs are cleaned up. The schedule is replenished on a refresh and retried up to four times (15 seconds apart) if incomplete.

Fallback slots are 06:10, 12:10 and 18:10 in the display's local timezone. Server-defined plans can override them. Configure the display timezone correctly.

## Clock reference and drift

JavaScript time is anchored to the monotonic performance clock during a cycle. The server Date sample is accepted only if response and latency checks pass. Large disagreements are corroborated via HEAD requests (or matching samples across cycles). The OSD clock may be corrected at commissioning, once per scheduled day, or for an emergency disagreement greater than 30 minutes, subject to an accepted reference and readback.

The drift model separates battery and external-power samples. Learning is restricted to matched consecutive scheduled intervals of roughly 5.8–13.1 hours, ignoring reverse/implausible clock changes and changes in power source. It retains up to eight rates for each source and blends measured medians into a bounded effective rate of 40–42 seconds per hour. The original empirical rates and limits are deployment-specific; different firmware may need tuning. Wake targets compensate for observed offset, forecast gain, and a time-dependent pre-wake lead.

## Battery and sleep

Battery-stage messages report startup, post-render and pre-sleep capacity and power source when the Samsung device API exposes them. All three are measured every cycle for the drift model. Since 0.4.19 the post-render message is only sent when the level or power source changed (or verbose logging is on). Drain statistics reject charging intervals, unreadable measurements and time discontinuities. No specific battery-life improvement is promised.

Explicit sleep is attempted only once a good image has been decoded and browser paint has been observed, the image has settled for 30 seconds, all future wake pairs remain valid, the clock has been verified, and outstanding logs have been acknowledged. Browser paint is a proxy, not a hardware panel-refresh completion event. Otherwise the app relies on the five-minute native auto-sleep configuration.

**Cached wakes (0.4.19):** If every download attempt fails but the cached image (restored from IndexedDB at startup) is the one on screen, the cycle is recorded as `cached` and still goes through the same 30-second settle and checks before explicit sleep. On a cached wake, a diagnostics flush that times out doesn't block sleep as long as the queue was saved to local storage, so entries are sent at the next wake. If nothing valid is on screen, the app falls back to native auto-sleep as before. Network standby is turned off by the application.

Do not assume wake behavior fits every display/firmware combination. Test on external power first with physical access and a way to restore your prior content source. The portable build has not yet been verified on hardware, and a failure can leave an old image on the display or consume more battery.
