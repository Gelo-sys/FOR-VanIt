/* VanIt browser helper (api.js). Load it on every page, before the page's own script.

   VanItApi.get / post / put / del(path, body)   call the backend at /api/...
   VanItApi.login(username, password, role, remember)
   VanItApi.logout()        ends the login and goes to the start page
   VanItApi.session()       the logged-in user, or null
   VanItApi.download(path, filename)             downloads a file from the backend

   Pages that need a login set data-auth on <body>:
     data-auth="admin"   admins only
     data-auth="driver"  drivers only
     data-auth="any"     either role
   Anyone else is sent to the matching login page.
   Any element with data-logout logs the user out when clicked. */
(function () {
    var KEY = 'vanit.session';
    var STATUS_LABELS = { arrived: 'Waiting', in: 'IN', out: 'OUT', ended: 'Trip ended' };

    function read() {
        var raw = sessionStorage.getItem(KEY) || localStorage.getItem(KEY);
        try { return raw ? JSON.parse(raw) : null; } catch (e) { return null; }
    }

    function save(session, remember) {
        clear();
        (remember ? localStorage : sessionStorage).setItem(KEY, JSON.stringify(session));
    }

    function clear() {
        localStorage.removeItem(KEY);
        sessionStorage.removeItem(KEY);
    }

    function loginPageFor(role) {
        if (role === 'admin') return 'admin-login.html';
        if (role === 'driver') return 'driver-login.html';
        return 'index.html';
    }

    function handleUnauthorized() {
        clear();
        var need = document.body ? document.body.getAttribute('data-auth') : null;
        location.replace(loginPageFor(need === 'any' ? null : need));
        return new Promise(function () {});   // stop the page; the browser is leaving it
    }

    function request(method, path, body) {
        var s = read();
        var opts = { method: method, headers: {} };
        if (s) opts.headers.Authorization = 'Bearer ' + s.token;
        if (body !== undefined) {
            opts.headers['Content-Type'] = 'application/json';
            opts.body = JSON.stringify(body);
        }
        return fetch('/api' + path, opts).then(function (res) {
            return res.json().catch(function () { return {}; }).then(function (data) {
                if (res.status === 401 && s && path !== '/auth/login') return handleUnauthorized();
                if (!res.ok) throw new Error(data.error || 'Something went wrong. Please try again.');
                return data;
            });
        }, function () {
            throw new Error('Cannot reach the server. Check that it is running.');
        });
    }

    function login(username, password, role, remember) {
        return request('POST', '/auth/login', { username: username, password: password, role: role, remember: !!remember })
            .then(function (data) {
                save({ token: data.token, user: data.user }, remember);
                return data.user;
            });
    }

    function logout() {
        return request('POST', '/auth/logout').catch(function () {}).then(function () {
            clear();
            location.replace('index.html');
        });
    }

    function download(path, filename) {
        var s = read();
        return fetch('/api' + path, { headers: s ? { Authorization: 'Bearer ' + s.token } : {} })
            .then(function (res) {
                if (!res.ok) throw new Error('Could not export the report.');
                return res.blob();
            })
            .then(function (blob) {
                var a = document.createElement('a');
                a.href = URL.createObjectURL(blob);
                a.download = filename;
                document.body.appendChild(a);
                a.click();
                a.remove();
                setTimeout(function () { URL.revokeObjectURL(a.href); }, 1000);
            });
    }

    // Dates are "YYYY-MM-DD" in Manila time, the same as the server
    function today() {
        return new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Manila' });
    }
    function addDays(key, days) {
        return new Date(Date.parse(key + 'T00:00:00Z') + days * 86400000).toISOString().slice(0, 10);
    }
    function fmtTime(iso) {
        return new Date(iso).toLocaleTimeString('en-US', { timeZone: 'Asia/Manila', hour: 'numeric', minute: '2-digit' });
    }
    function fmtDay(key) {
        return new Date(key + 'T00:00:00Z').toLocaleDateString('en-US', {
            timeZone: 'UTC', weekday: 'short', month: 'short', day: 'numeric', year: 'numeric'
        });
    }

    // Guard for pages that need a login
    document.addEventListener('DOMContentLoaded', function () {
        var need = document.body ? document.body.getAttribute('data-auth') : null;
        if (!need) return;
        var s = read();
        if (!s || (need !== 'any' && s.user.role !== need)) handleUnauthorized();
    });

    document.addEventListener('click', function (e) {
        var el = e.target.closest ? e.target.closest('[data-logout]') : null;
        if (!el) return;
        e.preventDefault();
        logout();
    });

    window.VanItApi = {
        get: function (path) { return request('GET', path); },
        post: function (path, body) { return request('POST', path, body === undefined ? {} : body); },
        put: function (path, body) { return request('PUT', path, body); },
        del: function (path) { return request('DELETE', path); },
        login: login,
        logout: logout,
        session: read,
        download: download,
        today: today,
        addDays: addDays,
        fmtTime: fmtTime,
        fmtDay: fmtDay,
        STATUS_LABELS: STATUS_LABELS
    };
})();
