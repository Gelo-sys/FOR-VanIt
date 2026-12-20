# VanIt

Vanpool dispatch for Central Mall Olivarez. Passengers see the vans, drivers set their
trip status and share GPS, and admins register vans and read the reports.

## Run it

Needs Node.js 18 or newer and a PostgreSQL database (a free one from [Neon](https://neon.tech) or [Supabase](https://supabase.com) works well).

1. Copy `.env.example` to `.env` and put your database connection string in `DATABASE_URL`.
2. Then:

```
npm install
npm start
```

Open [http://localhost:2422](http://localhost:2422)

The tables and the admin account are created automatically the first time the server starts.

The Google map needs a key in `config.js` (copy `config.example.js`). Without it the live map pages show a message instead of the map.

## Deploy on Render

Create a Web Service from this repo (build command `npm install`, start command `npm start`), then add these under **Environment**:

| Variable | Value |
| -------- | ----- |
| `DATABASE_URL` | the connection string from Neon / Supabase |
| `ADMIN_PASSWORD` | (optional) the password for the first admin account |

Never commit the connection string. Render's free web service has no permanent disk, which is why the data lives in a cloud database.

## Admin login

| Username | Password |
| -------- | -------- |
| admin123 | admin123 (or the value of `ADMIN_PASSWORD` if it was set before the first start) |

Change this password before real use. The account is created the first time the server starts.

## The database

PostgreSQL, with four tables: `users` (admins and drivers), `vans`, `trips` and `sessions`. The layout is in `lib/schema.sql` and is applied automatically on start.

- **Move old data in:** if you have a `data/db.json` from the old version, run `npm run migrate:json` once (it needs `DATABASE_URL`). It is safe to run twice. Login sessions are not copied, so everyone logs in again.
- **Start empty:** drop the four tables (or the whole database) and restart the server. The admin login is recreated.
- **Local Postgres without SSL:** set `DATABASE_SSL=false` in `.env`.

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
