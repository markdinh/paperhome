// Ported from the 0.4.19 drift, wake-pair and schedule check.
const test=require('node:test');
const assert=require('node:assert/strict'),vm=require('node:vm');
const {appSource}=require('./helpers');
const program=new vm.Script(appSource(['clock.js','prediction.js','battery.js','sleep.js']));
const H=3600000, start=new Date(2026,11,13,18,10,18).getTime();
function scenario(){
 const h={time:start,raw:0,offset:32000,writes:[],power:'USB_CHARGER',heads:0,logs:[]};
 const alarms=new Map(),wakes=new Map();let id=0,stored;
 h.wakes=wakes;h.alarms=alarms;
 class D extends Date {static now(){return h.time+h.raw}}
 class X {
  open(method,url){assert.equal(method,'HEAD');this.responseURL=url;}
  send(){h.heads++;if(h.timeout || h.heads<=h.failHeads)return this.ontimeout();
   this.status=200;this.getResponseHeader=k=>k==='Date'?new Date(h.time+(h.error||0)).toUTCString():null;
   this.onload();}
 }
 h.boot=function(opts={}){
  const c=h.c=vm.createContext({Date:D,performance:{now:()=>h.time-start},console:{log(){},warn(){},error(){}},XMLHttpRequest:X,
   setTimeout(f,n){h.time+=n;if(h.delayed)h.offset=0;f();},document:{hidden:false},
   localStorage:{getItem:()=>stored,setItem(k,s){stored=s}},
   webapis:{timer:{getCurrentTime(){return c.wakeTime(new Date(h.time+h.offset))},
    setCurrentTime(v){h.writes.push(h.time);if(h.reject)throw Error('denied');
     if(!h.delayed)h.offset=new Date(v.year,v.month-1,v.day,v.hour,v.minute,v.second).getTime()-h.time;
     if(h.clear)wakes.clear();}},
    deviced:{getBatteryCapacity:()=>45,getBatteryPowerSource:()=>h.power}}});
  program.runInContext(c);c.state.starts++;c.beginClock();c.log=l=>{h.logs.push(l);c.save()};
  c.ep={setScheduleWakeupTime(v){if(h.fail)throw Error('capacity');wakes.set(++id,v);return id;},
   getScheduleWakeupTime:i=>wakes.get(i),cancelScheduleWakeupTime:i=>wakes.delete(i)};
  c.tizen={ApplicationControl:function(){},ApplicationControlData:function(){},
   AlarmRelative:function(delay){const at=h.time+delay*1000;this.getRemainingSeconds=()=>Math.ceil((at-h.time)/1000);},
   alarm:{get:i=>alarms.get(i),add(a){a.id=++id;alarms.set(id,a)},remove:i=>alarms.delete(i)}};
  if(opts.migrate){ c.app={appInfo:{id:'test'}};
   c.forecast={at:h.time,offset:0,estimate:0};
   for(const at of [start+H-618000,start+2*H-618000,start+3*H-618000]){
    const p=c.createPair(at);delete p.hardwareAt;
   }
   c.forecast=null;
  }
  const incoming=c.state.pairs.find(p=>Math.abs(p.at-h.time)<60000);
  c.app={appInfo:{id:'test'},getRequestedAppControl:()=>({appControl:{data:incoming&&!opts.manual?
   [{key:'http://tizen.org/appcontrol/data/alarm_id',value:[String(incoming.alarm)]}]:[]}})};
  c.batteryStage('startup');c.timeDiagnostics();
  let done=0;c.synchronize(opts.offline?null:{time:h.time,tick:h.time-start,rtt:50},()=>done++);
  assert.equal(done,1);
  const result=c.replenish();
  if(opts.imminent){assert.equal(result.imminent,true);return;}
  if(opts.incomplete){assert.ok(result.production<3);return;}
  assert.equal(result.production,3);assert.equal(alarms.size,3);assert.equal(wakes.size,3);
  if(opts.transition)h.power='NO_CHARGER';
  c.batteryStage('post-render');h.time+=30000;
  if(opts.lateReset)h.offset=0;
  assert.ok(c.verifySleepClock());c.batteryStage('pre-sleep');
  for(const p of c.state.pairs){
   assert.ok(c.validPair(p));assert.ok(c.productionSlot(p.at));
   assert.ok(Math.abs(alarms.get(p.alarm).getRemainingSeconds()*1000-(p.at-h.time))<=1500);
   assert.deepEqual({...wakes.get(p.wake)},{...c.wakeTime(new Date(p.hardwareAt))});
  }
  assert.equal(JSON.parse(h.logs.at(-1).slice(14)).drainEligible,h.power==='NO_CHARGER');
  assert.ok(!h.logs.some(x=>x.includes('CLOCK SYNC failed')));
 };
 h.next=function(i,opts={},gain=34000){h.time=start+i*H;h.offset+=gain;h.boot(opts)};
 return h;
}
function advance(h, hours, rate, options={}) {
 const pair=h.c.state.pairs[0];
 assert.ok(Math.abs(pair.at-h.time-hours*H)<120000);
 const gain=rate*(pair.at-h.time)/H;
 const lead=(pair.at+h.offset+gain*1000-pair.hardwareAt)/1000;
 assert.ok(lead>25 && lead<235, 'wake lead '+lead);
 h.time=pair.at+18000;
 h.offset+=gain*1000;
 h.boot(options);
}
test('weekly schedules, 6/12h, transition, outage 12/24/48, retries, missed correction, migration, early wake, duplicates, manual, reset, capacity',()=>{
for(const rate of [34.5,48,'transition']){
 const h=scenario();
 h.boot({migrate:true});
 for(let day=0;day<7;day++){
  for(const hours of [12,6,6]){
   const actual=rate==='transition'?(hours===12?34.5:48):rate;
   h.power=actual===48?'USB_CHARGER':'NO_CHARGER';
   advance(h,hours,actual);
  }
 }
 assert.equal(h.writes.length,8);
}
for(const outage of [12,24,48]){
 const h=scenario();h.boot();
 let elapsed=0;
 for(const hours of [12,6,6,12,6,6,12]){
  elapsed+=hours;
  advance(h,hours,47,{offline:elapsed<=outage});
  if(elapsed>outage)break;
  assert.equal(h.writes.length,1);
 }
 assert.equal(h.writes.length,2);
}
const retry=scenario();retry.boot();retry.failHeads=2;
advance(retry,12,48);assert.equal(retry.heads,3);assert.equal(retry.writes.length,2);
const fail=scenario();fail.boot();fail.error=30000;
advance(fail,12,46);assert.equal(fail.writes.length,1);
fail.error=0;advance(fail,6,46);assert.equal(fail.writes.length,2);
const missed=scenario();missed.boot();
missed.time=missed.c.state.pairs[1].at+18000;missed.offset+=18*46000;
missed.boot();assert.equal(missed.writes.length,2);
const early=scenario();early.boot();
const pair=early.c.state.pairs[0];
early.time=pair.at-63000;early.offset+=550000;
early.wakes.delete(pair.wake);
early.boot({manual:true,imminent:true});
assert.ok(early.alarms.has(pair.alarm));
let downloads=0;
const app=early.c;
app.ready=true;app.capabilityInventory=()=>{};
app.download=()=>{downloads++;assert.ok(early.time>=pair.at)};
app.cycle();app.recoveryEvent('duplicate');assert.equal(downloads,1);
const manual=scenario();manual.boot();
const ids=[...manual.alarms.keys()];
manual.time+=H;manual.offset+=47000;manual.boot({manual:true});
assert.deepEqual([...manual.alarms.keys()],ids);
manual.offset=-3600000;manual.time+=H;manual.boot({manual:true});assert.equal(manual.writes.length,2);
const reset=scenario();reset.boot();reset.clear=true;advance(reset,12,47);
reset.offset=0;reset.time+=H;reset.boot({manual:true});
const capacity=scenario();capacity.boot();capacity.fail=true;
const backups=[...capacity.alarms.keys()];
advance(capacity,12,46,{incomplete:true});
assert.ok(backups.every(id=>capacity.alarms.has(id)));
});
test('consumed backup timer rearmed, DST local slots',()=>{
const backup=scenario();backup.boot();
const far=backup.c.state.pairs[2];
backup.time=far.at-360000;
backup.offset+=24*48000;
backup.wakes.delete(far.wake);
backup.boot({manual:true});
assert.ok(backup.alarms.has(far.alarm));
assert.ok(backup.c.state.pairs[0].hardwareAt > backup.time+backup.offset);
for(const monthDay of [[2,13,11],[10,6,13]]){
 const [month,day,length]=monthDay;
 const at=new Date(2027,month,day,18,10).getTime();
 const next=backup.c.nextSlots(at)[0];
 assert.equal(new Date(next).getHours(),6);
 assert.equal(new Date(next).getMinutes(),10);
 assert.equal(next,new Date(2027,month,day+1,6,10).getTime()); void length;
}
});
test('solar migration, 14 wakes, outage, daily correction, trial end and fallback',()=>{
// Start with old fixed registrations, then deliver new local solar times once.
for(const rate of [34.5,48]){
 const h=scenario();h.power='NO_CHARGER';h.boot();
 const slots=[];
 for(let day=14;day<21;day++){
  slots.push(+new Date(2026,11,day,7,14+day-14),+new Date(2026,11,day,16,52+Math.floor((day-14)/2)));
 }
 for(let day=21;day<=23;day++)for(const hour of [6,12,18])slots.push(+new Date(2026,11,day,hour,10));
 const c=h.c;
 assert.ok(c.acceptPlan(JSON.stringify(slots),h.time));
 assert.ok(!c.acceptPlan('[0,1,2]',h.time));
 assert.equal(c.replenish().production,3);
 assert.equal(h.alarms.size,3);
 assert.equal(h.wakes.size,3);
 for(let i=0;i<14;i++){
  const p=h.c.state.pairs[0];
  assert.equal(p.at,slots[i]);
  const gain=rate*(p.at-h.time)/H*1000;
  const lead=(p.at+h.offset+gain-p.hardwareAt)/1000;
  assert.ok(lead>0&&lead<285,'solar lead '+lead);
  h.time=p.at+18000;h.offset+=gain;
  h.boot({offline:i===5});
 }
 assert.equal(h.c.state.pairs[0].at,slots[14]);
 assert.equal(h.writes.length,8);
 assert.equal(h.c.nextSlots(slots.at(-1))[0],+new Date(2026,11,24,6,10));
}
});
test('midnight, early sunrise, winter sunrise, afternoon, offline retry and legacy marker',()=>{
for(const [hour,minute] of [[0,0],[5,48],[7,19],[14,35]]){
 const h=scenario(); h.boot();
 const slots=[];
 for(let d=14;d<19;d++){
  slots.push(+new Date(2026,11,d,hour,minute),+new Date(2026,11,d,18,10));
 }
 assert.ok(h.c.acceptPlan(JSON.stringify(slots),h.time));
 assert.equal(h.c.replenish().production,3);
 for(let i=0;i<6;i++){
  h.time=slots[i]+18000;
  h.offset+=120000;
  h.boot({offline:i===2});
  assert.equal(h.writes.length,[2,2,2,3,4,4][i]);
 }
 h.c.state.lastSync411=+new Date(2026,11,16,6,10);
 assert.equal(h.c.dailyDue(slots[5]),false);
 assert.equal(h.c.dailyDue(slots[6]),true);
}
});
