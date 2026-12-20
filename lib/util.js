// Shared helpers for the VanIt backend.

const CAPACITY = 16;            // seats per van
const FRESH_MS = 60 * 1000;     // a GPS point older than this is treated as "not sharing"
const TZ = 'Asia/Manila';       // all "today" logic follows the terminal's local time
const ROUTES = { lipa: 'Lipa', 'san-pablo': 'San Pablo' };

// "2026-11-29" for the current day in Manila
function todayKey(date = new Date()) {
    return date.toLocaleDateString('en-CA', { timeZone: TZ });
}

// Plate numbers are stored in upper case with single spaces: "abc  1234" -> "ABC 1234"
function normalizePlate(value) {
    return String(value || '').trim().toUpperCase().replace(/\s+/g, ' ');
}

// A van's status only counts for the day it was set. A new day starts every van at "arrived".
function effectiveStatus(van, today = todayKey()) {
    return van.statusDate === today ? van.status : 'arrived';
}

function effectiveBoarded(van, today = todayKey()) {
    return van.statusDate === today ? van.boarded : 0;
}

// Ids are UUIDs. Checking first keeps a bad id in a URL from turning into a database error.
function isUuid(value) {
    return typeof value === 'string' &&
        /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
}

// Accepts only a "2026-11-29" style day from a query string, otherwise null.
function dayParam(value) {
    return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : null;
}

function minutesBetween(fromIso, toIso) {
    return Math.round((Date.parse(toIso) - Date.parse(fromIso)) / 60000);
}

function formatTime(iso) {
    return new Date(iso).toLocaleTimeString('en-US', { timeZone: TZ, hour: 'numeric', minute: '2-digit' });
}

module.exports = {
    CAPACITY, FRESH_MS, ROUTES,
    todayKey, normalizePlate, effectiveStatus, effectiveBoarded, isUuid, dayParam, minutesBetween, formatTime
};
