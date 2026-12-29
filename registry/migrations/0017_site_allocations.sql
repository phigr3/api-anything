-- Salted rate-limit prefix of the first uploader. Older sites count toward the global and key limits.
ALTER TABLE sites ADD COLUMN uploader_prefix TEXT;
CREATE INDEX sites_first_uploader ON sites(first_uploader);
CREATE INDEX sites_uploader_prefix ON sites(uploader_prefix);

-- Quarantine old oversize metadata without guessing a shorter URL or changing any seed.
UPDATE versions SET status='review', updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now'), reasons='["site metadata exceeds the shared limit"]'
WHERE status IN ('candidate','live','degraded') AND site IN (
  SELECT name FROM sites WHERE first_uploader <> 'seed' AND
  (length(base_url)>2048 OR length(domain)>253 OR length(description)>500 OR length(notes)>8192)
);
