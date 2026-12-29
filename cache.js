// Only image data lives here. Timers, clock and pending diagnostics stay in localStorage.
var liveDashboard = false;
var cacheGeneration = 0;
var goodSlot = null;
var restoredURL = null;

function openFrames() {
    return new Promise(function(resolve, reject) {
        var request = indexedDB.open("paperhome-frames", 1);
        request.onupgradeneeded = function() {
            request.result.createObjectStore("images");
        };
        request.onerror = function() { reject(request.error); };
        request.onsuccess = function() { resolve(request.result); };
    });
}

// A failed transaction leaves both committed slots untouched. Only retain
// a second frame within the same layout (never mix home and guest backups).
function commitFrame(db, bytes, layout, generation) {
    return new Promise(function(resolve, reject) {
        var tx = db.transaction("images", "readwrite");
        var store = tx.objectStore("images");
        var next;
        tx.onabort = function() { reject(tx.error || new Error("write aborted")); };
        tx.oncomplete = function() { if (next) goodSlot = next; resolve(); };
        var pointer = store.get("active");
        pointer.onsuccess = function() {
            if (generation !== cacheGeneration) return;
            var active = pointer.result;
            var keep = goodSlot || (active && active.slot);
            next = keep === "a" ? "b" : "a";
            if (active && active.layout !== layout) store.delete(keep);
            store.put(bytes, next);
            store.put({slot:next, layout:layout}, "active");
        };
    });
}

async function saveDashboard(blob, layout) {
    var generation = ++cacheGeneration;
    var db;
    try {
        // The network image has already passed decode and dimension checks.
        var bytes = await blob.arrayBuffer();
        db = await openFrames();
        if (generation !== cacheGeneration) return;
        await commitFrame(db, bytes, layout, generation);
        if (generation !== cacheGeneration) return;
        log("Dashboard cached locally (IndexedDB, " + bytes.byteLength + " bytes)");
        try { localStorage.removeItem(CACHE); } catch (ignored) {}
    } catch (e) {
        log("WARNING: Image cache failed: " + e.name + "; retained committed frames");
    } finally {
        if (db) db.close();
    }
}

function readFrame(db, slot) {
    return new Promise(function(resolve, reject) {
        var read = db.transaction("images").objectStore("images").get(slot);
        read.onsuccess = function() { resolve(read.result); };
        read.onerror = function() { reject(read.error); };
    });
}

async function presentFrame(src, label) {
    var probe = new Image();
    probe.src = src;
    await probe.decode();
    if (liveDashboard || !validImage(probe)) return false;
    showImage(src);
    cachedSource=document.getElementById("dashboard").src;
    log("Cached dashboard restored (" + label + ")");
    return true;
}

// Startup never waits on the database. Keep the waiting message until a
// decoded frame is available. The network result always wins a race.
async function restoreImage() {
    var db;
    try {
        db = await openFrames();
        var active = await readFrame(db, "active");
        var slots = active ? [active.slot, active.slot === "a" ? "b" : "a"] : [];
        for (var slot of slots) {
            if (liveDashboard) return;
            var src = null;
            try {
                var frame = await readFrame(db, slot);
                if (!frame || liveDashboard) continue;
                src = URL.createObjectURL(new Blob([frame], {type:"image/png"}));
                if (await presentFrame(src, slot)) {
                    goodSlot = slot;
                    restoredURL = src;
                    return;
                }
            } catch (e) {
                log("Cache restore error: " + slot + " " + e.name);
            } finally {
                if (src && document.getElementById("dashboard").src !== src)
                    URL.revokeObjectURL(src);
            }
        }
    } catch (e) {
        log("Cache restore error: " + e.name);
    } finally {
        if (db) db.close();
    }
    try {
        var legacy = localStorage.getItem(CACHE);
        if (!liveDashboard && legacy) await presentFrame(legacy, "legacy");
    } catch (e) {
        log("Cache restore error: legacy " + e.name);
    }
}
