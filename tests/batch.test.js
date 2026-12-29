// Ported from the 0.4.19 batch diagnostics check.
const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const {inlineApp} = require('./helpers');

test('diagnostic queue persists, batches 24 entries and falls back to legacy GET', () => {
    const sent = [];
    let saved;
    const env = vm.createContext({
        console: {log() {}},
        localStorage: {getItem() {}, setItem(k, v) { saved = JSON.parse(v); }},
        XMLHttpRequest: class { open(method) { this.method = method; } send(v) { sent.push(this); this.body = v; } },
        setTimeout() { return 1; }, clearTimeout() {}, homeNow: Date.now
    });
    vm.runInContext(inlineApp(), env);
    for (let i = 0; i < 25; i++) env.log('test ' + i);
    env.flush();
    assert.equal(JSON.parse(sent[0].body).length, 24);
    sent[0].onerror();
    assert.equal(saved.pending.length, 25);
    env.flush(); sent[1].status = 204; sent[1].onload();
    assert.equal(saved.pending.length, 1);
    env.flush(); sent[2].status = 501; sent[2].onload();
    assert.equal(sent[3].method, 'GET');
    sent[3].status = 404; sent[3].onload();
    assert.equal(saved.pending.length, 0);
});
