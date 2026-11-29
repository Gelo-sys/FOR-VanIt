// GPS page (gps.html, driver). Turns sharing on and off and sets the van OUT.
// The sharing itself runs in tracker.js.
(function () {
    var banner     = document.getElementById('gps-banner');
    var bannerText = document.getElementById('gps-banner-text');
    var statusBtn  = document.getElementById('status-btn');
    var departure  = document.getElementById('departure');
    var lat        = document.getElementById('val-lat');
    var lng        = document.getElementById('val-lng');
    var sent       = document.getElementById('val-sent');
    var plateEl    = document.getElementById('van-plate');
    var outBtn     = document.getElementById('confirm-out-btn');

    var vanStatus = null;

    VanItApi.get('/driver/van').then(function (data) {
        plateEl.textContent = data.van.plate;
        vanStatus = data.van.status;
        if (vanStatus === 'out') document.getElementById('out-note').hidden = false;
        paint(VanItTracker.state());
    }).catch(function (err) {
        plateEl.textContent = err.message;
        statusBtn.disabled = true;
    });

    function paint(s) {
        var on = s.on;
        banner.className = 'gps-banner ' + (on ? 'gps-on' : 'gps-off');
        bannerText.textContent = on ? 'GPS sharing: ON'
            : 'GPS sharing: OFF' + (s.error ? ' (' + s.error + ')' : '');

        statusBtn.className = 'status-btn ' + (on ? 'gps-on-btn' : 'gps-off-btn');
        statusBtn.textContent = on ? 'Status: Enabled' : 'Status: Disabled';
        statusBtn.setAttribute('aria-pressed', on);

        departure.hidden = !on || vanStatus !== 'in';
        lat.textContent = s.last ? s.last.lat.toFixed(4) : '---';
        lng.textContent = s.last ? s.last.lng.toFixed(4) : '---';
        showSent();
    }

    function showSent() {
        var t = VanItTracker.state().sentAt;
        sent.textContent = t ? Math.round((Date.now() - t) / 1000) + ' sec ago' : '---';
    }

    VanItTracker.subscribe(paint);
    paint(VanItTracker.state());
    setInterval(showSent, 1000);

    statusBtn.addEventListener('click', function () {
        if (VanItTracker.state().on) VanItTracker.stop();
        else VanItTracker.start();
    });

    outBtn.addEventListener('click', function () {
        outBtn.disabled = true;
        VanItApi.post('/driver/van/out').then(function () {
            location.href = 'driver-map.html';
        }).catch(function (err) {
            outBtn.disabled = false;
            alert(err.message);
        });
    });
})();
