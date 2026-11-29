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

function displayName(user) {
    return user ? user.firstName + ' ' + user.lastName : null;
}

// What the front end gets for a van
function shapeVan(d, van, now) {
    now = now || Date.now();
    const today = U.todayKey();
    const driver = d.users.find(function (u) { return u.id === van.driverId; });
    const trip = van.activeTripId ? d.trips.find(function (t) { return t.id === van.activeTripId; }) : null;
    const fresh = van.lastLocation && now - van.lastLocation.ts <= FRESH_MS ? van.lastLocation : null;
    return {
        id: van.id,
        plate: van.plate,
        route: van.route || null,
        routeName: ROUTES[van.route] || null,
        driverId: van.driverId || null,
        driverName: displayName(driver),
        status: U.effectiveStatus(van, today),
        boarded: U.effectiveBoarded(van, today),
        capacity: CAPACITY,
        location: fresh,
        trip: trip ? { inAt: trip.inAt, outAt: trip.outAt } : null
    };
}

// Applies one action to a van. Returns { error } or {}. Caller saves the database.
function applyAction(van, action, body) {
    body = body || {};
    const d = db.read();
    const today = U.todayKey();
    const now = new Date().toISOString();
    const status = U.effectiveStatus(van, today);
    const trip = van.activeTripId ? d.trips.find(function (t) { return t.id === van.activeTripId; }) : null;

    if (action === 'in') {
        if (status !== 'arrived' && status !== 'ended') return { error: 'The van is already IN. Set it OUT first.' };
        const route = body.route || van.route;
        if (!ROUTES[route]) return { error: 'Choose a valid route.' };
        van.route = route;
        van.status = 'in';
        van.statusDate = today;
        van.boarded = 0;
        const newTrip = {
            id: crypto.randomUUID(), vanId: van.id, plate: van.plate, route: route,
            date: today, inAt: now, outAt: null, endedAt: null, status: 'open'
        };
        d.trips.push(newTrip);
        van.activeTripId = newTrip.id;
        return {};
    }

    if (action === 'out') {
        if (status !== 'in') return { error: 'The van must be IN before it can be set OUT.' };
        van.status = 'out';
        van.statusDate = today;
        if (trip) { trip.outAt = now; trip.status = 'departed'; }
        return {};
    }

    if (action === 'end') {
        if (status !== 'out') return { error: 'The van must be OUT before the trip can end.' };
        van.status = 'ended';
        van.statusDate = today;
        if (trip) { trip.endedAt = now; trip.status = 'completed'; }
        van.activeTripId = null;
        van.lastLocation = null;   // GPS sharing ends with the trip
        return {};
    }

    if (action === 'passengers') {
        if (status !== 'in') return { error: 'Passengers can only be counted while the van is IN.' };
        const count = Number(body.count);
        if (!Number.isInteger(count) || count < 0 || count > CAPACITY) {
            return { error: 'The passenger count must be between 0 and ' + CAPACITY + '.' };
        }
        van.boarded = count;
        return {};
    }

    return { error: 'Unknown action.' };
}

// Checks plate / route / driver before a van is saved.
function validateVan(d, body) {
    const plate = U.normalizePlate(body.plate);
    if (!plate) return { error: 'Plate number is required.' };
    if (!/^[A-Z0-9][A-Z0-9 -]{1,10}$/.test(plate)) {
        return { error: 'Plate number can only use letters, numbers, spaces and dashes.' };
    }
    if (d.vans.some(function (v) { return v.plate === plate; })) {
        return { error: 'That plate number is already registered.' };
    }
    const route = body.route ? String(body.route) : null;
    if (route && !ROUTES[route]) return { error: 'Choose a valid route.' };
    const driverId = body.driverId ? String(body.driverId) : null;
    if (driverId) {
        const driver = d.users.find(function (u) { return u.id === driverId && u.role === 'driver'; });
        if (!driver) return { error: 'The selected driver account does not exist.' };
        if (d.vans.some(function (v) { return v.driverId === driverId; })) {
            return { error: 'That driver already has a van assigned.' };
        }
    }
    return { plate: plate, route: route, driverId: driverId };
}

// Completed or departed trips, newest first. Optional date range and van filter.
function tripRows(d, filter) {
    filter = filter || {};
    return d.trips
        .filter(function (t) {
            return t.outAt &&
                (!filter.from || t.date >= filter.from) &&
                (!filter.to || t.date <= filter.to) &&
                (!filter.vanId || t.vanId === filter.vanId);
        })
        .sort(function (a, b) { return a.inAt < b.inAt ? 1 : -1; })
        .map(function (t) {
            return {
                id: t.id,
                plate: t.plate,
                route: t.route,
                routeName: ROUTES[t.route] || t.route,
                date: t.date,
                inAt: t.inAt,
                outAt: t.outAt,
                durationMinutes: U.minutesBetween(t.inAt, t.outAt),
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

module.exports = { shapeVan, applyAction, validateVan, tripRows, toCsv };
