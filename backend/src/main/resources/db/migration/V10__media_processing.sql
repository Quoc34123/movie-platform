ALTER TABLE media_assets
    ADD COLUMN processing_token UUID,
    ADD COLUMN processing_attempts INTEGER NOT NULL DEFAULT 0 CHECK (processing_attempts BETWEEN 0 AND 3),
    ADD COLUMN processing_lease_until TIMESTAMPTZ,
    ADD COLUMN processing_retry_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    ADD COLUMN playable BOOLEAN NOT NULL DEFAULT FALSE,
    ADD COLUMN manifest_key VARCHAR(250),
    ADD CONSTRAINT media_playable_ready CHECK (playable = (state='ready') AND (NOT playable OR manifest_key IS NOT NULL));
CREATE INDEX media_processing_due ON media_assets(processing_retry_at,id) WHERE state IN ('uploaded','processing');
CREATE TABLE media_processing_attempts (
    token UUID PRIMARY KEY,
    asset_id UUID NOT NULL,
    state VARCHAR(12) NOT NULL CHECK (state IN ('active','published','garbage')),
    lease_until TIMESTAMPTZ NOT NULL,
    cleanup_retry_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    workspace_cleanup_retry_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP+INTERVAL '45 minutes',
    workspace_cleaned_at TIMESTAMPTZ
);
CREATE INDEX media_processing_garbage ON media_processing_attempts(cleanup_retry_at,token) WHERE state='garbage';
