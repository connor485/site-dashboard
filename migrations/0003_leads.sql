CREATE TABLE leads (
  id TEXT PRIMARY KEY, site TEXT NOT NULL, created_at INTEGER NOT NULL,
  name TEXT NOT NULL, email TEXT NOT NULL, company TEXT NOT NULL DEFAULT '',
  body TEXT NOT NULL, emailed INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX leads_recent ON leads (created_at DESC);
