ALTER TABLE billing_accounts
    ADD COLUMN deletion_requested BOOLEAN NOT NULL DEFAULT FALSE,
    ADD COLUMN provider_closed_at TIMESTAMPTZ,
    ADD COLUMN checkout_reserved_at TIMESTAMPTZ;

-- Legacy missing provider IDs are ambiguous, never evidence that a checkout was not created.
UPDATE billing_accounts SET checkout_reserved_at=updated_at;
ALTER TABLE billing_accounts ALTER COLUMN checkout_reserved_at SET NOT NULL;
ALTER TABLE billing_accounts ALTER COLUMN checkout_reserved_at SET DEFAULT CURRENT_TIMESTAMP;
ALTER TABLE billing_accounts ADD CONSTRAINT billing_closed_requires_deletion
    CHECK (provider_closed_at IS NULL OR deletion_requested);
