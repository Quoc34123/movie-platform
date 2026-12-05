CREATE TABLE media_assets (
    id UUID PRIMARY KEY,
    movie_id UUID NOT NULL,
    created_by UUID NOT NULL,
    state VARCHAR(20) NOT NULL DEFAULT 'pending_upload'
        CHECK (state IN ('pending_upload','uploaded','processing','ready','failed','abandoned')),
    expected_bytes BIGINT NOT NULL CHECK (expected_bytes BETWEEN 1 AND 1073741824),
    content_type VARCHAR(80) NOT NULL CHECK (content_type = 'video/mp4'),
    object_key VARCHAR(200) NOT NULL UNIQUE,
    verified_etag VARCHAR(200),
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    expires_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP + INTERVAL '10 minutes',
    uploaded_at TIMESTAMPTZ,
    cleanup_retry_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    cleanup_completed_at TIMESTAMPTZ,
    CHECK (state NOT IN ('uploaded','processing','ready') OR (verified_etag IS NOT NULL AND uploaded_at IS NOT NULL))
);
CREATE INDEX media_assets_movie ON media_assets(movie_id);
CREATE INDEX media_assets_pending_cleanup ON media_assets(created_at,id) WHERE state='pending_upload';
CREATE INDEX media_assets_retry_cleanup ON media_assets(cleanup_retry_at,id) WHERE state='abandoned';
