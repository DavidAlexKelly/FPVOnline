-- FPVOnline leaderboards (Cloudflare D1 / SQLite).
CREATE TABLE IF NOT EXISTS runs (
  id TEXT PRIMARY KEY,              -- replay hash
  board TEXT NOT NULL,              -- course key, e.g. field/meadow-loop
  class TEXT NOT NULL,              -- drone class (preset name)
  physics INTEGER NOT NULL,         -- PHYSICS_VERSION the run was verified with
  pilot TEXT NOT NULL,
  pilot_id TEXT NOT NULL,
  grp TEXT,                         -- friends board code
  total_time REAL NOT NULL,
  best_lap REAL NOT NULL,
  laps TEXT NOT NULL,               -- JSON array of lap times
  created_at INTEGER NOT NULL       -- unix ms
);
CREATE INDEX IF NOT EXISTS runs_board ON runs (board, class, physics, total_time);
CREATE INDEX IF NOT EXISTS runs_pilot ON runs (pilot_id, board, class);

CREATE TABLE IF NOT EXISTS run_data (
  id TEXT PRIMARY KEY,
  replay BLOB NOT NULL
);

CREATE TABLE IF NOT EXISTS rate_limits (
  key TEXT PRIMARY KEY,
  window INTEGER NOT NULL,
  count INTEGER NOT NULL
);

-- Anonymous usage counts: an event name and a daily total, nothing else.
CREATE TABLE IF NOT EXISTS events (
  day TEXT NOT NULL,
  name TEXT NOT NULL,
  count INTEGER NOT NULL,
  PRIMARY KEY (day, name)
);

-- Published tracks. The track JSON lives here; real-world tracks' baked worlds live in R2 (worlds/<id>).
CREATE TABLE IF NOT EXISTS tracks (
  id TEXT PRIMARY KEY,            -- content hash
  name TEXT NOT NULL,
  author TEXT NOT NULL,
  pilot_id TEXT NOT NULL,
  base TEXT NOT NULL,             -- map | flat | real
  gates INTEGER NOT NULL,
  laps INTEGER NOT NULL,
  length REAL NOT NULL,           -- metres per lap (gate to gate)
  thumbnail TEXT,
  origin_lng REAL,
  origin_lat REAL,
  world TEXT,                     -- baked world id (real-world tracks)
  parent TEXT,                    -- the track this was remixed from
  physics INTEGER NOT NULL,
  data TEXT NOT NULL,             -- the track JSON
  created_at INTEGER NOT NULL,
  plays INTEGER NOT NULL DEFAULT 0,
  likes INTEGER NOT NULL DEFAULT 0,
  reports INTEGER NOT NULL DEFAULT 0,
  hidden INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS tracks_listing ON tracks (hidden, base, created_at);

CREATE TABLE IF NOT EXISTS track_likes (
  track_id TEXT NOT NULL,
  pilot_id TEXT NOT NULL,
  PRIMARY KEY (track_id, pilot_id)
);

CREATE TABLE IF NOT EXISTS track_reports (
  track_id TEXT NOT NULL,
  pilot_id TEXT NOT NULL,
  reason TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (track_id, pilot_id)
);
