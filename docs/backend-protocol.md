# Backend protocol (client v0.4.19)

The app is a Tizen web application using XMLHttpRequest. Configure the network origins with the build helper. Defaults: dashboard HTTP port 8080 and diagnostic HTTP port 8088 on the same host. A backend can use one port by overriding both ports.

| Method | Path | Behavior |
| --- | --- | --- |
| GET | `/display/selected.png?schedule=1&t=<milliseconds>` | HTTP 200 with a PNG, at least 1,000 bytes; decoded dimensions must be 1440×2560 or 2560×1440. |
| HEAD | `/display/selected.png?clock=<cycle>-<milliseconds>` | HTTP 200 with a fresh HTTP Date for corroborating the reference clock. |
| POST | `/diagnostic-batch` | Body: a JSON array of 1–24 log-line strings. HTTP 204 acknowledges the whole batch. 404 or 501 switches the client to legacy GET for the rest of the session. Any other status is a failure and is retried later. Timeout 4 seconds. Added in 0.4.19. |
| GET | `/diagnostic?event=<URL-encoded log>&t=<milliseconds>` | Legacy, one entry per request. 0.4.19 accepts only **200 or 404** as an acknowledgement (0.4.15 accepted any 2xx). Servers should answer 200, not 204. Timeout 4 seconds. |
| GET | `/display/manual?t=<milliseconds>` | JSON manual-refresh policy/status; may report `{"enabled":false}`. |
| POST | `/display/manual?t=<milliseconds>` | Start a manual render with the issued token as the raw string body. Return current policy/status JSON. |

## Image response

For clock correction, provide a valid RFC-compatible HTTP Date header generated at response time. The client rejects a stale response (positive Age), mismatched final response URL, request round-trip over 3 seconds, discrepant wall/monotonic timing, invalid dates and dates outside 2026–2099. Do not cache or redirect the response. The client can still display a valid image even if clock sampling fails. Use `Cache-Control: no-store`.

Optional headers:
- `X-PaperHome-Layout`: layout identifier for diagnostics. The image cache also uses it to keep backup frames from different layouts apart.
- `X-PaperHome-Image` (0.4.19): an opaque identifier for the rendered image (for example a short hash). It's echoed in the cycle's `CYCLE OUTCOME` record, so the server can confirm which render a display showed. Optional, at most a short string.
- `X-PaperHome-Wakes`: compact JSON array of epoch milliseconds. Each timestamp must align to a minute, and values must be strictly ordered with gaps between 30 minutes and 26 hours; length 3–80, serialized value at most 1,800 characters. Slots must be within 50 hours in the past and 12 days in the future. At least three must be more than two minutes ahead, the first within 26 hours, and the third within 80 hours. A new plan is accepted only after a successful image fetch and server clock sample. The last accepted plan is retained offline until insufficient future slots remain; the fixed local fallback is then used.

If your deployment enforces cross-origin rules, ensure requests from the app can read Date, Age, X-PaperHome-Layout, X-PaperHome-Wakes and X-PaperHome-Image, using suitable response headers for that origin. Don't enable unrestricted CORS for private content.

## Manual refresh

When a wake is classified as manual rather than scheduled/recovery, the app queries the manual endpoint. An HTTP 200 response of `{"enabled":false}` disables this feature and immediately falls back to the existing image download flow.

To enable manual refresh, the initial GET must return:
- `enabled`: boolean true
- `wait`: integer from 15 to 90 (seconds)
- `token`: string of exactly 32 characters
- `state`: status string; `"running"` means rendering is underway

If not already running, the app sends the token as the raw POST body. It polls the GET endpoint about every 3 seconds while state is running within the time budget. Non-running state, timeout, error or disabled response resumes the normal download. The app treats a valid existing image as independent of whether manual rendering succeeded.

A conforming backend must enforce its own authorization, token lifetime and request limits; the client cannot establish the safety of the token implementation. Expose only on a trusted LAN.

## Diagnostics

Diagnostic entries contain timestamps, firmware API observations, alarm registrations, battery and clock measurements. Each entry is one line, `<ISO-8601 time> v<version> <message>`, truncated to 3,500 characters. The client queues up to 200 entries in local storage (oldest dropped first) and drains them in batches of 24, or one at a time in legacy mode. An entry is removed only after its batch is acknowledged, so a reboot or outage doesn't lose queued diagnostics.

Each refresh ends with one structured entry, `CYCLE OUTCOME {json}`, with these fields: `result` (`fresh`, `cached` or `failed`), `attempts`, and where measured `initMs`, `prepareMs`, `downloadMs`, `decodeMs`, `settleMs`, `awakeMs`, `initial` (startup battery percent) and `image` (the `X-PaperHome-Image` value).

**Server compatibility:** A server must keep accepting the legacy per-message `GET /diagnostic`. Displays update on their own schedule and may run older versions, and a 0.4.19 client falls back to it whenever `/diagnostic-batch` returns 404 or 501. A successful drain is part of explicit sleep; missing or slow telemetry may lead to native auto-sleep rather than explicit sleep. A minimal backend can return HTTP 204 without logging. Avoid retaining private NTP settings, device data, URL query strings or access logs if not needed.
