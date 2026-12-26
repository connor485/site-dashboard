CREATE TABLE daily (
  site TEXT NOT NULL, date TEXT NOT NULL,
  users INTEGER NOT NULL DEFAULT 0, sessions INTEGER NOT NULL DEFAULT 0,
  views INTEGER NOT NULL DEFAULT 0, engaged INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (site, date)
);
CREATE TABLE events (
  site TEXT NOT NULL, date TEXT NOT NULL, name TEXT NOT NULL, count INTEGER NOT NULL,
  PRIMARY KEY (site, date, name)
);
CREATE TABLE snapshot (
  site TEXT NOT NULL, days INTEGER NOT NULL, json TEXT NOT NULL,
  PRIMARY KEY (site, days)
);
CREATE TABLE sync (
  site TEXT PRIMARY KEY, state TEXT NOT NULL, message TEXT NOT NULL DEFAULT '',
  tried_at INTEGER NOT NULL, ok_at INTEGER, property_id TEXT, time_zone TEXT
);
