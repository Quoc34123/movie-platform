CREATE TABLE identity_email_tokens (
    id UUID PRIMARY KEY,
    account_id UUID NOT NULL REFERENCES identity_accounts(id) ON DELETE CASCADE,
    purpose VARCHAR(6) NOT NULL CHECK (purpose IN ('VERIFY', 'RESET')),
    token_hash CHAR(64) NOT NULL UNIQUE CHECK (token_hash ~ '^[a-f0-9]{64}$'),
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    expires_at TIMESTAMPTZ NOT NULL,
    used_at TIMESTAMPTZ
);
CREATE UNIQUE INDEX identity_email_active_idx ON identity_email_tokens (account_id, purpose) WHERE used_at IS NULL;
CREATE TABLE identity_email_deliveries (
    token_id UUID PRIMARY KEY REFERENCES identity_email_tokens(id) ON DELETE CASCADE,
    encrypted_token TEXT,
    completed_at TIMESTAMPTZ,
    CHECK ((completed_at IS NULL AND encrypted_token IS NOT NULL) OR (completed_at IS NOT NULL AND encrypted_token IS NULL))
);
