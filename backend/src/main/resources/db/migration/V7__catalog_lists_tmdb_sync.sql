ALTER TABLE catalog_movies ADD COLUMN sync_generation BIGINT NOT NULL DEFAULT 0 CHECK (sync_generation >= 0);

CREATE TABLE catalog_lists (
    id UUID PRIMARY KEY,
    slug VARCHAR(80) NOT NULL CHECK (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
    name VARCHAR(120) NOT NULL CHECK (name = btrim(name) AND name <> ''),
    description VARCHAR(1000),
    published BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE UNIQUE INDEX catalog_lists_slug_unique ON catalog_lists (lower(slug));
CREATE INDEX catalog_lists_public_keyset ON catalog_lists (created_at DESC, id DESC) WHERE published;
CREATE INDEX catalog_lists_admin_keyset ON catalog_lists (created_at DESC, id DESC);

CREATE TABLE catalog_list_movies (
    list_id UUID NOT NULL REFERENCES catalog_lists(id) ON DELETE CASCADE,
    movie_id UUID NOT NULL REFERENCES catalog_movies(id) ON DELETE CASCADE,
    position INTEGER NOT NULL CHECK (position > 0),
    PRIMARY KEY (list_id, movie_id),
    UNIQUE (list_id, position)
);
CREATE INDEX catalog_list_movies_movie_idx ON catalog_list_movies (movie_id);
