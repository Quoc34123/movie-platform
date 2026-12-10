CREATE TABLE activity_watch_progress (
    profile_id UUID NOT NULL,
    movie_id UUID NOT NULL,
    asset_id UUID NOT NULL,
    manifest_key TEXT NOT NULL,
    session_id UUID NOT NULL,
    write_epoch UUID NOT NULL,
    last_sequence BIGINT NOT NULL DEFAULT 0 CHECK (last_sequence BETWEEN 0 AND 2147483647),
    position_seconds DOUBLE PRECISION NOT NULL DEFAULT 0,
    duration_seconds DOUBLE PRECISION NOT NULL DEFAULT 0,
    completed BOOLEAN NOT NULL DEFAULT FALSE,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
    PRIMARY KEY (profile_id,movie_id),
    CHECK (position_seconds >= 0 AND duration_seconds BETWEEN 0 AND 86400 AND position_seconds <= duration_seconds)
);
CREATE INDEX activity_continue_watching ON activity_watch_progress(profile_id,updated_at DESC,movie_id DESC)
    WHERE NOT completed AND position_seconds > 0;
