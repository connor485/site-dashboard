-- What Google actually said each time an update failed.
CREATE TABLE sync_errors (site TEXT NOT NULL, at INTEGER NOT NULL, detail TEXT NOT NULL);
