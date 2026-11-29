# VanIt

Vanpool dispatch for Central Mall Olivarez. Passengers see the vans, drivers set their
trip status and share GPS, and admins register vans and read the reports.

## Run it

Needs Node.js 18 or newer.

```
npm install
npm start
```

Open http://localhost:2422

The Google map needs a key in `config.js` (copy `config.example.js`). Without it the
live map pages show a message instead of the map.

## Admin login

| Username | Password |
|----------|----------|
| admin123 | admin123 |

Change this password before real use. The account is created the first time the
server starts, and it lives in `data/db.json`.

## The database

All data is in `data/db.json`: `users` (admins and drivers), `vans`, `trips` and
`sessions`. The server rewrites this file after every change. To make a new empty
database, stop the server, delete the file, and start the server again. The admin login is recreated.

## Van status

Each van has one status per day:

| Status | Shown as | Meaning |
|--------|----------|---------|
| arrived | Waiting | At the terminal, not yet IN. This is the default each day. |
| in | IN | Boarding passengers. A trip starts. |
| out | OUT | Departed. The OUT time is recorded. |
| ended | Trip ended | The trip is completed and recorded. |

## Who does what

- **Admin:** create accounts, register vans, set vans IN, count passengers, see the
  live map, see the boarding list, and export reports as CSV.
- **Driver:** see their own trips, turn GPS sharing on, set the van OUT, count
  passengers, and end the trip.
- **Passenger (no login):** see the waiting and departed vans and their ETA.

## API

All endpoints are under `/api`. Logged-in requests send `Authorization: Bearer <token>`.

- `POST /auth/login`, `POST /auth/logout`, `GET /auth/me`
- `GET|POST /accounts` (admin)
- `GET|POST /vans`, `PUT|DELETE /vans/:id`, `POST /vans/:id/in|out|end`,
  `PUT /vans/:id/passengers`, `GET /vans/live` (admin)
- `GET /trips`, `GET /trips/export` (admin)
- `GET /driver/van`, `POST /driver/van/in|out|end`, `PUT /driver/van/passengers`,
  `POST|DELETE /driver/location`, `GET /driver/trips` (driver)
- `GET /board` (public)
