-- Real visits now count only the United States. Reloads the full history so past days follow the same rule.
UPDATE sync SET ok_at = NULL;
