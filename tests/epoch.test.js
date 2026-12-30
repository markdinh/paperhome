// Offline wakes where the firmware starts the JavaScript clock at the
// epoch (1970) while Samsung's clock stays correct. Wake planning must not follow it.
const test=require('node:test');
const assert=require('node:assert/strict');
const {scenario,H}=require('./scenario');
const EPOCH_UPTIME=30000;  // Date.now() a few seconds after the epoch, as logged

function atHome(){const h=scenario();h.power='NO_CHARGER';h.boot();return h;}
function slots(h){return Array.from(h.c.state.pairs,p=>p.at).sort((a,b)=>a-b);}

test('epoch clock for the whole offline wake: plan from Samsung clock, keep real slots',()=>{
 const h=atHome(),before=slots(h);
 h.time+=2*H;h.offset+=60000;h.raw=EPOCH_UPTIME-h.time;
 h.boot({offline:true,manual:true,fallback:true});
 assert.ok(Math.abs(h.c.homeNow()-h.time)<120000,'app clock '+new Date(h.c.homeNow()).toISOString());
 assert.deepEqual(slots(h),before);
 assert.equal(h.c.clockAnchor.source,'samsung');
 assert.ok(!h.logs.some(l=>l.includes('1969')||l.includes('1/1/1970')));
});

test('epoch clock restored seconds after start: re-anchor to the restored clock',()=>{
 const h=atHome(),before=slots(h);
 h.time+=2*H;h.offset+=60000;h.raw=EPOCH_UPTIME-h.time;
 h.boot({offline:true,manual:true,rawAfterBegin:0});
 assert.ok(Math.abs(h.c.homeNow()-h.time)<5000);
 assert.deepEqual(slots(h),before);
});

test('no plausible clock at all: existing wake pairs are left alone',()=>{
 const h=atHome(),before=Array.from(h.c.state.pairs,p=>({at:p.at,alarm:p.alarm,wake:p.wake}));
 h.time+=2*H;h.raw=EPOCH_UPTIME-h.time;h.osdBroken=true;
 h.boot({offline:true,manual:true,incomplete:true});
 assert.deepEqual(Array.from(h.c.state.pairs,p=>({at:p.at,alarm:p.alarm,wake:p.wake})),before);
 assert.ok(h.logs.some(l=>l.includes('CLOCK INVALID')));
});

test('a stored drift poisoned by an epoch session is not used for the fallback',()=>{
 const h=atHome(),before=slots(h);
 h.c.state.lastOSD411={offset:1798570508714,at:43000};h.c.save();
 h.time+=2*H;h.offset+=60000;h.raw=EPOCH_UPTIME-h.time;
 h.boot({offline:true,manual:true,fallback:true});
 assert.ok(Math.abs(h.c.homeNow()-h.time)<300000);
 assert.deepEqual(slots(h),before);
});

test('scheduled wake on the epoch clock replaces the used slot within the drift error',()=>{
 for(const rate of [34.5,48]){  // measured battery and charger gains, s/hour
  const h=atHome(),first=h.c.state.pairs[0];
  h.offset+=rate*(first.at-h.time)/H*1000;h.time=first.at+18000;h.raw=EPOCH_UPTIME-h.time;
  // The fallback assumes ~41 s/hour, so 12 hours leave up to ~80 s of error.
  h.boot({offline:true,fallback:true,tolerance:180000});
  const next=h.c.nextSlots(h.time);
  assert.deepEqual(slots(h),Array.from(next));
  assert.ok(!h.logs.some(l=>/CRITICAL|INVALID/.test(l)));
 }
});

test('a server sync during an epoch session does not poison the next normal wake',()=>{
 const h=atHome();
 h.time+=2*H;h.offset+=60000;h.raw=EPOCH_UPTIME-h.time;
 h.boot({manual:true});            // online: the server reference fixes the session
 assert.ok(Math.abs(h.c.homeNow()-h.time)<5000);
 assert.ok(Math.abs(h.c.state.clock.offset)<86400000,'saved offset '+h.c.state.clock.offset);
 h.raw=0;h.time+=H;h.offset+=41000;
 h.boot({offline:true,manual:true}); // firmware clock restored, still offline
 assert.ok(Math.abs(h.c.homeNow()-h.time)<5000,'app clock '+new Date(h.c.homeNow()).toISOString());
});
