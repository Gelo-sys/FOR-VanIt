// Creates the built-in admin login the first time the server starts.
// Username: admin123   Password: admin123  (or the ADMIN_PASSWORD environment variable if you set it)
// Change the password after your first login, or set ADMIN_PASSWORD before the first start.

const crypto = require('crypto');
const db = require('./db');
const sec = require('./security');

async function ensureAdmin() {
    const username = 'admin123';
    const existing = await db.query('SELECT 1 FROM users WHERE username_lower = $1', [username]);
    if (existing.rows.length) return;
    await db.query(
        `INSERT INTO users (id, username, username_lower, password_hash, role, first_name, last_name)
         VALUES ($1, $2, $2, $3, 'admin', 'System', 'Admin')
         ON CONFLICT (username_lower) DO NOTHING`,
        [crypto.randomUUID(), username, sec.hashPassword(process.env.ADMIN_PASSWORD || 'admin123')]);
}

module.exports = { ensureAdmin };
