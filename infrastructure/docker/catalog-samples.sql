-- Original fictional metadata for local development. No licensed films or media.
-- Stable IDs and insert-only writes preserve edits on subsequent runs.
BEGIN;
SELECT pg_advisory_xact_lock(72610421);
CREATE TEMP TABLE sample_movies (n integer, title text, year smallint, genre text, story text) ON COMMIT DROP;
INSERT INTO sample_movies VALUES
(1,'The Quiet Signal',2026,'Science Fiction','An observatory engineer receives a transmission carrying a memory nobody else remembers.'),
(2,'After the Rain',2025,'Drama','Two estranged siblings return to their coastal hometown to restore the family cinema.'),
(3,'The Last Light',2026,'Adventure','A lighthouse keeper and a young cartographer follow a disappearing constellation across the sea.'),
(4,'Zero Meridian',2024,'Thriller','A transit investigator discovers that every missing passenger boarded the same midnight train.'),
(5,'Night Passenger',2025,'Mystery','A taxi driver follows a passenger who leaves behind a photograph taken tomorrow.'),
(6,'The Long Return',2023,'Drama','A retired musician travels home with the unfinished score of an old friend.'),
(7,'Beyond the Static',2026,'Science Fiction','A remote radio station becomes the only connection between two versions of the same city.'),
(8,'City of Echoes',2024,'Mystery','An archivist reconstructs a vanished neighborhood through recordings left in abandoned apartments.'),
(9,'Stillwater',2025,'Drama','An apprentice boatbuilder learns to start again while repairing a vessel nobody claims.'),
(10,'A Place Between',2023,'Romance','Two strangers sharing an airport delay begin exchanging letters without revealing their destinations.'),
(11,'The Blue Hour',2026,'Thriller','A night photographer witnesses a meeting that disappears from every camera except hers.'),
(12,'North of Here',2024,'Adventure','Three friends follow a hand-drawn map toward a mountain village that has vanished from modern charts.'),
(13,'Paper Satellites',2025,'Animation','A child builds a paper spacecraft to deliver a letter to the moon.'),
(14,'The Clockwork Garden',2026,'Fantasy','A gardener discovers that the flowers in a forgotten courtyard bloom into moments from the past.'),
(15,'Second Sunrise',2022,'Science Fiction','A research crew wakes to find the sun rising twice and their instruments recording a missing day.'),
(16,'Small Town Orchestra',2024,'Comedy','An unlikely group of neighbors forms an orchestra to save their community hall.'),
(17,'The Glass Harbor',2025,'Mystery','A ferry captain finds an abandoned boat carrying invitations addressed to her former passengers.'),
(18,'Wild Coordinates',2023,'Adventure','A field scientist and a reluctant guide cross an uncharted valley before the seasonal flood arrives.'),
(19,'The Sunday Table',2026,'Comedy','A chef returns home to discover that the family restaurant has become an unofficial town council.'),
(20,'Letters in Winter',2024,'Romance','A postal worker finds a collection of undelivered letters and begins looking for their recipients.'),
(21,'Orbit of One',2025,'Science Fiction','The sole caretaker of an orbital greenhouse discovers a seed that responds to human voices.'),
(22,'Under Painted Skies',2022,'Animation','A young muralist enters a painted city where every unfinished drawing needs an ending.'),
(23,'The Lantern Road',2027,'Fantasy','A traveling storyteller follows a procession of lanterns to a kingdom that appears only once a century.'),
(24,'Tomorrow at Dawn',2027,'Thriller','A weather analyst receives a forecast containing precise instructions for preventing a disaster.');

INSERT INTO catalog_genres(id,name)
SELECT md5('movie-platform:sample:genre:' || genre)::uuid, genre FROM sample_movies GROUP BY genre
ON CONFLICT DO NOTHING;

INSERT INTO catalog_movies(id,title,synopsis,release_year,published,created_at)
SELECT md5('movie-platform:sample:movie:' || n)::uuid,title,
       '[DEMO CATALOG - fictional movie; no video attached] ' || story,year,true,
       CURRENT_TIMESTAMP - (n || ' seconds')::interval
FROM sample_movies ON CONFLICT(id) DO NOTHING;

INSERT INTO catalog_movie_genres(movie_id,genre_id)
SELECT md5('movie-platform:sample:movie:' || s.n)::uuid,g.id
FROM sample_movies s JOIN catalog_genres g ON lower(g.name)=lower(s.genre)
ON CONFLICT DO NOTHING;

CREATE TEMP TABLE sample_lists(n integer,slug text,name text,description text,genres text[]) ON COMMIT DROP;
INSERT INTO sample_lists VALUES
(1,'demo-worlds-beyond','Worlds Beyond','Demo collection: original fictional science fiction and fantasy stories.',ARRAY['Science Fiction','Fantasy']),
(2,'demo-after-dark','After Dark','Demo collection: original fictional mysteries and thrillers.',ARRAY['Mystery','Thriller']),
(3,'demo-human-connections','Human Connections','Demo collection: original fictional stories of home, love and second chances.',ARRAY['Drama','Romance','Comedy']),
(4,'demo-great-escapes','Great Escapes','Demo collection: original fictional adventures and animated worlds.',ARRAY['Adventure','Animation']);
-- Do not add memberships to an existing user-owned collection with a matching slug.
INSERT INTO catalog_lists(id,slug,name,description,published)
SELECT md5('movie-platform:sample:list:' || n)::uuid,slug,name,description,true FROM sample_lists
ON CONFLICT DO NOTHING;
INSERT INTO catalog_list_movies(list_id,movie_id,position)
SELECT md5('movie-platform:sample:list:' || l.n)::uuid,md5('movie-platform:sample:movie:' || m.n)::uuid,
       row_number() OVER (PARTITION BY l.n ORDER BY m.n)::integer
FROM sample_lists l JOIN sample_movies m ON m.genre=ANY(l.genres)
JOIN catalog_lists existing ON existing.id=md5('movie-platform:sample:list:' || l.n)::uuid
ON CONFLICT DO NOTHING;
COMMIT;
SELECT count(*) AS sample_movies_present FROM catalog_movies
WHERE id IN (SELECT md5('movie-platform:sample:movie:' || n)::uuid FROM generate_series(1,24) n);
