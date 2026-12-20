// One-time import of the old data/db.json into PostgreSQL.
//
//   npm run migrate:json                  (reads data/db.json)
//   npm run migrate:json -- path/to/other.json
//
// Needs DATABASE_URL (same as the server). Safe to run twice: rows that already exist are skipped.
// Login sessions are not copied, so everyone just logs in again.

require('dotenv').config();

const fs = require('fs');
const path = require('path');
const db = require('../lib/db');

async function main() {
    const file = path.resolve(process.argv[2] || path.join(__dirname, '..', 'data', 'db.json'));
    const data = JSON.parse(fs.readFileSync(file, 'utf8'));
    const users = data.users || [];
    const vans = data.vans || [];
    const trips = data.trips || [];

    await db.init();

    const counts = { users: 0, vans: 0, trips: 0, skipped: 0 };

    await db.tx(async function (client) {
        const userIds = new Set(users.map(function (u) { return u.id; }));
        const vanIds = new Set(vans.map(function (v) { return v.id; }));
        const tripIds = new Set(trips.map(function (t) { return t.id; }));

        for (const u of users) {
            const r = await client.query(
                `INSERT INTO users (id, username, username_lower, password_hash, role,
                                    first_name, last_name, middle_name, suffix, created_at)
                 VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) ON CONFLICT DO NOTHING`,
                [u.id, u.username, u.usernameLower || String(u.username).toLowerCase(), u.passwordHash, u.role,
                 u.firstName, u.lastName, u.middleName || '', u.suffix || '', u.createdAt || new Date().toISOString()]);
            counts.users += r.rowCount;
        }

        // Vans go in first without their active trip (trips need the van to exist), linked afterwards
        for (const v of vans) {
            const loc = v.lastLocation;
            const r = await client.query(
                `INSERT INTO vans (id, plate, driver_id, route, status, status_date, boarded,
                                   last_lat, last_lng, last_ts, created_at)
                 VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) ON CONFLICT DO NOTHING`,
                [v.id, v.plate, userIds.has(v.driverId) ? v.driverId : null, v.route || null,
                 v.status || 'arrived', v.statusDate || null, v.boarded || 0,
                 loc ? loc.lat : null, loc ? loc.lng : null, loc ? loc.ts : null,
                 v.createdAt || new Date().toISOString()]);
            counts.vans += r.rowCount;
        }

        for (const t of trips) {
            if (!vanIds.has(t.vanId)) { counts.skipped++; continue; }   // trip of a van that no longer exists
            const r = await client.query(
                `INSERT INTO trips (id, van_id, plate, route, trip_date, in_at, out_at, ended_at, status)
                 VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) ON CONFLICT DO NOTHING`,
                [t.id, t.vanId, t.plate, t.route, t.date, t.inAt, t.outAt || null, t.endedAt || null, t.status || 'open']);
            counts.trips += r.rowCount;
        }

        for (const v of vans) {
            if (v.activeTripId && tripIds.has(v.activeTripId)) {
                await client.query('UPDATE vans SET active_trip_id = $2 WHERE id = $1', [v.id, v.activeTripId]);
            }
        }
    });

    console.log('Imported from ' + file);
    console.log('  users: ' + counts.users + ', vans: ' + counts.vans + ', trips: ' + counts.trips +
                (counts.skipped ? ' (skipped ' + counts.skipped + ' trips with no van)' : ''));
    await db.pool.end();
}

main().catch(function (err) {
    console.error('Migration failed:', err.message);
    process.exit(1);
});
