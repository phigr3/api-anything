-- Only the registry issues jobs. A report from before this migration carries no proof.
ALTER TABLE reports ADD COLUMN verified INTEGER NOT NULL DEFAULT 0;
CREATE TABLE verification_jobs (
  hash TEXT NOT NULL REFERENCES versions(hash) ON DELETE CASCADE,
  key TEXT NOT NULL,
  nonce TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  PRIMARY KEY (hash, key)
);
CREATE INDEX verification_expiry ON verification_jobs(expires_at);
CREATE INDEX versions_candidate_replay ON versions (replays, created_at)
  WHERE status = 'candidate' AND reasons IS NULL;

-- Keep pre-existing unreviewed browser operations out of the public catalog.
UPDATE versions SET status='review', updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now'), reasons='["requires the browser or active trigger steps, which a plain replay cannot verify"]'
WHERE status IN ('candidate','live','degraded') AND uploader <> 'seed' AND reasons IS NULL
  AND (json_extract(operation, '$.minTier') > 1 OR json_extract(operation, '$.trigger.softFrom') IS NOT NULL
    OR EXISTS (SELECT 1 FROM json_each(operation, '$.trigger.steps') WHERE json_extract(value, '$.action') <> 'wait'));

-- Old candidates the replay worker cannot check must also reach a maintainer.
UPDATE versions SET status='review', updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now'), reasons='["requires a method the registry cannot replay"]'
WHERE status='candidate' AND uploader <> 'seed' AND reasons IS NULL
  AND upper(json_extract(operation, '$.request.method')) <> 'GET';
UPDATE versions SET status='review', updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now'), reasons='["its clean replay was blocked, not ok"]'
WHERE status='candidate' AND uploader <> 'seed' AND reasons IS NULL
  AND json_extract(evidence, '$.cleanReplay') = 'blocked' AND replay_outcome IS NOT 'ok';
