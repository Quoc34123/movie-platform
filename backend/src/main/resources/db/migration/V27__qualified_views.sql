-- Only future authorized checkpoints can create qualified views; no history backfill.
ALTER TABLE activity_watch_progress
    ADD COLUMN view_position_seconds DOUBLE PRECISION NOT NULL DEFAULT 0,
    ADD COLUMN view_observed_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
    ADD COLUMN view_seconds DOUBLE PRECISION NOT NULL DEFAULT 0 CHECK (view_seconds BETWEEN 0 AND 30),
    ADD COLUMN view_day DATE NOT NULL DEFAULT (clock_timestamp() AT TIME ZONE 'UTC')::date,
    ADD COLUMN view_recorded BOOLEAN NOT NULL DEFAULT false;

CREATE TABLE activity_qualified_views (
    profile_id UUID NOT NULL,
    title_id UUID NOT NULL,
    view_day DATE NOT NULL,
    PRIMARY KEY (profile_id,title_id,view_day)
);
CREATE INDEX activity_views_by_day ON activity_qualified_views(view_day,title_id);
CREATE INDEX activity_views_by_title ON activity_qualified_views(title_id);
