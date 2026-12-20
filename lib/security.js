// Passwords (scrypt, built into Node, no extra packages) and login sessions.

const crypto = require('crypto');
const db = require('./db');

const HOUR = 60 * 60 * 1000;

function hashPassword(password) {
    const salt = crypto.randomBytes(16).toString('hex');
    const hash = crypto.scryptSync(password, salt, 64).toString('hex');
    return 'scrypt$' + salt + '$' + hash;
}

function verifyPassword(password, stored) {
    const parts = String(stored || '').split('$');
    if (parts.length !== 3 || parts[0] !== 'scrypt') return false;
    const expected = Buffer.from(parts[2], 'hex');
    const actual = crypto.scryptSync(String(password), parts[1], 64);
    return expected.length === actual.length && crypto.timingSafeEqual(expected, actual);
}

// "Remember me" keeps the login for 30 days, otherwise 12 hours.
async function createSession(userId, remember) {
    const token = crypto.randomBytes(32).toString('hex');
    const ttl = remember ? 30 * 24 * HOUR : 12 * HOUR;
    await db.query('DELETE FROM sessions WHERE expires_at <= now()');   // drop expired logins
    await db.query('INSERT INTO sessions (token, user_id, expires_at) VALUES ($1, $2, $3)',
        [token, userId, new Date(Date.now() + ttl)]);
    return token;
}

async function deleteSession(token) {
    await db.query('DELETE FROM sessions WHERE token = $1', [token]);
}

// What the browser is allowed to see about a user (never the password hash)
function publicUser(user) {
    return {
        id: user.id,
        username: user.username,
        role: user.role,
        firstName: user.firstName,
        lastName: user.lastName,
        middleName: user.middleName || '',
        suffix: user.suffix || '',
        fullName: user.firstName + ' ' + user.lastName
    };
}

// Route guard: requireAuth() = any logged-in user, requireAuth('admin') = admins only
function requireAuth() {
    const roles = Array.prototype.slice.call(arguments);
    return async function (req, res, next) {
        try {
            const header = req.headers.authorization || '';
            const token = header.indexOf('Bearer ') === 0 ? header.slice(7) : '';
            let user = null;
            if (token) {
                const found = await db.query(
                    `SELECT u.* FROM sessions s JOIN users u ON u.id = s.user_id
                     WHERE s.token = $1 AND s.expires_at > now()`, [token]);
                user = found.rows[0] ? db.mapUser(found.rows[0]) : null;
            }
            if (!user) return res.status(401).json({ error: 'Please log in again.' });
            if (roles.length && roles.indexOf(user.role) === -1) {
                return res.status(403).json({ error: 'This page is not available for your account.' });
            }
            req.user = publicUser(user);
            req.token = token;
            next();
        } catch (err) {
            next(err);
        }
    };
}

module.exports = {
    hashPassword, verifyPassword, createSession, deleteSession, publicUser, requireAuth
};
