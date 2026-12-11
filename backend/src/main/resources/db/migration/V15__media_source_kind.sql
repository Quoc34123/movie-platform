ALTER TABLE media_assets ADD COLUMN kind VARCHAR(16) NOT NULL DEFAULT 'FULL' CHECK (kind IN ('FULL','TRAILER'));
CREATE INDEX media_ready_by_kind ON media_assets(movie_id,kind,created_at DESC,id DESC) WHERE state='ready' AND playable;
