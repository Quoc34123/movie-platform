CREATE EXTENSION IF NOT EXISTS pg_trgm;

ALTER TABLE catalog_movies ADD COLUMN search_document tsvector
    GENERATED ALWAYS AS (to_tsvector('simple', title || ' ' || synopsis)) STORED;
CREATE INDEX catalog_movies_search_fts ON catalog_movies USING GIN(search_document) WHERE published;
CREATE INDEX catalog_movies_search_trgm ON catalog_movies USING GIN(title gin_trgm_ops) WHERE published;

CREATE TABLE catalog_cache_state (
    id SMALLINT PRIMARY KEY CHECK (id = 1),
    revision BIGINT NOT NULL DEFAULT 0 CHECK (revision >= 0)
);
INSERT INTO catalog_cache_state(id) VALUES (1);

CREATE FUNCTION catalog_advance_cache_revision() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    UPDATE catalog_cache_state SET revision = revision + 1 WHERE id = 1;
    RETURN NULL;
END;
$$;

-- Acquire the shared revision lock before domain row locks to prevent lock-order cycles.
CREATE TRIGGER catalog_movies_cache_revision BEFORE INSERT OR UPDATE OR DELETE OR TRUNCATE ON catalog_movies
    FOR EACH STATEMENT EXECUTE FUNCTION catalog_advance_cache_revision();
CREATE TRIGGER catalog_genres_cache_revision BEFORE INSERT OR UPDATE OR DELETE OR TRUNCATE ON catalog_genres
    FOR EACH STATEMENT EXECUTE FUNCTION catalog_advance_cache_revision();
CREATE TRIGGER catalog_movie_genres_cache_revision BEFORE INSERT OR UPDATE OR DELETE OR TRUNCATE ON catalog_movie_genres
    FOR EACH STATEMENT EXECUTE FUNCTION catalog_advance_cache_revision();
CREATE TRIGGER catalog_lists_cache_revision BEFORE INSERT OR UPDATE OR DELETE OR TRUNCATE ON catalog_lists
    FOR EACH STATEMENT EXECUTE FUNCTION catalog_advance_cache_revision();
CREATE TRIGGER catalog_list_movies_cache_revision BEFORE INSERT OR UPDATE OR DELETE OR TRUNCATE ON catalog_list_movies
    FOR EACH STATEMENT EXECUTE FUNCTION catalog_advance_cache_revision();
