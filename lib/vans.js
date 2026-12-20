// Van rules: the status flow, passenger counts, trip records and report rows.
//
// Status flow for one van, for one day:
//   arrived  (Waiting: at the terminal, not yet set IN; default each day)
//   in       (IN: boarding passengers; a trip starts)
//   out      (OUT: departed; the trip's OUT time is recorded)
//   ended    (Trip ended: the trip is completed and recorded)
// After "ended", a van can be set IN again for its next trip.

const crypto = require('crypto');
const db = require('./db');
const U = require('./util');
const { CAPACITY, FRESH_MS, ROUTES } = U;

// A van joined with its driver's name and its active trip's times
const VAN_SELECT = `
    SELECT v.*,
           u.first_name AS driver_first_name, u.last_name AS driver_last_name,
           t.in_at AS trip_in_at, t.out_at AS trip_out_at
    FROM vans v
    LEFT JOIN users u ON u.id = v.driver_id
    LEFT JOIN trips t ON t.id = v.active_trip_id`;

// What the front end gets for a van (row = one row of VAN_SELECT)
function shapeVan(row, now) {
    now = now || Date.now();
    const van = db.mapVan(row);
    const today = U.todayKey();
    const fresh = van.lastLocation && now - van.lastLocation.ts <= FRESH_MS ? van.lastLocation : null;
    return {
        id: van.id,
        plate: van.plate,
        route: van.route || null,
        routeName: ROUTES[van.route] || null,
        driverId: van.driverId || null,
        driverName: row.driver_first_name ? row.driver_first_name + ' ' + row.driver_last_name : null,
        status: U.effectiveStatus(van, today),
        boarded: U.effectiveBoarded(van, today),
        capacity: CAPACITY,
        location: fresh,
        trip: row.trip_in_at ? { inAt: db.iso(row.trip_in_at), outAt: db.iso(row.trip_out_at) } : null
    };
}

// All vans, sorted by plate
async function listVans(exec) {
    const result = await (exec || db).query(VAN_SELECT + ' ORDER BY v.plate COLLATE "C"');
    const now = Date.now();
    return result.rows.map(function (row) { return shapeVan(row, now); });
}

// One van, or null
async function getVan(id, exec) {
    const result = await (exec || db).query(VAN_SELECT + ' WHERE v.id = $1', [id]);
    return result.rows[0] ? shapeVan(result.rows[0]) : null;
}

// Saves a new van (already checked by validateVan) and returns it as the front end sees it
async function createVan(check) {
    const id = crypto.randomUUID();
    await db.query('INSERT INTO vans (id, plate, driver_id, route) VALUES ($1, $2, $3, $4)',
        [id, check.plate, check.driverId, check.route]);
    return getVan(id);
}

// Applies one action to a van inside the caller's transaction. `van` is the locked van row
// (camelCase, from db.mapVan). Returns { error } or {}.
async function applyAction(client, van, action, body) {
    body = body || {};
    const today = U.todayKey();
    const now = new Date();
    const status = U.effectiveStatus(van, today);

    if (action === 'in') {
        if (status !== 'arrived' && status !== 'ended') return { error: 'The van is already IN. Set it OUT first.' };
        const route = body.route || van.route;
        if (!ROUTES[route]) return { error: 'Choose a valid route.' };
        const tripId = crypto.randomUUID();
        await client.query(
            `INSERT INTO trips (id, van_id, plate, route, trip_date, in_at, status)
             VALUES ($1, $2, $3, $4, $5, $6, 'open')`,
            [tripId, van.id, van.plate, route, today, now]);
        await client.query(
            `UPDATE vans SET route = $2, status = 'in', status_date = $3, boarded = 0, active_trip_id = $4
             WHERE id = $1`,
            [van.id, route, today, tripId]);
        return {};
    }

    if (action === 'out') {
        if (status !== 'in') return { error: 'The van must be IN before it can be set OUT.' };
        await client.query(`UPDATE vans SET status = 'out', status_date = $2 WHERE id = $1`, [van.id, today]);
        if (van.activeTripId) {
            await client.query(`UPDATE trips SET out_at = $2, status = 'departed' WHERE id = $1`, [van.activeTripId, now]);
        }
        return {};
    }

    if (action === 'end') {
        if (status !== 'out') return { error: 'The van must be OUT before the trip can end.' };
        // GPS sharing ends with the trip, so the last location is cleared too
        await client.query(
            `UPDATE vans SET status = 'ended', status_date = $2, active_trip_id = NULL,
                             last_lat = NULL, last_lng = NULL, last_ts = NULL
             WHERE id = $1`, [van.id, today]);
        if (van.activeTripId) {
            await client.query(`UPDATE trips SET ended_at = $2, status = 'completed' WHERE id = $1`, [van.activeTripId, now]);
        }
        return {};
    }

    if (action === 'passengers') {
        if (status !== 'in') return { error: 'Passengers can only be counted while the van is IN.' };
        const count = Number(body.count);
        if (!Number.isInteger(count) || count < 0 || count > CAPACITY) {
            return { error: 'The passenger count must be between 0 and ' + CAPACITY + '.' };
        }
        await client.query('UPDATE vans SET boarded = $2 WHERE id = $1', [van.id, count]);
        return {};
    }

    return { error: 'Unknown action.' };
}

// Runs an action on one van. The van row is locked while it runs, so two taps at the same
// moment can't start two trips. Returns { status, body } ready to send as the HTTP reply.
async function runAction(vanId, action, body) {
    if (!U.isUuid(vanId)) return { status: 404, body: { error: 'Van not found.' } };
    return db.tx(async function (client) {
        const locked = await client.query('SELECT * FROM vans WHERE id = $1 FOR UPDATE', [vanId]);
        if (!locked.rows[0]) return { status: 404, body: { error: 'Van not found.' } };
        const result = await applyAction(client, db.mapVan(locked.rows[0]), action, body);
        if (result.error) return { status: 409, body: { error: result.error } };
        return { status: 200, body: { van: await getVan(vanId, client) } };
    });
}

// Checks plate / route / driver before a van is saved.
async function validateVan(body) {
    const plate = U.normalizePlate(body.plate);
    if (!plate) return { error: 'Plate number is required.' };
    if (!/^[A-Z0-9][A-Z0-9 -]{1,10}$/.test(plate)) {
        return { error: 'Plate number can only use letters, numbers, spaces and dashes.' };
    }
    const samePlate = await db.query('SELECT 1 FROM vans WHERE plate = $1', [plate]);
    if (samePlate.rows.length) return { error: 'That plate number is already registered.' };

    const route = body.route ? String(body.route) : null;
    if (route && !ROUTES[route]) return { error: 'Choose a valid route.' };

    const driverId = body.driverId ? String(body.driverId) : null;
    if (driverId) {
        const driver = U.isUuid(driverId)
            ? await db.query(`SELECT 1 FROM users WHERE id = $1 AND role = 'driver'`, [driverId])
            : { rows: [] };
        if (!driver.rows.length) return { error: 'The selected driver account does not exist.' };
        const taken = await db.query('SELECT 1 FROM vans WHERE driver_id = $1', [driverId]);
        if (taken.rows.length) return { error: 'That driver already has a van assigned.' };
    }
    return { plate: plate, route: route, driverId: driverId };
}

// Completed or departed trips, newest first. Optional date range and van filter.
async function tripRows(filter) {
    filter = filter || {};
    const where = ['out_at IS NOT NULL'];
    const params = [];
    if (U.dayParam(filter.from)) { params.push(filter.from); where.push('trip_date >= $' + params.length); }
    if (U.dayParam(filter.to))   { params.push(filter.to);   where.push('trip_date <= $' + params.length); }
    if (filter.vanId)            { params.push(filter.vanId); where.push('van_id = $' + params.length); }

    const result = await db.query(
        'SELECT id, plate, route, trip_date, in_at, out_at, status FROM trips WHERE ' +
        where.join(' AND ') + ' ORDER BY in_at DESC', params);

    return result.rows.map(function (t) {
        const inAt = db.iso(t.in_at);
        const outAt = db.iso(t.out_at);
        return {
            id: t.id,
            plate: t.plate,
            route: t.route,
            routeName: ROUTES[t.route] || t.route,
            date: t.trip_date,
            inAt: inAt,
            outAt: outAt,
            durationMinutes: U.minutesBetween(inAt, outAt),
            status: t.status
        };
    });
}

function csvCell(value) {
    const text = String(value == null ? '' : value);
    return /[",\n]/.test(text) ? '"' + text.replace(/"/g, '""') + '"' : text;
}

function toCsv(rows) {
    const header = ['Date', 'Plate', 'Route', 'IN', 'OUT', 'Duration (min)', 'Status'];
    const lines = rows.map(function (r) {
        return [r.date, r.plate, r.routeName, U.formatTime(r.inAt), U.formatTime(r.outAt),
                r.durationMinutes, r.status].map(csvCell).join(',');
    });
    return [header.join(',')].concat(lines).join('\n') + '\n';
}

module.exports = { listVans, getVan, createVan, runAction, validateVan, tripRows, toCsv };
