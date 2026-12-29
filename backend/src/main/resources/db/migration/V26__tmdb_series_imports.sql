-- TMDB movie and TV IDs belong to separate namespaces.
ALTER TABLE catalog_movies DROP CONSTRAINT catalog_movies_tmdb_id_key;
CREATE UNIQUE INDEX catalog_movies_tmdb_source ON catalog_movies(content_type,tmdb_id) WHERE tmdb_id IS NOT NULL;

CREATE TABLE catalog_tmdb_series_imports (
    tmdb_id INTEGER PRIMARY KEY CHECK (tmdb_id > 0),
    job_id UUID NOT NULL UNIQUE,
    series_id UUID REFERENCES catalog_movies(id) ON DELETE SET NULL,
    finished BOOLEAN NOT NULL DEFAULT false,
    season_count INTEGER NOT NULL DEFAULT 0 CHECK (season_count BETWEEN 0 AND 50),
    episode_count INTEGER NOT NULL DEFAULT 0 CHECK (episode_count BETWEEN 0 AND 1000),
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);
