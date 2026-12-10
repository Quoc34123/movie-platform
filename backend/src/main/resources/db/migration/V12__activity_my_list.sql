CREATE TABLE activity_my_list (
    profile_id UUID NOT NULL,
    movie_id UUID NOT NULL,
    saved_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (profile_id, movie_id)
);
CREATE INDEX activity_my_list_keyset ON activity_my_list(profile_id, saved_at DESC, movie_id DESC);
