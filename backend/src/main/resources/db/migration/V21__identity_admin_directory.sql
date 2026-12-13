-- Supports bounded administrator directory keyset reads without changing existing migrations.
CREATE INDEX identity_accounts_directory_idx ON identity_accounts (created_at DESC, id DESC);
