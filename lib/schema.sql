CREATE TABLE IF NOT EXISTS users (
    id             UUID PRIMARY KEY,
    username       TEXT NOT NULL,
    username_lower TEXT NOT NULL,
    password_hash  TEXT NOT NULL,
    role           TEXT NOT NULL CHECK (role IN ('admin', 'driver')),
    first_name     TEXT NOT NULL,
    last_name      TEXT NOT NULL,
    middle_name    TEXT NOT NULL DEFAULT '',
    suffix         TEXT NOT NULL DEFAULT '',
    created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT users_username_lower_key UNIQUE (username_lower)
);

CREATE TABLE IF NOT EXISTS vans (
    id             UUID PRIMARY KEY,
    plate          TEXT NOT NULL,
    driver_id      UUID REFERENCES users(id) ON DELETE SET NULL,
    route          TEXT,
    status         TEXT NOT NULL DEFAULT 'arrived'
                   CHECK (status IN ('arrived', 'in', 'out', 'ended')),
    status_date    DATE,                       -- the day the status was set (Manila time)
    boarded        INT NOT NULL DEFAULT 0,
    active_trip_id UUID,                       -- foreign key added below (trips doesn't exist yet)
    last_lat       DOUBLE PRECISION,           -- latest GPS point from the driver
    last_lng       DOUBLE PRECISION,
    last_ts        BIGINT,                     -- when that point was received (ms since 1970)
    created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT vans_plate_key     UNIQUE (plate),
    CONSTRAINT vans_driver_id_key UNIQUE (driver_id)   -- one van per driver (NULLs are allowed many times)
);

CREATE TABLE IF NOT EXISTS trips (
    id        UUID PRIMARY KEY,
    van_id    UUID NOT NULL REFERENCES vans(id) ON DELETE CASCADE,
    plate     TEXT NOT NULL,                   -- copied at trip start so reports keep the old plate
    route     TEXT NOT NULL,
    trip_date DATE NOT NULL,
    in_at     TIMESTAMPTZ NOT NULL,
    out_at    TIMESTAMPTZ,
    ended_at  TIMESTAMPTZ,
    status    TEXT NOT NULL DEFAULT 'open'
              CHECK (status IN ('open', 'departed', 'completed'))
);

CREATE TABLE IF NOT EXISTS sessions (
    token      TEXT PRIMARY KEY,
    user_id    UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    expires_at TIMESTAMPTZ NOT NULL
);

DO $$
BEGIN
    ALTER TABLE vans ADD CONSTRAINT vans_active_trip_fk
        FOREIGN KEY (active_trip_id) REFERENCES trips(id) ON DELETE SET NULL;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

CREATE INDEX IF NOT EXISTS trips_van_id_idx    ON trips (van_id);
CREATE INDEX IF NOT EXISTS trips_trip_date_idx ON trips (trip_date);
CREATE INDEX IF NOT EXISTS sessions_expires_idx ON sessions (expires_at);
