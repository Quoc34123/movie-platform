CREATE TABLE playback_sessions (
    id UUID PRIMARY KEY,
    account_id UUID NOT NULL,
    identity_session_id UUID NOT NULL,
    profile_id UUID NOT NULL,
    movie_id UUID NOT NULL,
    asset_id UUID NOT NULL,
    expires_at TIMESTAMPTZ NOT NULL,
    closed BOOLEAN NOT NULL DEFAULT FALSE,
    UNIQUE (account_id, identity_session_id)
);
CREATE INDEX playback_account_active ON playback_sessions(account_id, expires_at) WHERE NOT closed;
CREATE INDEX playback_profile ON playback_sessions(profile_id);
