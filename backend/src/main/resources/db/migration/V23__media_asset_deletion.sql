ALTER TABLE media_assets DROP CONSTRAINT media_assets_state_check;
ALTER TABLE media_assets ADD CONSTRAINT media_assets_state_check
    CHECK (state IN ('pending_upload','uploaded','processing','ready','failed','abandoned','deleting','deleted'));

CREATE INDEX media_assets_deletion_retry ON media_assets(cleanup_retry_at,id)
    WHERE state IN ('deleting','deleted');
