ALTER TABLE media_assets ADD COLUMN file_name VARCHAR(255);
CREATE INDEX media_assets_library_order ON media_assets(created_at DESC,id DESC);
