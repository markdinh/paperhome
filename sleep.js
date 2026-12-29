// Browser paint is a proxy. The panel does not report physical refresh completion.
var cancelSleep = function () {};

function settleDashboard(cachedOnly) {
    var img = document.getElementById("dashboard");
    var source = img.src;
    var stopped = false, timer, paintTime;
    function stop(reason) {
        if (stopped) return;
        stopped = true;
        clearTimeout(timer);
        document.removeEventListener("visibilitychange", visibility);
        window.removeEventListener("pagehide", hide);
        cancelSleep = function () {};
        if (reason) log("SLEEP FALLBACK: " + reason + "; native auto sleep");
    }
    function hide() { stop("hidden"); }
    function visibility() { if (document.hidden) hide(); }
    function visible() {
        return !document.hidden && img.src === source && img.complete &&
            validImage(img);
    }
    function safe() {
        return !busy && visible() && nextSlots(homeNow()).every(function (at) {
            return state.pairs.some(function (p) {
                return p.at === at && p.mode === "relative" && validPair(p);
            });
        });
    }
    function requestSleep() {
        if (stopped) return;
        if (!safe()) return stop("image or wake schedule changed");
        if (!verifySleepClock()) return stop("clock or wake schedule uncertain");
        batteryStage("pre-sleep");
        timing.result=cachedOnly?"cached":"fresh";
        timing.awakeMs=Math.round(tickNow()-timing.began);
        timing.settleMs=Math.round(tickNow()-paintTime);
        delete timing.began;
        log("CYCLE OUTCOME "+JSON.stringify(timing));
        log("CYCLE " + JSON.stringify({start:state.starts,alarm:incomingId || waitingAlarm,
            scheduled:forecast && forecast.scheduled,offsetMs:sleepReading && sleepReading.offset,
            next:nextSlots(homeNow()),power:cyclePower,paintAgeMs:performance.now()-paintTime}));
        log("EXPLICIT SLEEP REQUEST pending log flush");
        flush();
        var deadline = performance.now() + 5000;
        function drain() {
            if (stopped) return;
            if (sending || state.pending.length) {
                if (performance.now() >= deadline) {
                    // A diagnostics outage must not cost five minutes on a cached wake.
                    if (!cachedOnly || !persisted) return stop("log flush timeout");
                } else {
                timer = setTimeout(drain,100);
                return;
                }
            }
            if (!safe()) return stop("wake or display state changed");
            stop();
            try {
                ep.goToSleep();
            } catch (e) { log("EXPLICIT SLEEP ERROR: " + e + "; native auto sleep"); }
        }
        drain();
    }
    function painted() {
        if (stopped) return;
        if (!visible()) return stop("image unavailable");
        clearTimeout(timer);
        paintTime = performance.now();
        timer = setTimeout(requestSleep,30000);
        batteryStage("post-render");
        log(cachedOnly?"CACHE PAINT; settling 30 seconds":"DASHBOARD PAINT; settling 30 seconds");
    }
    function frames() {
        if (stopped) return;
        requestAnimationFrame(function () { if (!stopped) requestAnimationFrame(painted); });
    }
    cancelSleep = stop;
    document.addEventListener("visibilitychange",visibility);
    window.addEventListener("pagehide",hide);
    timer = setTimeout(function () { stop("render timeout"); },15000);
    try {
        if (document.hidden) return hide();
        if (typeof img.decode === "function") {
            img.decode().then(frames).catch(function () { stop("decode failed"); });
        } else if (visible()) frames();
        else stop("decode unavailable");
    } catch (e) { stop(String(e)); }
}
