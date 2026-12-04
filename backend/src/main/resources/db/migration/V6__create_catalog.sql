CREATE TABLE catalog_genres (
    id UUID PRIMARY KEY,
    name VARCHAR(60) NOT NULL CHECK (name = btrim(name) AND name <> ''),
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE UNIQUE INDEX catalog_genres_name_unique ON catalog_genres (lower(name));

CREATE TABLE catalog_movies (
    id UUID PRIMARY KEY,
    title VARCHAR(200) NOT NULL CHECK (title = btrim(title) AND title <> ''),
    synopsis VARCHAR(4000) NOT NULL DEFAULT '',
    release_year SMALLINT CHECK (release_year BETWEEN 1888 AND 2100),
    published BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX catalog_movies_public_keyset ON catalog_movies (created_at DESC, id DESC) WHERE published;
CREATE INDEX catalog_movies_admin_keyset ON catalog_movies (created_at DESC, id DESC);

CREATE TABLE catalog_movie_genres (
    movie_id UUID NOT NULL REFERENCES catalog_movies(id) ON DELETE CASCADE,
    genre_id UUID NOT NULL REFERENCES catalog_genres(id) ON DELETE RESTRICT,
    PRIMARY KEY (movie_id, genre_id)
);
CREATE INDEX catalog_movie_genres_genre_idx ON catalog_movie_genres (genre_id);
