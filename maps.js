// VanIt Google Maps helper (maps.js).
// Used by live-map.html (admin), driver-map.html (driver) and commuter-view.html (ETA).
// Van locations come from the backend (see api.js); this file only draws them.
//
// - VanItMaps.load()        loads the Google Maps JavaScript API once (needs config.js)
// - VanItMaps.createMap()   creates a map inside an element
// - VanItMaps.createMarker()
// - VanItMaps.etaMinutes()  driving time from a van to its route destination (Routes API)
//
// If the key is missing or Google rejects it, load() rejects and the page shows a message.
(function () {
    var cfg = window.VANIT_CONFIG || {};

    // Approximate route end points. Replace with the exact drop-off points of each route.
    var DESTINATIONS = {
        'lipa':      { lat: 13.9411, lng: 121.1631, name: 'Lipa' },
        'san-pablo': { lat: 14.0683, lng: 121.3258, name: 'San Pablo' }
    };
    var DEFAULT_CENTER = { lat: 14.2795, lng: 121.1269 };

    var loading = null;

    function hasKey() {
        return cfg.GOOGLE_MAPS_API_KEY && cfg.GOOGLE_MAPS_API_KEY.indexOf('YOUR_') !== 0;
    }

    function load() {
        if (loading) return loading;
        loading = new Promise(function (resolve, reject) {
            if (!hasKey()) {
                reject(new Error('No Google Maps API key. Copy config.example.js to config.js.'));
                return;
            }
            window.gm_authFailure = function () { reject(new Error('Google Maps rejected the API key.')); };
            window.__vanitMapsReady = function () { resolve(window.google.maps); };
            var s = document.createElement('script');
            s.src = 'https://maps.googleapis.com/maps/api/js?key=' + encodeURIComponent(cfg.GOOGLE_MAPS_API_KEY) +
                    '&v=weekly&loading=async&callback=__vanitMapsReady';
            s.async = true;
            s.onerror = function () { reject(new Error('Could not load Google Maps.')); };
            document.head.appendChild(s);
        });
        return loading;
    }

    function createMap(el, center, zoom) {
        return new google.maps.Map(el, {
            center: center || DEFAULT_CENTER,
            zoom: zoom || 14,
            mapId: cfg.MAP_ID || 'DEMO_MAP_ID',
            disableDefaultUI: true,
            zoomControl: true,
            clickableIcons: false
        });
    }

    // status: 'in' (green) or 'out' (orange), same colours as the rest of the app.
    function createMarker(map, pos, title, status) {
        return google.maps.importLibrary('marker').then(function (lib) {
            var pin = new lib.PinElement({
                background: status === 'out' ? '#e65100' : '#2e7d32',
                borderColor: '#ffffff',
                glyphColor: '#ffffff'
            });
            return new lib.AdvancedMarkerElement({ map: map, position: pos, title: title, content: pin });
        });
    }

    function etaMinutes(origin, routeKey) {
        var dest = DESTINATIONS[routeKey];
        if (!dest) return Promise.reject(new Error('Unknown route'));
        return google.maps.importLibrary('routes').then(function (lib) {
            return lib.Route.computeRoutes({
                origin: { lat: origin.lat, lng: origin.lng },
                destination: { lat: dest.lat, lng: dest.lng },
                travelMode: 'DRIVING',
                routingPreference: 'TRAFFIC_AWARE',
                fields: ['durationMillis']
            });
        }).then(function (res) {
            var r = res.routes && res.routes[0];
            if (!r) throw new Error('No route found');
            return Math.max(1, Math.round(r.durationMillis / 60000));
        });
    }

    // Draws the driving route from the van to the route's destination as a blue line.
    // Replaces the previous line. Resolves to { lines, minutes }.
    function drawRoute(map, origin, routeKey, previousLines) {
        var dest = DESTINATIONS[routeKey];
        if (!dest) return Promise.reject(new Error('This van has no route yet.'));
        return google.maps.importLibrary('routes').then(function (lib) {
            return lib.Route.computeRoutes({
                origin: { lat: origin.lat, lng: origin.lng },
                destination: { lat: dest.lat, lng: dest.lng },
                travelMode: 'DRIVING',
                routingPreference: 'TRAFFIC_AWARE',
                fields: ['path', 'durationMillis']
            });
        }).then(function (res) {
            var r = res.routes && res.routes[0];
            if (!r) throw new Error('No route found');
            (previousLines || []).forEach(function (line) { line.setMap(null); });
            return Promise.resolve(r.createPolylines()).then(function (lines) {
                lines.forEach(function (line) {
                    line.setOptions({ strokeColor: '#1a73e8', strokeWeight: 6, strokeOpacity: 0.9 });
                    line.setMap(map);
                });
                return { lines: lines, minutes: Math.max(1, Math.round(r.durationMillis / 60000)) };
            });
        });
    }

    window.VanItMaps = {
        drawRoute: drawRoute,
        load: load,
        createMap: createMap,
        createMarker: createMarker,
        etaMinutes: etaMinutes,
        DESTINATIONS: DESTINATIONS,
        DEFAULT_CENTER: DEFAULT_CENTER
    };
})();
