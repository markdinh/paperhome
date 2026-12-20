// Positive offset means the OSD runs ahead of PaperHome. All offsets are ms.
var waitingAlarm, incomingId, cyclePower, forecast, sleepReading;
// Use the scheduled instant, even for a launch a few seconds either side of midnight.
// This is a bookkeeping key only. It does not program a midnight wake.
function dailyBoundary(at) {
    return new Date(at).setHours(0,0,0,0);
}

function dailyDue(at) {
    // Older builds stored 06:10 on the day of correction.
    return !Number.isFinite(state.lastSync411) ||
        dailyBoundary(state.lastSync411) !== dailyBoundary(at);
}

function classify(now) {
    var match = state.pairs.find(function(p) {
        return (String(p.alarm) === incomingId || (waitingAlarm != null && p.alarm === waitingAlarm)) &&
            p.mode === "relative" && productionSlot(p.at) &&
            now >= p.at-30000 && now-p.at <= 120000;
    });
    return match && match.at;
}

function observeDrift(online, now, offset) {
    var model = state.hourlyDrift || {battery:[],external:[]};
    state.hourlyDrift = model;
    var prev = model.previous;
    delete model.previous;
    var slot = classify(now);
    var key = cyclePower === "NO_CHARGER" ? "battery" : "external";
    var samples = model[key];
    var record = {scheduled:!!slot,online:online,source:cyclePower,offsetMs:offset};
    if (prev && online && slot && prev.slot === slot && prev.alarm === String(incomingId || waitingAlarm) &&
        cyclePower && cyclePower === prev.power && state.starts === prev.start+1) {
        var elapsed = now-prev.at;
        var gain = offset-prev.offset;
        var rate = gain*3600/elapsed;
        record.elapsedSeconds = Math.round(elapsed/1000);
        record.gainMs = gain;
        record.errorMs = Math.round(gain-prev.rate*elapsed/3600);
        // Reject reverse steps, implausible jumps and incomplete intervals.
        if (elapsed>=5.8*HOUR && elapsed<=13.1*HOUR && rate>=0 && rate<=90) {
            samples.push(rate);
            if (samples.length>8) samples.shift();
            record.learned = true;
        }
    }
    var sorted = samples.slice().sort(function(a,b){return a-b;});
    var n = sorted.length;
    var median = n ? (sorted[Math.floor((n-1)/2)]+sorted[Math.floor(n/2)])/2 :
        (key === "battery" ? 34.5 : 42);
    // Blend measured rates with the midpoint of observed 34–48 s/hour gains.
    var weight = cyclePower ? Math.min(0.5,n/12) : 0;
    var estimate = Math.max(40,Math.min(42,41 + weight*(median-41)));
    record.samples = n;
    record.ratePerHour = +median.toFixed(2);
    record.effectiveRate = +estimate.toFixed(2);
    log("DRIFT " + JSON.stringify(record));
    return {online:online,scheduled:!!slot,at:now,offset:offset,
        rate:median,estimate:estimate,refresh:!!slot || !state.commissioned411};
}

function plannedWake(at) {
    var base = at-LEAD;
    var ahead = Math.max(0,base-forecast.at);
    var hours = ahead/HOUR;
    // Keep the first wake inside the native five-minute window across power changes.
    // For backup slots favor an early wake if an intervening refresh is lost.
    var lead = Math.min(135, 75 + 4*hours);
    var gain = Math.min(hours,13)*forecast.estimate + Math.max(0,hours-13)*34;
    return Math.round((at + forecast.offset)/1000 + gain - lead)*1000;
}

function storedWake(p) {
    return Number.isFinite(p.hardwareAt) ? p.hardwareAt : p.at-LEAD;
}

// Preserve the application alarm. Install and verify the new hardware timer
// before retiring its predecessor. Never cancel a reused ID.
function retarget(p) {
    var target = plannedWake(p.at);
    if (target === storedWake(p) && hardwareValid(p)) return;
    var old = p.wake;
    var fresh = ep.setScheduleWakeupTime(wakeTime(new Date(target)));
    if (fresh == null || !hardwareValid({wake:fresh,hardwareAt:target,at:p.at})) {
        if (fresh != null && fresh !== old) {
            try { ep.cancelScheduleWakeupTime(fresh); } catch(ignore) {}
        }
        throw Error("replacement wake did not verify");
    }
    p.wake = fresh;
    p.hardwareAt = target;
    save();
    if (fresh !== old) {
        try { ep.cancelScheduleWakeupTime(old); }
        catch(e) { log("WAKE RETIRE failed for " + old + ": " + e); }
    }
    log("WAKE RETARGET alarm="+p.alarm+" hardware="+fresh+" adjustmentMs="+
        (target-(p.at-LEAD)));
}

function recordBaseline(power) {
    var prev = state.hourlyDrift;
    if (!prev || !forecast || !forecast.online || !sleepReading ||
        !power || power !== cyclePower || !forecast.scheduled) return;
    var slot = nextSlots(sleepReading.at)[0];
    var next = state.pairs.find(function(p){return p.at===slot;});
    if (next) prev.previous = {at:sleepReading.at,offset:sleepReading.offset,
        power:power,slot:slot,alarm:String(next.alarm),start:state.starts,rate:forecast.rate};
}
