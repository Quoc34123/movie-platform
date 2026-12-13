ALTER TABLE activity_watch_progress ADD COLUMN continue_hidden BOOLEAN NOT NULL DEFAULT FALSE;
CREATE INDEX activity_history ON activity_watch_progress(profile_id,updated_at DESC,movie_id DESC)
    WHERE position_seconds > 0;
