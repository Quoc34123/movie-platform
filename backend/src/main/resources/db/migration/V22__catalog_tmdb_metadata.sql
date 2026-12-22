-- Catalog-owned metadata only. Images are public TMDB references, not video assets.
ALTER TABLE catalog_movies
    ADD COLUMN tmdb_id INTEGER UNIQUE CHECK (tmdb_id > 0),
    ADD COLUMN release_date DATE,
    ADD COLUMN runtime_minutes INTEGER CHECK (runtime_minutes > 0),
    ADD COLUMN poster_url VARCHAR(512),
    ADD COLUMN backdrop_url VARCHAR(512),
    ADD COLUMN vote_average DOUBLE PRECISION CHECK (vote_average BETWEEN 0 AND 10);
ALTER TABLE catalog_genres ADD COLUMN tmdb_id INTEGER UNIQUE CHECK (tmdb_id > 0);
