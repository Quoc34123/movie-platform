CREATE TABLE platform_jobs (
    id UUID PRIMARY KEY,
    type VARCHAR(100) NOT NULL,
    payload JSONB NOT NULL,
    deduplication_key VARCHAR(200) NOT NULL,
    status VARCHAR(16) NOT NULL DEFAULT 'queued'
        CHECK (status IN ('queued', 'processing', 'succeeded', 'failed')),
    attempts INTEGER NOT NULL DEFAULT 0 CHECK (attempts >= 0),
    max_attempts INTEGER NOT NULL DEFAULT 3 CHECK (max_attempts > 0),
    available_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    lease_until TIMESTAMPTZ,
    claim_token UUID,
    last_error VARCHAR(255),
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    completed_at TIMESTAMPTZ,
    UNIQUE (type, deduplication_key),
    CHECK ((status = 'processing' AND lease_until IS NOT NULL AND claim_token IS NOT NULL)
        OR (status <> 'processing' AND lease_until IS NULL AND claim_token IS NULL))
);

CREATE INDEX platform_jobs_queued_idx ON platform_jobs (available_at, created_at, id)
    WHERE status = 'queued';
CREATE INDEX platform_jobs_leased_idx ON platform_jobs (lease_until)
    WHERE status = 'processing';
