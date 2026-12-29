ALTER TABLE catalog_movies ADD COLUMN content_type VARCHAR(10) NOT NULL DEFAULT 'MOVIE'
    CHECK (content_type IN ('MOVIE','SERIES','EPISODE'));
CREATE TABLE catalog_seasons (
    id UUID PRIMARY KEY,
    series_id UUID NOT NULL REFERENCES catalog_movies(id) ON DELETE RESTRICT,
    number SMALLINT NOT NULL CHECK (number BETWEEN 1 AND 999),
    title VARCHAR(200) NOT NULL,
    UNIQUE(series_id,number), UNIQUE(id,series_id)
);
CREATE TABLE catalog_episodes (
    id UUID PRIMARY KEY REFERENCES catalog_movies(id) ON DELETE CASCADE,
    series_id UUID NOT NULL REFERENCES catalog_movies(id) ON DELETE RESTRICT,
    season_id UUID NOT NULL,
    number SMALLINT NOT NULL CHECK (number BETWEEN 1 AND 999),
    FOREIGN KEY(season_id,series_id) REFERENCES catalog_seasons(id,series_id) ON DELETE RESTRICT,
    UNIQUE(season_id,number)
);
CREATE INDEX catalog_episodes_series ON catalog_episodes(series_id);
CREATE TRIGGER catalog_seasons_cache_revision BEFORE INSERT OR UPDATE OR DELETE OR TRUNCATE ON catalog_seasons
    FOR EACH STATEMENT EXECUTE FUNCTION catalog_advance_cache_revision();
CREATE TRIGGER catalog_episodes_cache_revision BEFORE INSERT OR UPDATE OR DELETE OR TRUNCATE ON catalog_episodes
    FOR EACH STATEMENT EXECUTE FUNCTION catalog_advance_cache_revision();

-- Fence cached DTOs and top-level projections produced before this additive migration.
UPDATE catalog_cache_state SET revision=revision+1 WHERE id=1;
