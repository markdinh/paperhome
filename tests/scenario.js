// Simulated device for wake-pair and clock tests (shared by predict and epoch tests).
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
   setTimeout(f,n){h.time+=n;if(h.delayed)h.offset=0;f();},clearTimeout(){},document:{hidden:false},
   localStorage:{getItem:()=>stored,setItem(k,s){stored=s}},
   webapis:{timer:{getCurrentTime(){if(h.osdBroken)throw Error('osd');return c.wakeTime(new Date(h.time+h.offset))},
    setCurrentTime(v){h.writes.push(h.time);if(h.reject)throw Error('denied');
     if(!h.delayed)h.offset=new Date(v.year,v.month-1,v.day,v.hour,v.minute,v.second).getTime()-h.time;
     if(h.clear)wakes.clear();}},
    deviced:{getBatteryCapacity:()=>45,getBatteryPowerSource:()=>h.power}}});
  program.runInContext(c);c.state.starts++;c.beginClock();if('rawAfterBegin' in opts)h.raw=opts.rawAfterBegin;c.log=l=>{h.logs.push(l);c.save()};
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
   if(!opts.fallback)assert.ok(c.validPair(p));assert.ok(c.productionSlot(p.at));
   assert.ok(Math.abs(alarms.get(p.alarm).getRemainingSeconds()*1000-(p.at-h.time))<=(opts.tolerance||1500));
   assert.deepEqual({...wakes.get(p.wake)},{...c.wakeTime(new Date(p.hardwareAt))});
  }
  assert.equal(JSON.parse(h.logs.at(-1).slice(14)).drainEligible,h.power==='NO_CHARGER');
  assert.ok(!h.logs.some(x=>x.includes('CLOCK SYNC failed')));
 };
 h.next=function(i,opts={},gain=34000){h.time=start+i*H;h.offset+=gain;h.boot(opts)};
 return h;
}
module.exports={scenario,start,H};
