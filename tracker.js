/* GPS sharing for the driver (tracker.js). Loaded on gps.html and driver-map.html.

   The driver's phone sends its location to the server while sharing is ON. The
   sharing keeps going when the driver moves from the GPS page to the map page,
   because the "on" flag is kept in sessionStorage and resumed on each page.

   VanItTracker.start()          turn sharing on
   VanItTracker.stop()           turn sharing off and clear the van's location
   VanItTracker.state()          { on, last: {lat, lng}, sentAt, error }
   VanItTracker.subscribe(fn)    fn(state) is called whenever the state changes */
(function () {
    var FLAG = 'vanit.gps';
    var SEND_EVERY_MS = 5000;        // a new position is sent at most this often
    var HEARTBEAT_MS = 10000;        // the last position is re-sent so the van stays "fresh"

    var watchId = null, heartbeat = null;
    var last = null, sentAt = null, lastPost = 0, error = null;
    var listeners = [];

    function state() {
        return { on: watchId !== null, last: last, sentAt: sentAt, error: error };
    }

    function notify() {
        var s = state();
        listeners.forEach(function (fn) { fn(s); });
    }

    function send() {
        if (!last) return;
        lastPost = Date.now();
        VanItApi.post('/driver/location', { lat: last.lat, lng: last.lng })
            .then(function () { sentAt = Date.now(); notify(); })
            .catch(function () {});
    }

    function start() {
        error = null;
        if (watchId !== null) return notify();
        if (!navigator.geolocation) {
            error = 'location not available on this device';
            sessionStorage.removeItem(FLAG);
            return notify();
        }
        sessionStorage.setItem(FLAG, 'on');
        watchId = navigator.geolocation.watchPosition(function (pos) {
            last = { lat: pos.coords.latitude, lng: pos.coords.longitude };
            if (Date.now() - lastPost >= SEND_EVERY_MS) send();
            notify();
        }, function (err) {
            error = err && err.code === 1 ? 'permission denied' : 'location not available';
            stop(true);
        }, { enableHighAccuracy: true, maximumAge: 5000, timeout: 20000 });
        heartbeat = setInterval(send, HEARTBEAT_MS);
        notify();
    }

    function stop(keepError) {
        if (watchId !== null) navigator.geolocation.clearWatch(watchId);
        clearInterval(heartbeat);
        watchId = null;
        heartbeat = null;
        last = null;
        sentAt = null;
        if (!keepError) error = null;
        sessionStorage.removeItem(FLAG);
        VanItApi.del('/driver/location').catch(function () {});
        notify();
    }

    window.VanItTracker = {
        start: start,
        stop: function () { stop(false); },
        state: state,
        subscribe: function (fn) { listeners.push(fn); }
    };

    // Keep sharing going after a page change
    if (sessionStorage.getItem(FLAG) === 'on') start();
})();
