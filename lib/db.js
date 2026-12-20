// The PostgreSQL database. Set DATABASE_URL (see README) before starting the server.
// This replaces the old JSON file database: nothing is kept in memory or in data/db.json any more.

const fs = require('fs');
const path = require('path');
const { Pool, types } = require('pg');

// DATE columns come back as plain "2026-11-29" strings (not JavaScript Date objects),
// because the app compares days as strings.
types.setTypeParser(1082, function (value) { return value; });
// BIGINT columns (GPS timestamps) come back as numbers.
types.setTypeParser(20, function (value) { return Number(value); });

if (!process.env.DATABASE_URL) {
    console.error('DATABASE_URL is not set. Put your Postgres connection string in the DATABASE_URL environment variable.');
    process.exit(1);
}

// Cloud databases (Neon, Supabase, Render ...) need SSL. Set DATABASE_SSL=false for a local Postgres.
const pool = new Pool({
    connectionString: process.env.DATABASE_URL,
    ssl: process.env.DATABASE_SSL === 'false' ? false : { rejectUnauthorized: false },
    max: 5
});

pool.on('error', function (err) { console.error('Idle database connection error:', err.message); });

// db.query(sql, [params]) -> { rows }
function query(text, params) {
    return pool.query(text, params);
}

// Runs fn(client) inside one transaction. Commits when fn returns, rolls back if it throws.
async function tx(fn) {
    const client = await pool.connect();
    try {
        await client.query('BEGIN');
        const result = await fn(client);
        await client.query('COMMIT');
        return result;
    } catch (err) {
        await client.query('ROLLBACK').catch(function () {});
        throw err;
    } finally {
        client.release();
    }
}

// Creates the tables if they don't exist yet.
async function init() {
    await pool.query(fs.readFileSync(path.join(__dirname, 'schema.sql'), 'utf8'));
}

// ---- row -> object helpers: turn snake_case columns into the camelCase shape the app uses

function iso(value) { return value ? new Date(value).toISOString() : null; }

function mapUser(r) {
    return {
        id: r.id,
        username: r.username,
        usernameLower: r.username_lower,
        passwordHash: r.password_hash,
        role: r.role,
        firstName: r.first_name,
        lastName: r.last_name,
        middleName: r.middle_name,
        suffix: r.suffix,
        createdAt: iso(r.created_at)
    };
}

function mapVan(r) {
    return {
        id: r.id,
        plate: r.plate,
        driverId: r.driver_id,
        route: r.route,
        status: r.status,
        statusDate: r.status_date,
        boarded: r.boarded,
        activeTripId: r.active_trip_id,
        lastLocation: r.last_ts == null ? null : { lat: r.last_lat, lng: r.last_lng, ts: r.last_ts },
        createdAt: iso(r.created_at)
    };
}

module.exports = { query, tx, init, pool, iso, mapUser, mapVan };
