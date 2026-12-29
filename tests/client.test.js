const assert = require('node:assert/strict');
const test = require('node:test');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const root = path.resolve(__dirname, '..');
const read = f => fs.readFileSync(path.join(root, f), 'utf8');

function client() {
    const ctx = vm.createContext({
        console: {log() {}, warn() {}},
        localStorage: {getItem: () => null, setItem() {}},
        performance: {now: () => 1000},
        setTimeout() {}
    });
    for (const file of ['settings.js','clock.js','prediction.js','battery.js','sleep.js','cache.js']) {
        vm.runInContext(read(file), ctx, {filename:file});
    }
    const html = read('index.html');
    const inline = [...html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/gi)]
        .map(m => m[1]).find(s => s.includes('var VERSION'));
    assert.ok(inline);
    const cutoff = inline.indexOf('\nstate.starts++;');
    assert.ok(cutoff > 0);
    vm.runInContext(inline.slice(0, cutoff), ctx);
    vm.runInContext('log = function(){};', ctx);
    return code => vm.runInContext(code, ctx);
}

test('fallback schedule has three future slots in local time', () => {
    const evalClient = client();
    const result = JSON.parse(evalClient(`JSON.stringify(fixedSlots(new Date(2026,11,20,7,0).getTime()).map(x=>new Date(x).getHours()+":"+new Date(x).getMinutes()))`));
    assert.deepEqual(result, ['12:10','18:10','6:10']);
});

test('wake plan validation preserves verified plan on bad input', () => {
    const evaluate = client();
    assert.equal(evaluate(`
        var now = new Date(2026,11,20,7,0).getTime();
        var plan = [1,7,13,25].map(h=>now+h*HOUR);
        acceptPlan(JSON.stringify(plan), now)
    `), true);
    assert.equal(evaluate('nextSlots(now)[0] === plan[0]'), true);
    assert.equal(evaluate('acceptPlan("[1,2,3]", now)'), false);
    assert.equal(evaluate('nextSlots(now)[0] === plan[0]'), true);
    assert.equal(evaluate('acceptPlan(JSON.stringify([plan[0],plan[0],plan[2]]), now)'), false);
});

test('image dimensions are limited to expected portrait or landscape', () => {
    const evaluate = client();
    assert.equal(evaluate('validImage({naturalWidth:1440,naturalHeight:2560})'), true);
    assert.equal(evaluate('validImage({naturalWidth:2560,naturalHeight:1440})'), true);
    assert.equal(evaluate('validImage({naturalWidth:1080,naturalHeight:1920})'), false);
});

test('clock drift correction produces an earlier native wake after accounting for offset', () => {
    const evaluate = client();
    assert.equal(evaluate(`
        forecast = {at:Date.UTC(2026,11,20,7,0),offset:10000,estimate:41};
        var at = forecast.at + 6*HOUR;
        var expected = Math.round((at+forecast.offset)/1000 + (6-60/3600)*41 - (75+4*(6-60/3600)))*1000;
        plannedWake(at) === expected
    `), true);
});
