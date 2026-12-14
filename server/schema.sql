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
