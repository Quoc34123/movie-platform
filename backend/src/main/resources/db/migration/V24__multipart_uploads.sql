ALTER TABLE media_assets ALTER COLUMN expires_at SET DEFAULT (CURRENT_TIMESTAMP + INTERVAL '60 minutes');
ALTER TABLE media_assets ADD COLUMN multipart_upload_id TEXT;
ALTER TABLE media_assets ADD COLUMN source_fingerprint CHAR(64);
