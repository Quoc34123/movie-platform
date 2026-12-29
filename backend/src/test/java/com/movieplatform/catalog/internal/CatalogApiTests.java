package com.movieplatform.catalog.internal;

import com.movieplatform.TestcontainersConfiguration;
import jakarta.servlet.http.Cookie;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.context.annotation.Import;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.RequestPostProcessor;
import tools.jackson.databind.json.JsonMapper;

import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

@SpringBootTest(properties={"movie.identity.jwt-secret=public-test-fixture-signing-key-not-for-production","movie.identity.cookie-secure=false"})
@AutoConfigureMockMvc
@ActiveProfiles("api")
@Import(TestcontainersConfiguration.class)
class CatalogApiTests {
    @Autowired MockMvc mvc;
    @Autowired JdbcTemplate jdbc;
    @Autowired StringRedisTemplate redis;
    @Autowired JsonMapper json;
    @Autowired CatalogSeriesStore seriesStore;
    @Autowired CatalogStore catalogStore;
    private String admin;
    private String viewer;

    @BeforeEach void clean() throws Exception {
        jdbc.execute("TRUNCATE catalog_tmdb_series_imports, catalog_list_movies, catalog_lists, catalog_movie_genres, catalog_episodes, catalog_seasons, catalog_movies, catalog_genres, identity_email_deliveries, identity_email_tokens, identity_refresh_tokens, identity_sessions, identity_audit_log, identity_profiles, identity_accounts, platform_jobs");
        var rateKeys = redis.keys("movie:auth:*");
        if (rateKeys != null && !rateKeys.isEmpty()) redis.delete(rateKeys);
        admin = account("admin@example.com", "ADMIN");
        viewer = account("viewer@example.com", "VIEWER");
    }

    @Test void onlyAdminCanWriteAndDraftsStayPrivateUntilPublished() throws Exception {
        mvc.perform(get("/api/v1/movies")).andExpect(status().isOk())
                .andExpect(header().string("Cache-Control", "public, max-age=60"));
        mvc.perform(post("/api/v1/admin/genres").with(csrf()).contentType(MediaType.APPLICATION_JSON).content("{\"name\":\"Sci-Fi\"}"))
                .andExpect(status().isUnauthorized());
        mvc.perform(post("/api/v1/admin/genres").with(csrf()).header("Authorization", "Bearer " + viewer)
                .contentType(MediaType.APPLICATION_JSON).content("{\"name\":\"Sci-Fi\"}")).andExpect(status().isForbidden());
        mvc.perform(post("/api/v1/admin/genres").header("Authorization", "Bearer " + admin)
                .contentType(MediaType.APPLICATION_JSON).content("{\"name\":\"Sci-Fi\"}")).andExpect(status().isForbidden());

        String genre = genre("Sci-Fi");
        String movie = movie("Interstellar", false, genre);
        mvc.perform(get("/api/v1/admin/movies/" + movie).header("Authorization", "Bearer " + admin))
                .andExpect(status().isOk()).andExpect(header().string("Cache-Control", "no-store"));
        mvc.perform(get("/api/v1/movies")).andExpect(jsonPath("$.items.length()").value(0));
        mvc.perform(get("/api/v1/movies/" + movie)).andExpect(status().isNotFound());

        mvc.perform(put("/api/v1/admin/movies/" + movie).with(csrf()).header("Authorization", "Bearer " + admin)
                .contentType(MediaType.APPLICATION_JSON).content(movieInput("Interstellar", true, genre)))
                .andExpect(status().isOk()).andExpect(jsonPath("$.published").value(true));
        mvc.perform(get("/api/v1/movies/" + movie)).andExpect(status().isOk())
                .andExpect(header().string("Cache-Control", "public, max-age=60"))
                .andExpect(jsonPath("$.genres[0].name").value("Sci-Fi"));
    }

    @Test void unknownGenreCannotPartiallyReplaceMovieAndInUseGenreCannotBeDeleted() throws Exception {
        String genre = genre("Drama");
        String movie = movie("Original", true, genre);
        mvc.perform(put("/api/v1/admin/movies/" + movie).with(csrf()).header("Authorization", "Bearer " + admin)
                .contentType(MediaType.APPLICATION_JSON).content(movieInput("Changed", true, UUID.randomUUID().toString())))
                .andExpect(status().isBadRequest());
        mvc.perform(get("/api/v1/movies/" + movie)).andExpect(jsonPath("$.title").value("Original"))
                .andExpect(jsonPath("$.genres[0].name").value("Drama"));
        mvc.perform(delete("/api/v1/admin/genres/" + genre).with(csrf()).header("Authorization", "Bearer " + admin))
                .andExpect(status().isConflict());
        mvc.perform(post("/api/v1/admin/genres").with(csrf()).header("Authorization", "Bearer " + admin)
                .contentType(MediaType.APPLICATION_JSON).content("{\"name\":\"drama\"}"))
                .andExpect(status().isConflict());
    }

    @Test void publicKeysetSkipsDraftsAndRejectsHiddenCursor() throws Exception {
        String first = movie("First", true);
        String second = movie("Second", true);
        String third = movie("Third", true);
        String draft = movie("Draft", false);
        jdbc.update("UPDATE catalog_movies SET created_at = TIMESTAMPTZ '2026-01-01 00:00:00+00' WHERE id = ?", UUID.fromString(first));
        jdbc.update("UPDATE catalog_movies SET created_at = TIMESTAMPTZ '2026-01-02 00:00:00+00' WHERE id = ?", UUID.fromString(second));
        jdbc.update("UPDATE catalog_movies SET created_at = TIMESTAMPTZ '2026-01-03 00:00:00+00' WHERE id = ?", UUID.fromString(third));
        jdbc.update("UPDATE catalog_movies SET created_at = TIMESTAMPTZ '2026-01-04 00:00:00+00' WHERE id = ?", UUID.fromString(draft));
        String page = mvc.perform(get("/api/v1/movies").param("limit", "2")).andExpect(status().isOk())
                .andExpect(jsonPath("$.items[0].title").value("Third"))
                .andExpect(jsonPath("$.items[1].title").value("Second"))
                .andReturn().getResponse().getContentAsString();
        String cursor = json.readTree(page).get("nextCursor").asText();
        assertThat(cursor).isEqualTo(second);
        mvc.perform(get("/api/v1/movies").param("limit", "2").param("before", cursor))
                .andExpect(status().isOk()).andExpect(jsonPath("$.items[0].title").value("First"))
                .andExpect(jsonPath("$.nextCursor").isEmpty());
        mvc.perform(get("/api/v1/movies").param("before", draft)).andExpect(status().isBadRequest());
        mvc.perform(get("/api/v1/movies").param("limit", "51")).andExpect(status().isBadRequest());
    }

    @Test void adminCanRenameAndDeleteGenresAndMoviesWithoutLeakingDrafts() throws Exception {
        String genre = genre("Comedy");
        mvc.perform(put("/api/v1/admin/genres/" + genre).with(csrf()).header("Authorization", "Bearer " + admin)
                .contentType(MediaType.APPLICATION_JSON).content("{\"name\":\"Adventure\"}"))
                .andExpect(status().isOk()).andExpect(jsonPath("$.name").value("Adventure"));
        String movie = movie("Hidden title", false, genre);
        mvc.perform(get("/api/v1/admin/movies").header("Authorization", "Bearer " + admin))
                .andExpect(status().isOk()).andExpect(jsonPath("$.items[0].title").value("Hidden title"));
        mvc.perform(get("/api/v1/admin/genres").header("Authorization", "Bearer " + viewer))
                .andExpect(status().isForbidden());
        mvc.perform(delete("/api/v1/admin/movies/" + movie).with(csrf()).header("Authorization", "Bearer " + admin))
                .andExpect(status().isNoContent());
        mvc.perform(delete("/api/v1/admin/genres/" + genre).with(csrf()).header("Authorization", "Bearer " + admin))
                .andExpect(status().isNoContent());
        mvc.perform(get("/api/v1/admin/movies/" + movie).header("Authorization", "Bearer " + admin))
                .andExpect(status().isNotFound());
        mvc.perform(get("/api/v1/admin/genres").header("Authorization", "Bearer " + admin))
                .andExpect(status().isOk()).andExpect(jsonPath("$.items.length()").value(0));
    }

    @Test void rejectsMalformedMoviesWithoutWritingRows() throws Exception {
        mvc.perform(post("/api/v1/admin/movies").with(csrf()).header("Authorization", "Bearer " + admin)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"title\":\"   \",\"synopsis\":\"A film\",\"published\":true,\"genreIds\":[]}"))
                .andExpect(status().isBadRequest());
        mvc.perform(post("/api/v1/admin/movies").with(csrf()).header("Authorization", "Bearer " + admin)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"title\":\"Future\",\"synopsis\":\"A film\",\"releaseYear\":2200,\"published\":true,\"genreIds\":[]}"))
                .andExpect(status().isBadRequest());
        assertThat(jdbc.queryForObject("SELECT count(*) FROM catalog_movies", Integer.class)).isZero();
    }

    @Test void genrePagesUseBoundedNameAndIdCursor() throws Exception {
        genre("Action");
        String drama = genre("Drama");
        genre("Sci-Fi");
        String firstPage = mvc.perform(get("/api/v1/admin/genres").header("Authorization", "Bearer " + admin)
                .param("limit", "2")).andExpect(status().isOk())
                .andExpect(jsonPath("$.items[0].name").value("Action"))
                .andExpect(jsonPath("$.items[1].name").value("Drama"))
                .andReturn().getResponse().getContentAsString();
        assertThat(json.readTree(firstPage).get("nextCursor").asText()).isEqualTo(drama);
        mvc.perform(get("/api/v1/admin/genres").header("Authorization", "Bearer " + admin)
                .param("limit", "2").param("after", drama))
                .andExpect(status().isOk()).andExpect(jsonPath("$.items[0].name").value("Sci-Fi"))
                .andExpect(jsonPath("$.nextCursor").isEmpty());
        mvc.perform(get("/api/v1/admin/genres").header("Authorization", "Bearer " + admin)
                .param("limit", "51")).andExpect(status().isBadRequest());
    }

    @Test void adminEpisodeContextNamesDraftMediaWithoutExposingItPublicly() throws Exception {
        String parent=series("Unpublished series",false);
        String season=seriesPost("/api/v1/admin/movies/"+parent+"/seasons","{\"number\":2,\"title\":\"Second\"}");
        String episode=seriesPost("/api/v1/admin/seasons/"+season+"/episodes",episodeInput(3,false));
        String route="/api/v1/admin/movies/"+episode+"/episode-context";
        mvc.perform(get(route)).andExpect(status().isUnauthorized());
        mvc.perform(get(route).header("Authorization","Bearer "+viewer)).andExpect(status().isForbidden());
        mvc.perform(get(route).header("Authorization","Bearer "+admin)).andExpect(status().isOk())
                .andExpect(header().string("Cache-Control","no-store"))
                .andExpect(jsonPath("$.series.title").value("Unpublished series"))
                .andExpect(jsonPath("$.episode.seasonNumber").value(2))
                .andExpect(jsonPath("$.episode.number").value(3));
        mvc.perform(get("/api/v1/movies/"+episode+"/episode-context")).andExpect(status().isNotFound());
    }
    @Test void seriesHierarchyOrdersAcrossSeasonsAndHidesUnpublishedChildren() throws Exception {
        String series=series("A series",true);
        String second=seriesPost("/api/v1/admin/movies/"+series+"/seasons","{\"number\":2,\"title\":\"Second\"}");
        String first=seriesPost("/api/v1/admin/movies/"+series+"/seasons","{\"number\":1,\"title\":\"First\"}");
        String later=seriesPost("/api/v1/admin/seasons/"+second+"/episodes",episodeInput(1,true));
        String earlier=seriesPost("/api/v1/admin/seasons/"+first+"/episodes",episodeInput(2,true));
        seriesPost("/api/v1/admin/seasons/"+first+"/episodes",episodeInput(1,false));
        mvc.perform(get("/api/v1/movies/"+series+"/seasons")).andExpect(status().isOk())
                .andExpect(jsonPath("$.seasons[0].number").value(1))
                .andExpect(jsonPath("$.seasons[0].episodes.length()").value(1))
                .andExpect(jsonPath("$.seasons[0].episodes[0].id").value(earlier));
        mvc.perform(get("/api/v1/movies/"+earlier+"/episode-context")).andExpect(status().isOk())
                .andExpect(jsonPath("$.previous").isEmpty()).andExpect(jsonPath("$.next.id").value(later));
        mvc.perform(get("/api/v1/movies/"+later+"/episode-context")).andExpect(status().isOk())
                .andExpect(jsonPath("$.previous.id").value(earlier)).andExpect(jsonPath("$.next").isEmpty());
        mvc.perform(get("/api/v1/movies")).andExpect(jsonPath("$.items.length()").value(1))
                .andExpect(jsonPath("$.items[0].contentType").value("SERIES"));
        mvc.perform(get("/api/v1/admin/movies").header("Authorization","Bearer "+admin))
                .andExpect(jsonPath("$.items.length()").value(1));
        mvc.perform(get("/api/v1/search").param("q","Episode")).andExpect(jsonPath("$.items.length()").value(0));
        UUID curated=UUID.randomUUID();
        jdbc.update("INSERT INTO catalog_lists(id,slug,name,published) VALUES (?,'series-curated','Series',true)",curated);
        jdbc.update("INSERT INTO catalog_list_movies(list_id,movie_id,position) VALUES (?,?,1),(?,?,2)",curated,UUID.fromString(series),curated,UUID.fromString(earlier));
        mvc.perform(get("/api/v1/lists/series-curated")).andExpect(status().isOk()).andExpect(jsonPath("$.movies.length()").value(1))
                .andExpect(jsonPath("$.movies[0].id").value(series));
        mvc.perform(put("/api/v1/admin/movies/"+series).with(csrf()).header("Authorization","Bearer "+admin)
                .contentType(MediaType.APPLICATION_JSON).content("{\"title\":\"A series\",\"synopsis\":\"\",\"published\":false,\"genreIds\":[]}"))
                .andExpect(status().isOk()).andExpect(jsonPath("$.contentType").value("SERIES"));
        assertThat(catalogStore.findPublished(java.util.List.of(UUID.fromString(earlier)))).isEmpty();
        assertThat(org.assertj.core.api.Assertions.catchThrowable(()->seriesStore.episodes(UUID.fromString(series))))
                .isInstanceOf(com.movieplatform.catalog.CatalogContentNotFound.class);
        mvc.perform(get("/api/v1/movies/"+earlier)).andExpect(status().isNotFound());
        mvc.perform(get("/api/v1/movies/"+earlier+"/episode-context")).andExpect(status().isNotFound());
        mvc.perform(get("/api/v1/movies/"+series+"/seasons")).andExpect(status().isNotFound());
        assertThat(jdbc.queryForObject("SELECT count(*) FROM catalog_episodes WHERE series_id=?",Integer.class,UUID.fromString(series))).isEqualTo(3);
    }

    @Test void seriesUniquenessDeletionAndInvalidMetadataPreserveHierarchy() throws Exception {
        String series=series("Series",true);
        String season=seriesPost("/api/v1/admin/movies/"+series+"/seasons","{\"number\":1,\"title\":\"First\"}");
        String episode=seriesPost("/api/v1/admin/seasons/"+season+"/episodes",episodeInput(1,true));
        mvc.perform(post("/api/v1/admin/seasons/"+season+"/episodes").with(csrf()).header("Authorization","Bearer "+admin)
                .contentType(MediaType.APPLICATION_JSON).content(episodeInput(1,true))).andExpect(status().isConflict());
        mvc.perform(delete("/api/v1/admin/movies/"+series).with(csrf()).header("Authorization","Bearer "+admin)).andExpect(status().isConflict());
        mvc.perform(delete("/api/v1/admin/seasons/"+season).with(csrf()).header("Authorization","Bearer "+admin)).andExpect(status().isConflict());
        mvc.perform(put("/api/v1/admin/episodes/"+episode).with(csrf()).header("Authorization","Bearer "+admin)
                .contentType(MediaType.APPLICATION_JSON).content("{\"number\":2,\"title\":\"Bad\",\"synopsis\":\"\",\"poster\":\"javascript:bad\"}"))
                .andExpect(status().isBadRequest());
        mvc.perform(get("/api/v1/movies/"+episode+"/episode-context")).andExpect(status().isOk()).andExpect(jsonPath("$.episode.number").value(1));
        mvc.perform(delete("/api/v1/admin/episodes/"+episode).with(csrf()).header("Authorization","Bearer "+admin)).andExpect(status().isNoContent());
        mvc.perform(delete("/api/v1/admin/seasons/"+season).with(csrf()).header("Authorization","Bearer "+admin)).andExpect(status().isNoContent());
        mvc.perform(delete("/api/v1/admin/movies/"+series).with(csrf()).header("Authorization","Bearer "+admin)).andExpect(status().isNoContent());
    }

    @Test void movieKindsAreAdditiveImmutableAndFenceCursorFilters() throws Exception {
        String movie=movie("A movie",true);
        String series=series("A series",true);
        mvc.perform(get("/api/v1/movies/"+movie)).andExpect(jsonPath("$.contentType").value("MOVIE"));
        mvc.perform(get("/api/v1/movies").param("contentType","SERIES")).andExpect(jsonPath("$.items.length()").value(1))
                .andExpect(jsonPath("$.items[0].id").value(series));
        mvc.perform(get("/api/v1/movies").param("contentType","MOVIE")).andExpect(jsonPath("$.items.length()").value(1))
                .andExpect(jsonPath("$.items[0].id").value(movie));
        mvc.perform(get("/api/v1/movies").param("contentType","SERIES").param("before",movie)).andExpect(status().isBadRequest());
        mvc.perform(get("/api/v1/movies").param("contentType","EPISODE")).andExpect(status().isBadRequest());
        mvc.perform(put("/api/v1/admin/movies/"+movie).with(csrf()).header("Authorization","Bearer "+admin)
                .contentType(MediaType.APPLICATION_JSON).content("{\"title\":\"Changed\",\"synopsis\":\"\",\"published\":true,\"genreIds\":[],\"contentType\":\"SERIES\"}"))
                .andExpect(status().isConflict());
    }

    @Test void episodeSourceCleanupVetoDoesNotDetachHierarchyAndAllowsCleanedTombstones() throws Exception {
        String series=series("Sources",true);
        String season=seriesPost("/api/v1/admin/movies/"+series+"/seasons","{\"number\":1,\"title\":\"Season\"}");
        String episode=seriesPost("/api/v1/admin/seasons/"+season+"/episodes",episodeInput(1,true));
        UUID id=UUID.fromString(episode),source=UUID.randomUUID();
        jdbc.update("INSERT INTO media_assets(id,movie_id,created_by,expected_bytes,content_type,object_key) VALUES (?,?,?,4,'video/mp4',?)",source,id,UUID.randomUUID(),"originals/"+source+".mp4");
        try {
            mvc.perform(delete("/api/v1/admin/episodes/"+id).with(csrf()).header("Authorization","Bearer "+admin)).andExpect(status().isConflict());
            assertThat(jdbc.queryForObject("SELECT count(*) FROM catalog_episodes WHERE id=?",Integer.class,id)).isOne();
            assertThat(jdbc.queryForObject("SELECT state FROM media_assets WHERE id=?",String.class,source)).isEqualTo("pending_upload");
            jdbc.update("UPDATE media_assets SET state='deleted' WHERE id=?",source);
            mvc.perform(delete("/api/v1/admin/episodes/"+id).with(csrf()).header("Authorization","Bearer "+admin)).andExpect(status().isConflict());
            jdbc.update("UPDATE media_assets SET cleanup_completed_at=CURRENT_TIMESTAMP WHERE id=?",source);
            mvc.perform(delete("/api/v1/admin/episodes/"+id).with(csrf()).header("Authorization","Bearer "+admin)).andExpect(status().isNoContent());
            assertThat(jdbc.queryForObject("SELECT count(*) FROM catalog_episodes WHERE id=?",Integer.class,id)).isZero();
            assertThat(jdbc.queryForObject("SELECT count(*) FROM media_assets WHERE id=?",Integer.class,source)).isOne();
        } finally { jdbc.update("DELETE FROM media_assets WHERE id=?",source); }
    }

    @Test void episodeSynopsisPreservesLineBreaksOnCreateAndEdit() throws Exception {
        String series=series("Multiline",true);
        String season=seriesPost("/api/v1/admin/movies/"+series+"/seasons","{\"number\":1,\"title\":\"Season\"}");
        String synopsis="First line.\nSecond line.";
        String episode=seriesPost("/api/v1/admin/seasons/"+season+"/episodes",json.writeValueAsString(java.util.Map.of("number",1,"title","Episode","synopsis",synopsis,"published",true)));
        mvc.perform(get("/api/v1/movies/"+episode+"/episode-context")).andExpect(jsonPath("$.episode.synopsis").value(synopsis));
        String edited="Updated line.\nAnother line.";
        mvc.perform(put("/api/v1/admin/episodes/"+episode).with(csrf()).header("Authorization","Bearer "+admin).contentType(MediaType.APPLICATION_JSON)
                .content(json.writeValueAsString(java.util.Map.of("number",1,"title","Episode","synopsis",edited,"published",true))))
                .andExpect(status().isOk()).andExpect(jsonPath("$.synopsis").value(edited));
        mvc.perform(put("/api/v1/admin/episodes/"+episode).with(csrf()).header("Authorization","Bearer "+admin).contentType(MediaType.APPLICATION_JSON)
                .content(json.writeValueAsString(java.util.Map.of("number",1,"title","Episode","synopsis","Bad"+(char)0,"published",true))))
                .andExpect(status().isBadRequest());
    }

    @Test void episodePosterInheritanceSurvivesAdminMetadataEdit() throws Exception {
        String series=series("Posters",true);
        String season=seriesPost("/api/v1/admin/movies/"+series+"/seasons","{\"number\":1,\"title\":\"Season\"}");
        String episode=seriesPost("/api/v1/admin/seasons/"+season+"/episodes",episodeInput(1,true));
        jdbc.update("UPDATE catalog_movies SET poster_url='/first.jpg' WHERE id=?",UUID.fromString(series));
        mvc.perform(get("/api/v1/movies/"+series+"/seasons")).andExpect(jsonPath("$.seasons[0].episodes[0].poster").value("/first.jpg"));
        mvc.perform(get("/api/v1/admin/movies/"+series+"/seasons").header("Authorization","Bearer "+admin))
                .andExpect(jsonPath("$.seasons[0].episodes[0].poster").isEmpty());
        mvc.perform(put("/api/v1/admin/episodes/"+episode).with(csrf()).header("Authorization","Bearer "+admin)
                .contentType(MediaType.APPLICATION_JSON).content(episodeInput(1,true))).andExpect(status().isOk()).andExpect(jsonPath("$.poster").isEmpty());
        jdbc.update("UPDATE catalog_movies SET poster_url='/second.jpg' WHERE id=?",UUID.fromString(series));
        mvc.perform(get("/api/v1/movies/"+series+"/seasons")).andExpect(jsonPath("$.seasons[0].episodes[0].poster").value("/second.jpg"));
    }

    @Test void hierarchyBoundsAndRenumberingConflictsAreEnforced() throws Exception {
        String series=series("Bounded",true);
        UUID parent=UUID.fromString(series);
        jdbc.update("INSERT INTO catalog_seasons(id,series_id,number,title) SELECT gen_random_uuid(),?,n,'Season '||n FROM generate_series(1,50) n",parent);
        mvc.perform(post("/api/v1/admin/movies/"+series+"/seasons").with(csrf()).header("Authorization","Bearer "+admin)
                .contentType(MediaType.APPLICATION_JSON).content("{\"number\":51,\"title\":\"Too many\"}")).andExpect(status().isConflict());
        UUID first=jdbc.queryForObject("SELECT id FROM catalog_seasons WHERE series_id=? AND number=1",UUID.class,parent);
        mvc.perform(put("/api/v1/admin/seasons/"+first).with(csrf()).header("Authorization","Bearer "+admin)
                .contentType(MediaType.APPLICATION_JSON).content("{\"number\":2,\"title\":\"Conflict\"}")).andExpect(status().isConflict());
        jdbc.update("INSERT INTO catalog_movies(id,title,content_type) SELECT md5(?||n)::uuid,'Episode '||n,'EPISODE' FROM generate_series(1,1000) n",series);
        jdbc.update("INSERT INTO catalog_episodes(id,series_id,season_id,number) SELECT md5(?||n)::uuid,?,s.id,((n-1)%20)+1 FROM generate_series(1,1000) n JOIN catalog_seasons s ON s.series_id=? AND s.number=((n-1)/20)+1",series,parent,parent);
        mvc.perform(post("/api/v1/admin/seasons/"+first+"/episodes").with(csrf()).header("Authorization","Bearer "+admin)
                .contentType(MediaType.APPLICATION_JSON).content(episodeInput(99,false))).andExpect(status().isConflict());
        assertThat(jdbc.queryForObject("SELECT count(*) FROM catalog_episodes WHERE series_id=?",Integer.class,parent)).isEqualTo(1000);
        assertThat(seriesStore.hierarchy(parent,false).seasons()).hasSize(50);
    }

    private String series(String title,boolean published) throws Exception {
        return seriesPost("/api/v1/admin/movies",json.writeValueAsString(java.util.Map.of("title",title,"synopsis","","published",published,"genreIds",new String[0],"contentType","SERIES")));
    }
    private String episodeInput(int number,boolean published) throws Exception {
        return json.writeValueAsString(java.util.Map.of("number",number,"title","Episode "+number,"synopsis","","published",published));
    }
    private String seriesPost(String path,String body) throws Exception {
        String response=mvc.perform(post(path).with(csrf()).header("Authorization","Bearer "+admin).contentType(MediaType.APPLICATION_JSON).content(body))
                .andExpect(status().isCreated()).andReturn().getResponse().getContentAsString();
        return json.readTree(response).get("id").asText();
    }

    private String account(String email, String role) throws Exception {
        UUID id = UUID.randomUUID();
        String password = "{bcrypt}" + new BCryptPasswordEncoder(4).encode("A-long-test-password-42");
        jdbc.update("INSERT INTO identity_accounts(id,email,password_hash,role,email_verified) VALUES (?,?,?,?,true)", id, email, password, role);
        jdbc.update("INSERT INTO identity_profiles(id,account_id,slot,name) VALUES (?,?,1,?)", UUID.randomUUID(), id, role);
        String response = mvc.perform(post("/api/v1/auth/login").with(csrf()).contentType(MediaType.APPLICATION_JSON)
                .content("{\"email\":\"" + email + "\",\"password\":\"A-long-test-password-42\"}"))
                .andExpect(status().isOk()).andReturn().getResponse().getContentAsString();
        return json.readTree(response).get("accessToken").asText();
    }

    private String genre(String name) throws Exception {
        String response = mvc.perform(post("/api/v1/admin/genres").with(csrf()).header("Authorization", "Bearer " + admin)
                .contentType(MediaType.APPLICATION_JSON).content("{\"name\":\"" + name + "\"}"))
                .andExpect(status().isCreated()).andReturn().getResponse().getContentAsString();
        return json.readTree(response).get("id").asText();
    }

    private String movie(String title, boolean published, String... genres) throws Exception {
        String response = mvc.perform(post("/api/v1/admin/movies").with(csrf()).header("Authorization", "Bearer " + admin)
                .contentType(MediaType.APPLICATION_JSON).content(movieInput(title, published, genres)))
                .andExpect(status().isCreated()).andReturn().getResponse().getContentAsString();
        return json.readTree(response).get("id").asText();
    }

    private String movieInput(String title, boolean published, String... genres) throws Exception {
        return json.writeValueAsString(java.util.Map.of("title", title, "synopsis", "A film.", "published", published, "genreIds", genres));
    }

    private RequestPostProcessor csrf() throws Exception {
        var result = mvc.perform(get("/api/v1/auth/csrf")).andExpect(status().isOk()).andReturn();
        Cookie cookie = result.getResponse().getCookie("movie-csrf");
        String token = json.readTree(result.getResponse().getContentAsString()).get("token").asText();
        return request -> { request.setCookies(cookie); request.addHeader("X-CSRF-TOKEN", token); return request; };
    }
}
