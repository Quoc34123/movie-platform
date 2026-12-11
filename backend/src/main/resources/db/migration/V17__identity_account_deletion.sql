-- No account FK: this minimal receipt must survive permanent Identity deletion.
CREATE TABLE identity_account_deletions (
    account_id UUID PRIMARY KEY,
    requested_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    completed_at TIMESTAMPTZ
);
