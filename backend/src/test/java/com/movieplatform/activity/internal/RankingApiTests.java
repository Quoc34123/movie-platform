package com.movieplatform.activity.internal;

import com.movieplatform.TestcontainersConfiguration;
import com.movieplatform.catalog.RankingCatalog;
import com.movieplatform.identity.ProfileDeleted;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.context.annotation.Import;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.transaction.annotation.Transactional;
import java.util.List;
import java.util.UUID;
import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("api")
@Import(TestcontainersConfiguration.class)
@Transactional
class RankingApiTests {
    @Autowired JdbcTemplate jdbc;
    @Autowired MockMvc mvc;
    @Autowired QualifiedViews views;
    @Autowired RankingCatalog catalog;
    @Autowired ApplicationEventPublisher events;

    @BeforeEach void emptyViews() { jdbc.update("DELETE FROM activity_qualified_views"); }

    UUID movie(String type,boolean published) {
        UUID id=UUID.randomUUID();
        jdbc.update("INSERT INTO catalog_movies(id,title,published,content_type,poster_url,backdrop_url) VALUES (?,?,?,?,?,?)",id,"Title "+id,published,type,"/poster.jpg","/backdrop.jpg");
        return id;
    }
    UUID episode(UUID series,int number) {
        UUID season=jdbc.query("SELECT id FROM catalog_seasons WHERE series_id=?",(rs,n)->rs.getObject(1,UUID.class),series).stream().findFirst().orElseGet(()->{
            UUID id=UUID.randomUUID(); jdbc.update("INSERT INTO catalog_seasons(id,series_id,number,title) VALUES (?,?,1,'Season 1')",id,series); return id;
        });
        UUID id=movie("EPISODE",true);
        jdbc.update("INSERT INTO catalog_episodes(id,series_id,season_id,number) VALUES (?,?,?,?)",id,series,season,number);
        return id;
    }
    void view(UUID profile,UUID title,int daysAgo) {
        jdbc.update("INSERT INTO activity_qualified_views(profile_id,title_id,view_day) VALUES (?,?,(clock_timestamp() AT TIME ZONE 'UTC')::date-?)",profile,title,daysAgo);
    }
    void readyToQualify(UUID profile,UUID movie) {
        jdbc.update("""
            INSERT INTO activity_watch_progress(profile_id,movie_id,asset_id,manifest_key,session_id,write_epoch,position_seconds,duration_seconds,
                view_position_seconds,view_observed_at,view_seconds)
            VALUES (?,?,?,'fixture/master.m3u8',?,?,30,3600,20,clock_timestamp()-INTERVAL '10 seconds',20)
            ON CONFLICT (profile_id,movie_id) DO UPDATE SET position_seconds=30,view_position_seconds=20,
                view_observed_at=clock_timestamp()-INTERVAL '10 seconds',view_seconds=20,view_recorded=false,
                view_day=(clock_timestamp() AT TIME ZONE 'UTC')::date
            """,profile,movie,UUID.randomUUID(),UUID.randomUUID(),UUID.randomUUID());
    }
    long count(UUID profile) { return jdbc.queryForObject("SELECT count(*) FROM activity_qualified_views WHERE profile_id=?",Long.class,profile); }

    @Test void anonymousEmptyReadIsSuccessfulAndDoesNotExposePersonalData() throws Exception {
        mvc.perform(get("/api/v1/rankings")).andExpect(status().isOk()).andExpect(header().string("Cache-Control","no-store"))
            .andExpect(jsonPath("$.trending").isEmpty()).andExpect(jsonPath("$.popular").isEmpty());
    }
    @Test void acceptedCheckpointQualifiesOnceAndRepeatedStartsCannotInflateTheDay() {
        UUID profile=UUID.randomUUID(),movie=movie("MOVIE",true);
        readyToQualify(profile,movie); views.accepted(profile,movie);
        assertThat(count(profile)).isEqualTo(1);
        views.accepted(profile,movie);
        readyToQualify(profile,movie); views.accepted(profile,movie);
        assertThat(count(profile)).isEqualTo(1);
        assertThat(jdbc.queryForObject("SELECT view_recorded FROM activity_watch_progress WHERE profile_id=? AND movie_id=?",Boolean.class,profile,movie)).isTrue();
    }
    @Test void insufficientPlaybackAndUnpublishedTitlesNeverCreateAView() {
        UUID profile=UUID.randomUUID(),movie=movie("MOVIE",true);
        readyToQualify(profile,movie);
        jdbc.update("UPDATE activity_watch_progress SET view_seconds=0 WHERE profile_id=?",profile);
        views.accepted(profile,movie);
        assertThat(count(profile)).isZero();
        jdbc.update("UPDATE catalog_movies SET published=false WHERE id=?",movie);
        readyToQualify(profile,movie); views.accepted(profile,movie);
        assertThat(count(profile)).isZero();
    }
    @Test void episodesShareOneDailySeriesViewAndHiddenParentsAreExcluded() {
        UUID profile=UUID.randomUUID(),series=movie("SERIES",true),first=episode(series,1),second=episode(series,2);
        assertThat(catalog.rankingTitle(first)).contains(series);
        readyToQualify(profile,first); views.accepted(profile,first);
        readyToQualify(profile,second); views.accepted(profile,second);
        assertThat(count(profile)).isEqualTo(1);
        assertThat(jdbc.queryForObject("SELECT title_id FROM activity_qualified_views WHERE profile_id=?",UUID.class,profile)).isEqualTo(series);
        jdbc.update("UPDATE catalog_movies SET published=false WHERE id=?",series);
        assertThat(catalog.rankingTitle(first)).isEmpty();
        assertThat(catalog.cards(List.of(series,first))).isEmpty();
    }
    @Test void profilesCountIndependentlyAndAnotherDayCanAddAView() {
        UUID profile=UUID.randomUUID(),other=UUID.randomUUID(),movie=movie("MOVIE",true);
        view(profile,movie,1);
        readyToQualify(profile,movie); views.accepted(profile,movie);
        readyToQualify(other,movie); views.accepted(other,movie);
        assertThat(count(profile)).isEqualTo(2);
        assertThat(count(other)).isEqualTo(1);
    }
    @Test void dailyCreditResetsAtUtcMidnightEvenWithinTheSameWriter() {
        UUID profile=UUID.randomUUID(),movie=movie("MOVIE",true);
        readyToQualify(profile,movie);
        jdbc.update("UPDATE activity_watch_progress SET view_day=view_day-1,view_seconds=30,view_recorded=true WHERE profile_id=?",profile);
        views.accepted(profile,movie);
        assertThat(count(profile)).isZero();
        assertThat(jdbc.queryForObject("SELECT view_seconds FROM activity_watch_progress WHERE profile_id=?",Double.class,profile)).isLessThan(30);
    }
    @Test void profileDeletionRemovesViewsButDeletingWatchHistoryDoesNot() {
        UUID profile=UUID.randomUUID(),movie=movie("MOVIE",true);
        readyToQualify(profile,movie); views.accepted(profile,movie);
        jdbc.update("DELETE FROM activity_watch_progress WHERE profile_id=?",profile);
        assertThat(count(profile)).isEqualTo(1);
        events.publishEvent(new ProfileDeleted(profile));
        assertThat(count(profile)).isZero();
    }
    @Test void trendingUsesSevenUtcDaysWhilePopularUsesLifetimeAndMoviesOnly() throws Exception {
        UUID old=movie("MOVIE",true),recent=movie("MOVIE",true),series=movie("SERIES",true);
        for(int i=0;i<4;i++) view(UUID.randomUUID(),old,7);
        view(UUID.randomUUID(),recent,0); view(UUID.randomUUID(),recent,6);
        for(int i=0;i<3;i++) view(UUID.randomUUID(),series,0);
        mvc.perform(get("/api/v1/rankings")).andExpect(status().isOk())
            .andExpect(jsonPath("$.trending.length()").value(2))
            .andExpect(jsonPath("$.trending[0].id").value(series.toString()))
            .andExpect(jsonPath("$.trending[1].id").value(recent.toString()))
            .andExpect(jsonPath("$.popular[0].id").value(old.toString()))
            .andExpect(jsonPath("$.popular[1].id").value(recent.toString()))
            .andExpect(jsonPath("$.popular.length()").value(2))
            .andExpect(jsonPath("$.trending[0].poster").value("/poster.jpg"))
            .andExpect(jsonPath("$.trending[0].profileId").doesNotExist());
    }
    @Test void hiddenDeletedAndEpisodeCandidatesCannotCrowdOutPublishedTitlesAndCapsAreStable() throws Exception {
        for(int i=0;i<55;i++) {
            UUID hidden=movie("MOVIE",false);
            for(int n=0;n<2;n++) view(UUID.randomUUID(),hidden,0);
        }
        UUID removed=movie("MOVIE",true); view(UUID.randomUUID(),removed,0);
        jdbc.update("DELETE FROM catalog_movies WHERE id=?",removed);
        UUID series=movie("SERIES",true),episode=episode(series,1);
        view(UUID.randomUUID(),episode,0);
        var ids=new java.util.ArrayList<UUID>();
        for(int i=0;i<15;i++) { UUID id=movie("MOVIE",true); ids.add(id); view(UUID.randomUUID(),id,0); }
        // PostgreSQL UUID ordering compares unsigned bytes, represented by canonical hex strings.
        ids.sort(java.util.Comparator.comparing(UUID::toString));
        mvc.perform(get("/api/v1/rankings")).andExpect(status().isOk())
            .andExpect(jsonPath("$.trending.length()").value(10)).andExpect(jsonPath("$.popular.length()").value(12))
            .andExpect(jsonPath("$.trending[0].id").value(ids.getFirst().toString()))
            .andExpect(jsonPath("$.popular[11].id").value(ids.get(11).toString()));
    }
}
