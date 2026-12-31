CREATE TABLE social_daily (account TEXT NOT NULL, date TEXT NOT NULL, metric TEXT NOT NULL, value REAL NOT NULL, PRIMARY KEY (account, date, metric)) WITHOUT ROWID;
CREATE TABLE social_posts (account TEXT NOT NULL, id TEXT NOT NULL, date TEXT NOT NULL, text TEXT NOT NULL, url TEXT NOT NULL, views INTEGER, engagements INTEGER, PRIMARY KEY (account, id)) WITHOUT ROWID;
CREATE TABLE social_sync (account TEXT PRIMARY KEY, state TEXT NOT NULL, message TEXT NOT NULL, tried_at INTEGER NOT NULL, ok_at INTEGER, note TEXT NOT NULL DEFAULT '');
