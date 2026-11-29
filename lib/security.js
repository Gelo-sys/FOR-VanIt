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
function createSession(userId, remember) {
    const token = crypto.randomBytes(32).toString('hex');
    const ttl = remember ? 30 * 24 * HOUR : 12 * HOUR;
    db.read().sessions.push({ token, userId, expiresAt: Date.now() + ttl });
    db.save();
    return token;
}

function findSession(token) {
    const d = db.read();
    const now = Date.now();
    const before = d.sessions.length;
    d.sessions = d.sessions.filter(function (s) { return s.expiresAt > now; });   // drop expired logins
    if (d.sessions.length !== before) db.save();
    return d.sessions.find(function (s) { return s.token === token; }) || null;
}

function deleteSession(token) {
    const d = db.read();
    d.sessions = d.sessions.filter(function (s) { return s.token !== token; });
    db.save();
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
    return function (req, res, next) {
        const header = req.headers.authorization || '';
        const token = header.indexOf('Bearer ') === 0 ? header.slice(7) : '';
        const session = token ? findSession(token) : null;
        if (!session) return res.status(401).json({ error: 'Please log in again.' });

        const user = db.read().users.find(function (u) { return u.id === session.userId; });
        if (!user) return res.status(401).json({ error: 'Account not found. Please log in again.' });
        if (roles.length && roles.indexOf(user.role) === -1) {
            return res.status(403).json({ error: 'This page is not available for your account.' });
        }
        req.user = publicUser(user);
        req.token = token;
        next();
    };
}

module.exports = {
    hashPassword, verifyPassword, createSession, deleteSession, publicUser, requireAuth
};
