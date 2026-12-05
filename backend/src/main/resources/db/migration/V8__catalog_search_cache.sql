CREATE EXTENSION IF NOT EXISTS pg_trgm;

ALTER TABLE catalog_movies ADD COLUMN search_document tsvector
    GENERATED ALWAYS AS (to_tsvector('simple', title || ' ' || synopsis)) STORED;
CREATE INDEX catalog_movies_search_fts ON catalog_movies USING GIN(search_document) WHERE published;
CREATE INDEX catalog_movies_search_trgm ON catalog_movies USING GIN(title gin_trgm_ops) WHERE published;
