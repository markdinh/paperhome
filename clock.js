// Raw Date.now() remains available for diagnostics. Anchor elapsed time within a
// cycle to the monotonic clock. Re-anchor from wall time on each wake.
// Some offline wakes start the JavaScript clock at the epoch and restore it seconds
// later, or not at all, while Samsung's clock keeps running. Then anchor
// to Samsung's clock minus its last known drift, and move back once Date.now() is
// plausible again. Without either clock, wake planning leaves existing pairs alone.
var EARLIEST_CLOCK = Date.UTC(2026,0,1), LATEST_CLOCK = Date.UTC(2100,0,1);
var clockAnchor = null;
function plausibleTime(t) { return isFinite(t) && t >= EARLIEST_CLOCK && t < LATEST_CLOCK; }
function beginClock() {
    var offset = state.clock && state.clock.offset, raw = Date.now();
    // A real correction is seconds to minutes; one saved against an epoch clock is decades.
    if (!Number.isFinite(offset) || Math.abs(offset) > 86400000) offset = 0;
    clockAnchor = {time: raw + offset,
        tick:performance.now(), source:"device"};
    if (plausibleTime(raw)) return;
    clockAnchor.source = "invalid";
    try {
        var osd = readOSD(), last = state.lastOSD411, drift = 0;
        // A drift recorded during an epoch session is meaningless; ignore anything over a day.
        if (last && Number.isFinite(last.offset) && Math.abs(last.offset) < 86400000 && plausibleTime(last.at)) {
            // Project the last reading at the usual ~41 s/hour gain (see observeDrift), up to a week.
            var elapsed = Math.max(0, Math.min(7*86400000, osd - last.offset - last.at));
            drift = last.offset + elapsed*41/3600;
        }
        if (plausibleTime(osd - drift))
            clockAnchor = {time:osd-drift, tick:performance.now(), source:"samsung"};
    } catch(e) {}
    if (typeof log === "function")
        log("CLOCK SOURCE " + clockAnchor.source + " rawJS=" + raw);
}
function homeNow() {
    if (!clockAnchor) beginClock();
    if ((clockAnchor.source === "samsung" || clockAnchor.source === "invalid") &&
        plausibleTime(Date.now())) {
        beginClock();
        log("CLOCK SOURCE device restored rawJS=" + Date.now());
    }
    return Math.round(clockAnchor.time + performance.now() - clockAnchor.tick);
}
function clockUsable() { return plausibleTime(homeNow()); }

function readServer(xhr, sentTick, sentWall) {
    var tick = performance.now(), elapsed = tick - sentTick;
    var header = xhr.getResponseHeader("Date");
    var time = Date.parse(header || "");
    if (xhr.status !== 200 || elapsed < 0 || elapsed > 3000 ||
        Math.abs(Date.now()-sentWall-elapsed)>1500 ||
        (xhr.responseURL && xhr.responseURL.split("?")[0] !== IMAGE) ||
        Number(xhr.getResponseHeader("Age") || 0) > 0 ||
        !isFinite(time) || new Date(time).toUTCString() !== header ||
        time < Date.UTC(2026,0,1) || time >= Date.UTC(2100,0,1)) return null;
    // HTTP Date truncates to seconds. Use the middle of that second.
    return {time:time+500+elapsed/2,tick:tick,rtt:Math.round(elapsed)};
}
function projected(sample) {
    return sample.time + performance.now() - sample.tick;
}

function readOSD() {
    var v = webapis.timer.getCurrentTime();
    var d = new Date(v.year,v.month-1,v.day,v.hour,v.minute,v.second);
    if (!isFinite(d.getTime()) || !Object.keys(wakeTime(d)).every(function (key) {
        return wakeTime(d)[key] === v[key];
    })) throw Error("invalid OSD date");
    return d.getTime();
}

// Only an accepted server reference can authorize an OSD write.
function clockPolicy(online, done) {
    var now = homeNow(), offset;
    try { offset = readOSD()-now; }
    catch(e) {
        log("OSD unavailable; preserving known wake targets: " + e);
        forecast = {online:false,refresh:false,at:now,offset:0,estimate:0};
        if (state.hourlyDrift) delete state.hourlyDrift.previous;
        return done();
    }
    forecast = observeDrift(online,now,offset);
    var scheduledAt = classify(now);
    var emergency = Math.abs(offset) > 1800000;
    var reason = !state.commissioned411 ? "commission" :
        scheduledAt && dailyDue(scheduledAt) ? "daily" :
        emergency ? "emergency" : "";
    // An independent OSD reset or step makes the stored compensation unsafe.
    if (state.lastOSD411) {
        var elapsed = Math.max(0,now-state.lastOSD411.at);
        var change = offset-state.lastOSD411.offset;
        // Normal positive drift on a manual launch is not an independent reset.
        if (change < -15000 || change > 15000 + elapsed*90/3600)
            forecast.refresh = true;
    }

    function complete(verified) {
        if (verified && reason && online) {
            state.commissioned411 = true;
            if (scheduledAt) state.lastSync411 = dailyBoundary(scheduledAt);
        }
        state.lastOSD411 = {offset:forecast.offset,at:forecast.at};
        save();
        done();
    }
    if (!online || !reason || Math.abs(offset)<=5000) {
        log("CLOCK POLICY " + (!online?"offline":reason||"measure only") +
            " offsetMs="+offset);
        return complete(Math.abs(offset)<=5000);
    }
    forecast.refresh = true;
    var raw = Date.now(), tick = performance.now();
    try {
        webapis.timer.setCurrentTime(wakeTime(new Date(homeNow())));
    } catch(e) {
        log("CLOCK WRITE failed: "+e);
        return complete(false);
    }
    function verify(attempt) {
        var verified = false;
        try {
            var after = readOSD();
            forecast.at = homeNow();
            forecast.offset = after-forecast.at;
            verified = Math.abs(forecast.offset)<=2000;
            if (plausibleTime(Date.now())) state.clock.offset = homeNow()-Date.now();
            log("CLOCK WRITE " + JSON.stringify({reason:reason,attempt:attempt,
                beforeMs:offset,residualMs:forecast.offset,verified:verified,
                rawJsStepMs:Math.round(Date.now()-raw-(performance.now()-tick))}));
        } catch(e) { log("CLOCK READBACK failed: "+e); }
        if (!verified && attempt<3) {
            setTimeout(function(){verify(attempt+1);},attempt===1?1000:3000);
            return;
        }
        complete(verified);
    }
    verify(1);
}

// One decision per cycle. Large wall-clock disagreements require corroboration.
// A second ordinary refresh can confirm if the server does not implement HEAD.
function synchronize(sample, done) {
    var finished = false;
    function finish(ref,reason) {
        if (finished) return;
        finished = true;
        try {
            if (ref) {
                clockAnchor = ref;
                if (plausibleTime(Date.now()))
                    state.clock = {offset:homeNow()-Date.now(),lastServer:homeNow()};
                delete state.clockCandidate;
                save();
            }
            log("CLOCK REFERENCE " + reason + " rawJS=" + Date.now() +
                " app=" + homeNow() + " rttMs=" + (ref ? ref.rtt : "none"));

        } catch(e) { log("CLOCK SYNC failed: " + e); }
        clockPolicy(!!ref,done);
    }
    if (!sample) return finish(null,"offline");
    var candidate = state.clockCandidate;
    var offset = projected(sample)-Date.now();
    var largeOSD = false;
    try { largeOSD = Math.abs(readOSD()-projected(sample)) > 5000; } catch (e) {}
    // Accumulated drift is expected. Confirm large corrections, not routine reads.
    var sampleNow = projected(sample);
    var scheduledAt = classify(sampleNow);
    if (state.commissioned411 && !(scheduledAt && dailyDue(scheduledAt))) {
        try { largeOSD = Math.abs(readOSD()-sampleNow)>1800000; } catch(e) {}
    }
    if (!largeOSD && Math.abs(projected(sample)-homeNow()) <= 5000 &&
        (state.clock || Math.abs(offset) <= 5000)) return finish(sample,"server");
    if (candidate && sample.time > candidate.time &&
        Math.abs(candidate.offset-offset) < 2000) return finish(sample,"confirmed across cycles");
    state.clockCandidate = {offset:offset,time:sample.time};
    save();
    var began = performance.now();
    var attempts = [0,5000,15000];
    function confirm(index) {
        var sent = performance.now(), wall = Date.now(), handled = false;
        function result(second) {
            if (finished || handled) return;
            handled = true;
            if (second && Math.abs(projected(second)-projected(sample))<=1500)
                return finish(second,"confirmed server");
            log("CLOCK confirmation failed attempt=" + (index+1));
            if (index+1===attempts.length) return finish(null,"unconfirmed; no write");
            setTimeout(function(){confirm(index+1);},
                Math.max(0,attempts[index+1]-(performance.now()-began)));
        }
        try {
            var xhr = new XMLHttpRequest();
            xhr.open("HEAD",IMAGE+"?clock="+state.starts+"-"+wall,true);
            xhr.timeout = 3000;
            xhr.onload = function () {
                var second;
                try { second = readServer(xhr,sent,wall); } catch(e) {}
                result(second);
            };
            xhr.onerror = xhr.ontimeout = xhr.onabort = function () { result(null); };
            xhr.send();
        } catch(e) { result(null); }
    }
    confirm(0);
}

function verifySleepClock() {
    try {
        var osd = readOSD(), at = homeNow();
        sleepReading = {at:at,offset:osd-at};
        if (forecast && Math.abs(sleepReading.offset-forecast.offset)>5000) {
            // A late write or firmware reset can invalidate all predictions.
            forecast.at = at;
            forecast.offset = sleepReading.offset;
            forecast.refresh = true;
            state.lastOSD411 = sleepReading;
            var updated = replenish();
            if (updated.production!==FUTURE_PAIRS) return false;
        }
        log("CLOCK PRE-SLEEP osd-minus-app-ms=" + (osd-at) +
            " raw-minus-app-ms=" + (Date.now()-homeNow()));
    } catch (e) { log("CLOCK PRE-SLEEP unavailable: " + e); return false; }
    return true;
}
