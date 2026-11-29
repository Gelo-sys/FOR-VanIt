// All /api endpoints.
//
//  Public:  POST /auth/login, GET /board
//  Any login: POST /auth/logout
//  Admin:   /accounts, /vans, /vans/:id/in|out|end, /vans/:id/passengers,
//           /vans/live, /trips, /trips/export
//  Driver:  /driver/van (own van), /driver/van/in|out|end, /driver/van/passengers,
//           /driver/location, /driver/trips

const crypto = require('crypto');
const express = require('express');
const db = require('../lib/db');
const sec = require('../lib/security');
const V = require('../lib/vans');
const U = require('../lib/util');

const router = express.Router();
const adminOnly = sec.requireAuth('admin');
const driverOnly = sec.requireAuth('driver');

function clean(value) {
    return String(value == null ? '' : value).trim();
}

// ---------------------------------------------------------------- auth

router.post('/auth/login', function (req, res) {
    const body = req.body || {};
    const username = clean(body.username).toLowerCase();
    const d = db.read();
    const user = d.users.find(function (u) { return u.usernameLower === username; });
    if (!user || !sec.verifyPassword(String(body.password || ''), user.passwordHash)) {
        return res.status(401).json({ error: 'Wrong username or password.' });
    }
    if (body.role && user.role !== body.role) {
        return res.status(403).json({ error: 'This is not a ' + body.role + ' account.' });
    }
    const token = sec.createSession(user.id, !!body.remember);
    res.json({ token: token, user: sec.publicUser(user) });
});

router.post('/auth/logout', sec.requireAuth(), function (req, res) {
    sec.deleteSession(req.token);
    res.json({ ok: true });
});

// ---------------------------------------------------------------- accounts (admin)

router.get('/accounts', adminOnly, function (req, res) {
    const d = db.read();
    const accounts = d.users
        .filter(function (u) { return !req.query.role || u.role === req.query.role; })
        .map(function (u) {
            const van = d.vans.find(function (v) { return v.driverId === u.id; });
            return Object.assign(sec.publicUser(u), { vanPlate: van ? van.plate : null });
        });
    res.json({ accounts: accounts });
});

router.post('/accounts', adminOnly, function (req, res) {
    const body = req.body || {};
    const firstName = clean(body.firstName);
    const lastName = clean(body.lastName);
    const username = clean(body.username);
    const password = String(body.password || '');
    const role = body.role === 'admin' ? 'admin' : (body.role === 'driver' ? 'driver' : null);

    if (!firstName || !lastName) return res.status(400).json({ error: 'First name and last name are required.' });
    if (!/^[A-Za-z0-9._-]{3,30}$/.test(username)) {
        return res.status(400).json({ error: 'Username must be 3 to 30 letters, numbers, dots, dashes or underscores.' });
    }
    if (password.length < 6) return res.status(400).json({ error: 'The temporary password must be at least 6 characters.' });
    if (!role) return res.status(400).json({ error: 'Choose Driver or Admin.' });

    const d = db.read();
    if (d.users.some(function (u) { return u.usernameLower === username.toLowerCase(); })) {
        return res.status(409).json({ error: 'That username is already taken.' });
    }
    const user = {
        id: crypto.randomUUID(),
        username: username,
        usernameLower: username.toLowerCase(),
        passwordHash: sec.hashPassword(password),
        role: role,
        firstName: firstName,
        lastName: lastName,
        middleName: clean(body.middleName),
        suffix: clean(body.suffix),
        createdAt: new Date().toISOString()
    };
    d.users.push(user);
    db.save();
    res.status(201).json({ account: sec.publicUser(user) });
});

// ---------------------------------------------------------------- vans (admin)

router.get('/vans', adminOnly, function (req, res) {
    const d = db.read();
    const now = Date.now();
    const vans = d.vans.map(function (v) { return V.shapeVan(d, v, now); });
    vans.sort(function (a, b) { return a.plate < b.plate ? -1 : 1; });
    res.json({ vans: vans });
});

router.get('/vans/live', adminOnly, function (req, res) {
    const d = db.read();
    const now = Date.now();
    const vans = d.vans.map(function (v) { return V.shapeVan(d, v, now); })
        .filter(function (v) { return v.location; });
    res.json({ vans: vans });
});

router.post('/vans', adminOnly, function (req, res) {
    const d = db.read();
    const check = V.validateVan(d, req.body || {});
    if (check.error) return res.status(400).json({ error: check.error });
    const van = {
        id: crypto.randomUUID(),
        plate: check.plate,
        driverId: check.driverId,
        route: check.route,
        status: 'arrived',
        statusDate: null,
        boarded: 0,
        activeTripId: null,
        lastLocation: null,
        createdAt: new Date().toISOString()
    };
    d.vans.push(van);
    db.save();
    res.status(201).json({ van: V.shapeVan(d, van) });
});

function vanActionReply(req, res, van, action) {
    const result = V.applyAction(van, action, req.body);
    if (result.error) return res.status(409).json({ error: result.error });
    db.save();
    res.json({ van: V.shapeVan(db.read(), van) });
}

router.post('/vans/:id/:action', adminOnly, function (req, res) {
    const d = db.read();
    const van = d.vans.find(function (v) { return v.id === req.params.id; });
    if (!van) return res.status(404).json({ error: 'Van not found.' });
    if (['in', 'out', 'end'].indexOf(req.params.action) === -1) return res.status(404).json({ error: 'Unknown action.' });
    vanActionReply(req, res, van, req.params.action);
});

router.put('/vans/:id/passengers', adminOnly, function (req, res) {
    const d = db.read();
    const van = d.vans.find(function (v) { return v.id === req.params.id; });
    if (!van) return res.status(404).json({ error: 'Van not found.' });
    vanActionReply(req, res, van, 'passengers');
});

router.get('/trips', adminOnly, function (req, res) {
    res.json({ trips: V.tripRows(db.read(), { from: req.query.from, to: req.query.to }) });
});

router.get('/trips/export', adminOnly, function (req, res) {
    const rows = V.tripRows(db.read(), { from: req.query.from, to: req.query.to });
    const name = 'vanit-report-' + (req.query.from || 'all') + '-to-' + (req.query.to || 'all') + '.csv';
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="' + name + '"');
    res.send(V.toCsv(rows));
});

// ---------------------------------------------------------------- passenger board (public)

router.get('/board', function (req, res) {
    const d = db.read();
    const now = Date.now();
    const vans = d.vans
        .map(function (v) { return V.shapeVan(d, v, now); })
        .filter(function (v) { return v.status === 'in' || v.status === 'out'; })
        .map(function (v) {
            return {
                plate: v.plate,
                route: v.route,
                routeName: v.routeName,
                status: v.status,
                boarded: v.boarded,
                capacity: v.capacity,
                // Location is only shared for departed vans, so the ETA can be worked out
                location: v.status === 'out' ? v.location : null
            };
        });
    res.json({ vans: vans });
});

// ---------------------------------------------------------------- driver (own van)

function ownVan(req, res, next) {
    const van = db.read().vans.find(function (v) { return v.driverId === req.user.id; });
    if (!van) return res.status(404).json({ error: 'No van is assigned to this account yet. Ask the admin.' });
    req.van = van;
    next();
}

router.get('/driver/van', driverOnly, ownVan, function (req, res) {
    res.json({ van: V.shapeVan(db.read(), req.van) });
});

router.post('/driver/van/:action', driverOnly, ownVan, function (req, res) {
    if (['in', 'out', 'end'].indexOf(req.params.action) === -1) return res.status(404).json({ error: 'Unknown action.' });
    vanActionReply(req, res, req.van, req.params.action);
});

router.put('/driver/van/passengers', driverOnly, ownVan, function (req, res) {
    vanActionReply(req, res, req.van, 'passengers');
});

// GPS point from the driver's phone while GPS sharing is ON
router.post('/driver/location', driverOnly, ownVan, function (req, res) {
    const lat = Number((req.body || {}).lat);
    const lng = Number((req.body || {}).lng);
    if (!isFinite(lat) || !isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) {
        return res.status(400).json({ error: 'Invalid location.' });
    }
    req.van.lastLocation = { lat: lat, lng: lng, ts: Date.now() };
    db.save();
    res.json({ ok: true });
});

// GPS sharing turned OFF
router.delete('/driver/location', driverOnly, ownVan, function (req, res) {
    req.van.lastLocation = null;
    db.save();
    res.json({ ok: true });
});

router.get('/driver/trips', driverOnly, ownVan, function (req, res) {
    const rows = V.tripRows(db.read(), { from: req.query.from, to: req.query.to, vanId: req.van.id });
    res.json({ trips: rows });
});

module.exports = router;
