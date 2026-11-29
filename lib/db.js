// The JSON file database. The whole database lives in data/db.json.
// It is read once at start-up and written back (atomically) after every change.

const fs = require('fs');
const path = require('path');

const FILE = path.join(__dirname, '..', 'data', 'db.json');
const COLLECTIONS = ['users', 'vans', 'trips', 'sessions'];
let state = null;

function read() {
    if (state) return state;
    try {
        state = JSON.parse(fs.readFileSync(FILE, 'utf8'));
    } catch (err) {
        if (err.code !== 'ENOENT') throw err;
        state = {};
    }
    COLLECTIONS.forEach(function (name) {
        if (!Array.isArray(state[name])) state[name] = [];
    });
    return state;
}

function save() {
    fs.mkdirSync(path.dirname(FILE), { recursive: true });
    const tmp = FILE + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(read(), null, 2) + '\n');
    fs.renameSync(tmp, FILE);
}

module.exports = { read, save };
