function batteryStage(stage) {
    try {
        var began = Date.now();
        var report = {start:state.starts, stage:stage, source:"webapis.deviced"};

        function read(method, field, valid) {
            try {
                var api = webapis.deviced;
                if (!api || typeof api[method] !== "function") {
                    report[field + "Error"] = {name:"Unavailable"};
                    return;
                }
                var value = api[method]();
                if (valid(value)) {
                    report[field] = value;
                } else {
                    report[field + "Error"] = {
                        name:"UnexpectedValue", type:typeof value, value:String(value).slice(0,48)
                    };
                }
            } catch (e) {
                report[field + "Error"] = {
                    name:String(e && e.name || "Error"),
                    code:e && e.code,
                    message:String(e && e.message || e).slice(0,100)
                };
            }
        }

        read("getBatteryCapacity", "percent", function (value) {
            return typeof value === "number" && value >= 0 && value <= 100 &&
                Math.floor(value) === value;
        });
        read("getBatteryPowerSource", "powerSource", function (value) {
            return ["NO_CHARGER","AC_CHARGER","USB_CHARGER","WIRELESS_CHARGER"]
                .indexOf(value) !== -1;
        });
        report.ms = Date.now() - began;
        // Never bridge a charging interval, unreadable sample or clock discontinuity.
        var now = homeNow(), previous = state.dischargeSample;
        report.drainEligible = report.powerSource === "NO_CHARGER" &&
            typeof report.percent === "number";
        if (report.drainEligible && previous && now > previous.at &&
            now-previous.at < 16*HOUR && state.starts-previous.start <= 1 &&
            Math.abs(now-previous.at-(Date.now()-previous.raw)) < 3000 &&
            (previous.start === state.starts || previous.stage === "pre-sleep")) {
            report.drainPoints = previous.percent-report.percent;
            report.drainIntervalMs = now-previous.at;
        }
        if (!report.drainEligible) delete state.onBattery;
        else {
            if (!state.onBattery || report.drainPoints == null || report.drainPoints < 0)
                state.onBattery = {at:now, percent:report.percent, changed:now};
            if (report.drainPoints) state.onBattery.changed = now;
            report.sessionPoints = state.onBattery.percent-report.percent;
            report.sessionMs = now-state.onBattery.at;
            report.unchangedMs = now-state.onBattery.changed;
        }
        state.dischargeSample = report.drainEligible ?
            {at:now,raw:Date.now(),percent:report.percent,start:state.starts,stage:stage} : null;
        try {
            if (stage === "startup") cyclePower = report.powerSource;
            if (stage === "post-render" && cyclePower !== report.powerSource) cyclePower = null;
            if (stage === "pre-sleep") recordBaseline(report.powerSource);
        } catch (e) { report.predictionError = String(e); }
        if(stage==="startup")timing.initial=report.percent;
        if(stage==="post-render" && !verbose && cyclePower && report.percent===timing.initial &&
            typeof report.percent==="number" && !report.predictionError)return;
        log("BATTERY CHECK " + JSON.stringify(report));
    } catch (e) { state.dischargeSample = null; console.warn("Battery diagnostic skipped", e); }
}
