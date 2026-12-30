package com.movieplatform.catalog.internal;

import com.movieplatform.TestcontainersConfiguration;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.context.annotation.Import;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;
import tools.jackson.databind.json.JsonMapper;

import java.util.List;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

@SpringBootTest(properties={"movie.identity.jwt-secret=public-test-fixture-signing-key-not-for-production","movie.identity.cookie-secure=false"})
@AutoConfigureMockMvc
@ActiveProfiles("api")
@Import(TestcontainersConfiguration.class)
class CatalogSearchApiTests {
    @Autowired MockMvc mvc;
    @Autowired CatalogStore store;
    @Autowired CatalogTmdbSync sync;
    @Autowired JdbcTemplate jdbc;
    @Autowired JsonMapper json;
    @Autowired PlatformTransactionManager manager;

    @BeforeEach void clean() {
        jdbc.execute("TRUNCATE catalog_tmdb_series_imports, catalog_list_movies, catalog_lists, catalog_movie_genres, catalog_episodes, catalog_seasons, catalog_movies, catalog_genres");
    }

    @Test void typoAndSynopsisSearchExcludeDrafts() throws Exception {
        var movie = store.createMovie(input("Interstellar", "A journey through distant galaxies", true));
        store.createMovie(input("Intersteller", "secret draft", false));
        mvc.perform(get("/api/v1/search").param("q", "intersteller"))
                .andExpect(status().isOk()).andExpect(header().string("Cache-Control", "public, max-age=60"))
                .andExpect(jsonPath("$.items.length()").value(1)).andExpect(jsonPath("$.items[0].id").value(movie.id().toString()));
        mvc.perform(get("/api/v1/search").param("q", "distant galaxies"))
                .andExpect(status().isOk()).andExpect(jsonPath("$.items[0].title").value("Interstellar"));
    }

    @Test void renameRollbackAndWorkerRefreshChangeSearchInTheSameTransaction() throws Exception {
        var movie = store.createMovie(input("Interstellar", "", true));
        mvc.perform(get("/api/v1/search").param("q", "Interstellar")).andExpect(jsonPath("$.items.length()").value(1));
        store.replaceMovie(movie.id(), input("Arrival", "", true));
        mvc.perform(get("/api/v1/search").param("q", "Interstellar")).andExpect(jsonPath("$.items.length()").value(0));
        mvc.perform(get("/api/v1/search").param("q", "Arrival")).andExpect(jsonPath("$.items.length()").value(1));
        new TransactionTemplate(manager).executeWithoutResult(status -> {
            store.replaceMovie(movie.id(), input("Rollback title", "", true));
            status.setRollbackOnly();
        });
        mvc.perform(get("/api/v1/search").param("q", "Arrival")).andExpect(jsonPath("$.items.length()").value(1));
        Long generation = jdbc.queryForObject("SELECT sync_generation FROM catalog_movies WHERE id=?", Long.class, movie.id());
        assertThat(sync.apply(movie.id(), generation, new TmdbDetails("Sintel", "dragon adventure", 2010))).isTrue();
        mvc.perform(get("/api/v1/search").param("q", "Sintel")).andExpect(jsonPath("$.items[0].title").value("Sintel"));
        store.replaceMovie(movie.id(), input("Sintel", "", false));
        mvc.perform(get("/api/v1/search").param("q", "Sintel")).andExpect(jsonPath("$.items.length()").value(0));
    }

    @Test void keysetHandlesTiesAndRejectsHiddenOrUnrelatedCursors() throws Exception {
        for (int i = 0; i < 3; i++) store.createMovie(input("Orbit " + i, "", true));
        var draft = store.createMovie(input("Orbit draft", "", false));
        var other = store.createMovie(input("Unrelated", "", true));
        jdbc.update("UPDATE catalog_movies SET created_at=TIMESTAMPTZ '2026-01-01 00:00:00+00'");
        var first = json.readTree(mvc.perform(get("/api/v1/search").param("q", "Orbit").param("limit", "2"))
                .andExpect(status().isOk()).andExpect(jsonPath("$.items.length()").value(2)).andReturn().getResponse().getContentAsString());
        var next = json.readTree(mvc.perform(get("/api/v1/search").param("q", "Orbit").param("limit", "2")
                        .param("before", first.get("nextCursor").asText()))
                .andExpect(status().isOk()).andExpect(jsonPath("$.items.length()").value(1)).andExpect(jsonPath("$.nextCursor").isEmpty())
                .andReturn().getResponse().getContentAsString());
        assertThat(next.get("items").get(0).get("id").asText()).isNotEqualTo(first.get("items").get(0).get("id").asText());
        for (UUID id : List.of(draft.id(), other.id(), UUID.randomUUID())) {
            mvc.perform(get("/api/v1/search").param("q", "Orbit").param("before", id.toString()))
                    .andExpect(status().isBadRequest()).andExpect(header().string("Cache-Control", "no-store"));
        }
    }

    @Test void publicGenresAndBrowseFilterRemainBounded() throws Exception {
        var genre = store.createGenre(new GenreInput("Drama"));
        var movie = store.createMovie(new MovieInput("Arrival", "", 2016, true, List.of(genre.id())));
        store.createMovie(input("Other", "", true));
        mvc.perform(get("/api/v1/genres")).andExpect(status().isOk()).andExpect(jsonPath("$.items[0].name").value("Drama"));
        mvc.perform(get("/api/v1/movies").param("genre", genre.id().toString())).andExpect(status().isOk())
                .andExpect(jsonPath("$.items.length()").value(1)).andExpect(jsonPath("$.items[0].id").value(movie.id().toString()));
        mvc.perform(get("/api/v1/movies").param("genre", UUID.randomUUID().toString()))
                .andExpect(status().isOk()).andExpect(jsonPath("$.items.length()").value(0));
    }

    @Test void invalidQueriesReturnSafeProblems() throws Exception {
        for (String query : List.of("", " ", "a", "x".repeat(121), "bad\u0000query", "bad\nquery")) {
            mvc.perform(get("/api/v1/search").param("q", query)).andExpect(status().isBadRequest())
                    .andExpect(header().string("Cache-Control", "no-store"));
        }
        mvc.perform(get("/api/v1/search")).andExpect(status().isBadRequest());
        mvc.perform(get("/api/v1/search").param("q", "valid").param("limit", "51")).andExpect(status().isBadRequest());
        mvc.perform(get("/api/v1/search").param("q", "'); DROP TABLE catalog_movies;--"))
                .andExpect(status().isOk()).andExpect(jsonPath("$.items.length()").value(0));
    }

    private MovieInput input(String title, String synopsis, boolean published) {
        return new MovieInput(title, synopsis, 2014, published, List.of());
    }
}
