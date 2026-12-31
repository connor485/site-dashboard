-- Real visits now leave out Broomfield. Reloads the full history so past days follow the same rule.
UPDATE sync SET ok_at = NULL;
