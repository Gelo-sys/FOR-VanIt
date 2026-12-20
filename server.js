// VanIt server: serves the pages in this folder and the JSON API under /api.
// Start with:  npm install  then  npm start   (needs DATABASE_URL, see README)

require('dotenv').config();   // reads a local .env file if there is one (Render uses real environment variables)

const path = require('path');
const express = require('express');
const api = require('./routes/api');
const db = require('./lib/db');
const { ensureAdmin } = require('./lib/seed');

const PORT = process.env.PORT || 2422;
const app = express();

app.use(express.json({ limit: '100kb' }));
app.use('/api', api);
app.use('/api', function (req, res) { res.status(404).json({ error: 'Not found.' }); });

// Server code and the database file are never served to the browser
app.use(function (req, res, next) {
    if (/^\/(data|lib|routes|scripts|node_modules|\.git)(\/|$)/i.test(req.path) ||
        /^\/(server\.js|package(-lock)?\.json)$/i.test(req.path)) {
        return res.sendStatus(404);
    }
    next();
});

app.use(express.static(path.join(__dirname), { dotfiles: 'deny', extensions: ['html'] }));

app.use(function (err, req, res, next) {
    if (err.type === 'entity.parse.failed') return res.status(400).json({ error: 'Invalid request data.' });
    // Postgres "bad value" errors: invalid text for a date or uuid
    if (['22007', '22008', '22P02'].indexOf(err.code) !== -1) return res.status(400).json({ error: 'Invalid request data.' });
    console.error(err);
    res.status(500).json({ error: 'Something went wrong on the server.' });
});

async function start() {
    await db.init();       // create the tables on first run
    await ensureAdmin();   // create the admin login on first run
    app.listen(PORT, function () {
        console.log('VanIt running on port ' + PORT);
    });
}

start().catch(function (err) {
    console.error('VanIt could not start:', err);
    process.exit(1);
});
