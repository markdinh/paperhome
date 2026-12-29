// Ported from the 0.4.19 manual refresh check.
const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const {inlineApp} = require('./helpers');

function run(mode) {
    let tick = 0, posts = 0, downloads = 0, calls = 0;
    class X {
        open(method, url) { this.method = method; assert.ok(url.includes('/display/manual?')); }
        send(body) {
            calls++;
            if (mode === 'offline') return this.onerror();
            if (this.method === 'POST') { assert.equal(body.length, 32); posts++; }
            this.status = mode === 'denied' ? 403 : 200;
            this.responseText = JSON.stringify({enabled: mode !== 'disabled', token: 'a'.repeat(32), wait: 60,
                state: mode === 'slow' ? 'running' : calls === 1 ? 'idle' : calls < 6 ? 'running' : 'ready'});
            this.onload();
        }
    }
    const c = vm.createContext({localStorage: {getItem() {}}, performance: {now: () => tick}, XMLHttpRequest: X,
        setTimeout(f, n) { tick += n; f(); }, webapis: {deviced: {getBatteryPowerSource: () => 'NO_CHARGER'}}});
    vm.runInContext(inlineApp(), c);
    Object.assign(c, {ready: true, log() {}, cancelSleep() {}, timeDiagnostics() {}, capabilityInventory() {},
        homeNow: () => 1000000 + tick,
        cyclePower: mode === 'charging' ? 'USB_CHARGER' : 'NO_CHARGER', incomingId: mode === 'alarm' ? '12' : null,
        fetchDashboard() { downloads++; }});
    if (mode === 'near') c.state.pairs = [{at: 1005000}];
    c.cycle(mode !== 'scheduled');
    assert.equal(downloads, 1);
    assert.equal(posts, mode === 'ready' ? 1 : 0);
    assert.equal(tick, mode === 'ready' ? 12000 : mode === 'slow' ? 60000 : 0);
    if (['near', 'scheduled', 'charging', 'alarm'].includes(mode)) assert.equal(calls, 0);
}

for (const mode of ['ready', 'slow', 'scheduled', 'near', 'offline', 'charging', 'alarm', 'disabled', 'denied']) {
    test('manual refresh: ' + mode, () => run(mode));
}
