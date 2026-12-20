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

// Express 4 doesn't catch errors from async handlers, so every handler goes through this:
// a failed database call becomes a normal 500 reply instead of a hung request.
function h(fn) {
    return function (req, res, next) {
        Promise.resolve(fn(req, res, next)).catch(next);
    };
}

function clean(value) {
    return String(value == null ? '' : value).trim();
}

const UNIQUE_VIOLATION = '23505';

// ---------------------------------------------------------------- auth

router.post('/auth/login', h(async function (req, res) {
    const body = req.body || {};
    const username = clean(body.username).toLowerCase();
    const found = await db.query('SELECT * FROM users WHERE username_lower = $1', [username]);
    const user = found.rows[0] ? db.mapUser(found.rows[0]) : null;
    if (!user || !sec.verifyPassword(String(body.password || ''), user.passwordHash)) {
        return res.status(401).json({ error: 'Wrong username or password.' });
    }
    if (body.role && user.role !== body.role) {
        return res.status(403).json({ error: 'This is not a ' + body.role + ' account.' });
    }
    const token = await sec.createSession(user.id, !!body.remember);
    res.json({ token: token, user: sec.publicUser(user) });
}));

router.post('/auth/logout', sec.requireAuth(), h(async function (req, res) {
    await sec.deleteSession(req.token);
    res.json({ ok: true });
}));

// ---------------------------------------------------------------- accounts (admin)

router.get('/accounts', adminOnly, h(async function (req, res) {
    const role = typeof req.query.role === 'string' && req.query.role ? req.query.role : null;
    const result = await db.query(
        `SELECT u.*, v.plate AS van_plate
         FROM users u LEFT JOIN vans v ON v.driver_id = u.id
         WHERE $1::text IS NULL OR u.role = $1
         ORDER BY u.created_at, u.username_lower`, [role]);
    const accounts = result.rows.map(function (row) {
        return Object.assign(sec.publicUser(db.mapUser(row)), { vanPlate: row.van_plate || null });
    });
    res.json({ accounts: accounts });
}));

router.post('/accounts', adminOnly, h(async function (req, res) {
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

    try {
        const inserted = await db.query(
            `INSERT INTO users (id, username, username_lower, password_hash, role,
                                first_name, last_name, middle_name, suffix)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) RETURNING *`,
            [crypto.randomUUID(), username, username.toLowerCase(), sec.hashPassword(password), role,
             firstName, lastName, clean(body.middleName), clean(body.suffix)]);
        res.status(201).json({ account: sec.publicUser(db.mapUser(inserted.rows[0])) });
    } catch (err) {
        if (err.code === UNIQUE_VIOLATION) return res.status(409).json({ error: 'That username is already taken.' });
        throw err;
    }
}));

// ---------------------------------------------------------------- vans (admin)

router.get('/vans', adminOnly, h(async function (req, res) {
    res.json({ vans: await V.listVans() });
}));

router.get('/vans/live', adminOnly, h(async function (req, res) {
    const vans = (await V.listVans()).filter(function (v) { return v.location; });
    res.json({ vans: vans });
}));

router.post('/vans', adminOnly, h(async function (req, res) {
    const check = await V.validateVan(req.body || {});
    if (check.error) return res.status(400).json({ error: check.error });
    try {
        res.status(201).json({ van: await V.createVan(check) });
    } catch (err) {
        // Two admins saving the same plate / driver at the same moment
        if (err.code === UNIQUE_VIOLATION) {
            const message = err.constraint === 'vans_driver_id_key'
                ? 'That driver already has a van assigned.'
                : 'That plate number is already registered.';
            return res.status(400).json({ error: message });
        }
        throw err;
    }
}));

async function vanActionReply(res, vanId, action, body) {
    const reply = await V.runAction(vanId, action, body);
    res.status(reply.status).json(reply.body);
}

router.post('/vans/:id/:action', adminOnly, h(async function (req, res) {
    if (['in', 'out', 'end'].indexOf(req.params.action) === -1) return res.status(404).json({ error: 'Unknown action.' });
    await vanActionReply(res, req.params.id, req.params.action, req.body);
}));

router.put('/vans/:id/passengers', adminOnly, h(async function (req, res) {
    await vanActionReply(res, req.params.id, 'passengers', req.body);
}));

router.get('/trips', adminOnly, h(async function (req, res) {
    res.json({ trips: await V.tripRows({ from: req.query.from, to: req.query.to }) });
}));

router.get('/trips/export', adminOnly, h(async function (req, res) {
    const rows = await V.tripRows({ from: req.query.from, to: req.query.to });
    const name = 'vanit-report-' + (U.dayParam(req.query.from) || 'all') + '-to-' + (U.dayParam(req.query.to) || 'all') + '.csv';
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="' + name + '"');
    res.send(V.toCsv(rows));
}));

// ---------------------------------------------------------------- passenger board (public)

router.get('/board', h(async function (req, res) {
    const vans = (await V.listVans())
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
}));

// ---------------------------------------------------------------- driver (own van)

const ownVan = h(async function (req, res, next) {
    const found = await db.query('SELECT id FROM vans WHERE driver_id = $1', [req.user.id]);
    if (!found.rows[0]) return res.status(404).json({ error: 'No van is assigned to this account yet. Ask the admin.' });
    req.vanId = found.rows[0].id;
    next();
});

router.get('/driver/van', driverOnly, ownVan, h(async function (req, res) {
    res.json({ van: await V.getVan(req.vanId) });
}));

router.post('/driver/van/:action', driverOnly, ownVan, h(async function (req, res) {
    if (['in', 'out', 'end'].indexOf(req.params.action) === -1) return res.status(404).json({ error: 'Unknown action.' });
    await vanActionReply(res, req.vanId, req.params.action, req.body);
}));

router.put('/driver/van/passengers', driverOnly, ownVan, h(async function (req, res) {
    await vanActionReply(res, req.vanId, 'passengers', req.body);
}));

// GPS point from the driver's phone while GPS sharing is ON
router.post('/driver/location', driverOnly, ownVan, h(async function (req, res) {
    const lat = Number((req.body || {}).lat);
    const lng = Number((req.body || {}).lng);
    if (!isFinite(lat) || !isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) {
        return res.status(400).json({ error: 'Invalid location.' });
    }
    await db.query('UPDATE vans SET last_lat = $2, last_lng = $3, last_ts = $4 WHERE id = $1',
        [req.vanId, lat, lng, Date.now()]);
    res.json({ ok: true });
}));

// GPS sharing turned OFF
router.delete('/driver/location', driverOnly, ownVan, h(async function (req, res) {
    await db.query('UPDATE vans SET last_lat = NULL, last_lng = NULL, last_ts = NULL WHERE id = $1', [req.vanId]);
    res.json({ ok: true });
}));

router.get('/driver/trips', driverOnly, ownVan, h(async function (req, res) {
    const rows = await V.tripRows({ from: req.query.from, to: req.query.to, vanId: req.vanId });
    res.json({ trips: rows });
}));

module.exports = router;
