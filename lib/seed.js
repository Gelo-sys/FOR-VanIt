// Creates the built-in admin login the first time the server starts.
// Username: admin123   Password: admin123

const crypto = require('crypto');
const db = require('./db');
const sec = require('./security');

function ensureAdmin() {
    const d = db.read();
    const username = 'admin123';
    if (!d.users.some(function (u) { return u.usernameLower === username; })) {
        d.users.push({
            id: crypto.randomUUID(),
            username: username,
            usernameLower: username,
            passwordHash: sec.hashPassword('admin123'),
            role: 'admin',
            firstName: 'System',
            lastName: 'Admin',
            middleName: '',
            suffix: '',
            createdAt: new Date().toISOString()
        });
    }
    db.save();
}

module.exports = { ensureAdmin };
