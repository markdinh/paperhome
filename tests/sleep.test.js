// Ported from the 0.4.19 sleep, battery-stage and failure-path check.
const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const {read, appSource} = require('./helpers');

test('manifest and app report the same version', () => {
    const manifest = read('config.xml').match(/<widget[^>]*\sversion="([^"]+)"/)[1];
    const app = read('index.html').match(/var VERSION = "([^"]+)"/)[1];
    assert.equal(app, manifest);
});

async function scenario(mode) {
    let now = 0, id = 0, sleeps = 0, valid = true;
    // A simulated 70-second cycle can cross the two-minute slot cutoff.
    // Exercise that safety veto explicitly, independent of the host wall clock.
    const epoch = new Date(2026, 11, 16, mode === 'cutoff' ? 18 : 14, 7, 20).getTime();
    class WallClock extends Date {
        constructor(...args) { super(...(args.length ? args : [epoch])); }
        static now() { return epoch; }
    }
    const queue = new Map(), events = {}, logs = [];
    const img = {src: 'data', complete: true, naturalWidth: 1440, naturalHeight: 2560,
        decode: () => mode === 'decode' ? Promise.reject(Error()) : Promise.resolve()};
    const target = {addEventListener(k, f) { events[k] = f; }, removeEventListener(k) { delete events[k]; }};
    function timeout(f, d) { queue.set(++id, {f, t: now + d}); return id; }
    function tick(ms) {
        const end = now + ms;
        while (queue.size) {
            const [i, {t, f}] = [...queue].sort((a, b) => a[1].t - b[1].t)[0];
            if (t > end) break;
            now = t; queue.delete(i); f();
        }
        now = end;
    }
    const ctx = vm.createContext({Date: WallClock, localStorage: {getItem() {}, setItem() {}},
        document: {...target, getElementById: () => img}, window: {...target}, console: {log() {}, warn() {}, error() {}},
        setTimeout: timeout, clearTimeout: i => queue.delete(i), performance: {now: () => now},
        requestAnimationFrame: f => timeout(f, 16),
        webapis: {deviced: {getBatteryCapacity: () => 44, getBatteryPowerSource: () => 'NO_CHARGER'},
            timer: {getCurrentTime() { const d = new Date(epoch + now + 38000); return ctx.wakeTime(d); }}}});
    vm.runInContext(appSource(['prediction.js', 'clock.js', 'battery.js', 'sleep.js']), ctx);
    Object.assign(ctx, {log: s => logs.push(s), ready: true, capabilityInventory() {},
        replenish: () => ({total: 3, production: 3}), validPair: () => valid,
        download: (n, done) => timeout(() => done(mode !== 'download' && !mode.startsWith('cached')), 40000),
        ep: {goToSleep() { sleeps++; if (mode === 'throw') throw Error('denied'); }}});
    ctx.state.pairs = ctx.nextSlots(ctx.homeNow()).map(at => ({at, mode: 'relative'}));
    if (mode.startsWith('cached')) ctx.cachedSource = img.src;
    ctx.batteryStage('startup');
    ctx.cycle();
    tick(40000);
    await new Promise(resolve => setImmediate(resolve));
    tick(32);
    assert.equal(sleeps, 0);
    assert.ok(ctx.timerOffset > 36 && ctx.timerOffset <= 39);
    ctx.clockCheck({status: 200, getResponseHeader: k => k === 'Date' ? new Date(epoch).toUTCString() : null}, epoch, now);
    assert.ok(logs.some(l => l.includes('estimated-samsung-minus-server')));
    if (mode === 'alarm') valid = false;
    if (mode === 'hide') events.pagehide();
    if (mode === 'cachedLost') ctx.persisted = false;
    if (mode === 'flush' || mode === 'cachedLost' || mode === 'cachedQueued') ctx.sending = true;
    tick(29999);
    assert.equal(sleeps, 0);
    tick(1);
    assert.equal(sleeps, ['ok', 'throw', 'cached'].includes(mode) ? 1 : 0);
    tick(10000);
    if (mode === 'cachedQueued') assert.equal(sleeps, 1);
    if (mode === 'cachedLost') assert.equal(sleeps, 0);
    assert.equal(queue.size, 0);
    if (mode === 'ok') {
        assert.deepEqual(logs.filter(x => x.startsWith('BATTERY CHECK')).map(x => JSON.parse(x.slice(14)).stage),
            ['startup', 'pre-sleep']);
    }
    if (mode === 'throw') assert.ok(logs.some(x => x.includes('SLEEP ERROR')));
}

for (const mode of ['ok', 'cached', 'cachedQueued', 'cachedLost', 'download', 'decode', 'hide', 'alarm', 'cutoff', 'flush', 'throw']) {
    test('sleep gate: ' + mode, () => scenario(mode));
}
