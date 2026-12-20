# PaperHome

An experimental Tizen application for Samsung E-Paper displays (EM32DX / 32-inch EMDX). It downloads a rendered dashboard, preserves the last good image, schedules future updates, compensates for clock drift, monitors battery state and requests sleep once the next wake targets and displayed image have been checked.

**Source preview:** application version **0.4.15**; first public release tag intended as **v0.1.0-preview**. This is a source release derived from a working personal deployment, not a pre-signed Samsung application. The portable configuration and host-side tools have automated checks; the modified package has not yet been signed or tested on a physical display. Other firmware and display models are unverified. This project is independent of Samsung.

## What it does

- Fetches a PNG in portrait (1440 × 2560) or landscape (2560 × 1440) orientation.
- Stores the last decoded image and a small scheduling state in local storage; retains the cached dashboard when the network is unavailable.
- Registers three future wake pairs: a native e-paper hardware wake and a relative Tizen application alarm. Replacements are verified before obsolete wake registrations are retired.
- Uses the server HTTP Date header, with timing and consistency checks, to estimate the reference clock. A device OSD clock correction is attempted only under the existing commissioning, daily or emergency correction policy and after accepting an online reference.
- Estimates firmware clock drift and adjusts wake targets. The initial coefficients were tuned against observed behavior on the original deployment; they are not guarantees for other units.
- Accepts an optional server-supplied schedule. Otherwise uses 06:10, 12:10 and 18:10 in the display's local time.
- Samples battery level and power source at startup, after rendering and before explicit sleep.
- Sets a five-minute native auto-sleep fallback and turns off network standby. Explicit sleep waits for a successfully decoded image, paint proxy, 30-second settling period, verified wake schedule, clock check and diagnostic queue flush.

## Requirements

- A supported Samsung E-Paper display, tested lineage EM32DX. Device firmware, signing privileges and deployment support vary.
- Samsung Tizen development/signing tools supporting the `tv-samsung` profile and required Tizen version 8.0. The manifest requests Samsung device-control privileges; a compatible certificate profile is necessary.
- Python 3.9+ for the packaging helpers; Node.js for optional host-side validation.
- A trusted LAN dashboard server. PaperHome Server is intended as a separate repository. A minimal static demo backend is supplied below; it is **not** the full PaperHome rendering engine.

## 1. Configure the client

From the repository root:

```sh
python3 tools/configure.py 192.0.2.10
```

Replace the example address with the hostname or IPv4 address of your own server. The default uses HTTP ports 8088 for diagnostics and 8080 for dashboard images. Override ports if necessary:

```sh
python3 tools/configure.py YOUR_SERVER_HOST --telemetry-port 8080 --dashboard-port 8080 --output build/demo-app
```

Use a real hostname or IPv4 in place of `YOUR_SERVER_HOST`. The output directory must not already exist. The tool copies only application files into an unsigned build directory, synchronizes the two allowed network origins in `config.xml`, and writes `settings.js`. The repository's example configuration remains unchanged. Do not publish the configured directory or your signed WGT without a separate review.

## 2. Build and sign

Install Tizen Studio with the Samsung TV and Certificate extensions, create a compatible certificate profile for your device and import or create a Tizen web application targeting the Samsung TV profile. Use the contents of the configured build directory as the application source (including its supplied `config.xml`). Build and sign a WGT using your own certificate profile. Do not reuse another person's signatures, certificate or private key.

Consult Samsung's official documentation:

- [Creating certificates](https://developer.samsung.com/smarttv/develop/getting-started/setting-up-sdk/creating-certificates.html?device=signage)
- [Command-line build and packaging](https://developer.samsung.com/smarttv/develop/getting-started/using-sdk/command-line-interface.html?device=signage)

The exact e-paper privilege/signing workflow can depend on the model and firmware; the source archive intentionally does not contain a working certificate profile or promise that every device can install the app.

## 3. Prepare custom application deployment

Once you have a signed WGT, generate the SSSP files:

```sh
python3 tools/deployment.py /path/to/your-signed.wgt --revision 1
```

This creates `dist/PaperHomeDiagnostics.wgt` and `dist/sssp_config.xml` with the package byte size and your deployment revision. Use a new revision when deploying an updated package. The tool checks that signature entries exist but does **not** cryptographically verify or sign the package.

Serve **only** the generated deployment directory via HTTP on a trusted network, e.g.:

```sh
python3 -m http.server 8088 --bind YOUR_SERVER_IPV4 --directory dist
```

Use the custom application source/deployment option available on your display to point it to the deployment server. The exact UI and URL format are firmware-dependent; follow the display's installation instructions. Do not serve the entire project, home directory, certificates or private config.

The deployment host/port and diagnostics endpoint may share a service in a full installation. If running both the sample deployment server and the sample demo backend, select distinct ports or configure a service to route both.

## 4. Try with a static dashboard

For a development-only test without the full server, supply a non-private PNG of the required dimensions (at least 1,000 bytes):

```sh
python3 tools/demo_server.py /path/to/demo.png --bind YOUR_SERVER_IPV4 --port 8080
```

Configure the app with both ports set to 8080 as shown above. This simple in-memory server supplies the image and HTTP Date, acknowledges diagnostic messages without recording them, and disables manual rendering. It does not supply a custom wake plan, so the client uses its fixed schedule. It binds to loopback by default; explicitly choose an appropriate LAN interface for an actual display. Use only non-private demo images. Not an authenticated or production-grade server.

For integration with your own renderer see [Backend protocol](docs/backend-protocol.md) and [Scheduling and power behavior](docs/scheduling.md).

## Test locally

```sh
python3 -m unittest discover -s tests -v
node --test tests/client.test.js
```

These run syntax, build configuration, deployment metadata, demo endpoint and selected scheduling tests. They do not emulate Samsung firmware or validate hardware wakeups, certificates or power consumption.

## Privacy and safety

The client uses plain HTTP and has no transport authentication. Restrict it to a trusted, access-controlled LAN; do not expose dashboard, diagnostics or manual-refresh endpoints to the public internet. The HTTP time reference is not authenticated, so a compromised network or server could affect the display clock and schedule. Diagnostic messages can include clock/power information, wake targets, device API capabilities, NTP configuration and application-control data; treat them as private operational data and avoid storing them unnecessarily. The display caches the dashboard in local storage, which can contain household information; clear the app data before transferring ownership. The manual-refresh token is issued by the backend and is not itself proof of authentication or authorization.

## License

MIT — see [LICENSE](LICENSE). Samsung and Tizen runtime APIs, SDKs and signing tools remain subject to their own terms; they are not redistributed here.

## Contributing

Reports from other e-paper owners are especially welcome: model, firmware, whether plugged in, whether scheduled wakeups were missed, and aggregate battery observations. Redact serial numbers, addresses, device identifiers, credentials and diagnostic data before opening a public issue.
