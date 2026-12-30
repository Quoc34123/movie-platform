package com.movieplatform.activity.internal;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.BeforeEach;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.test.context.TestPropertySource;
import java.util.UUID;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

@TestPropertySource(properties={"spring.data.redis.connect-timeout=5s","spring.data.redis.timeout=5s"})
class SeriesResumeApiTests extends MyListApiTests {
    @Autowired StringRedisTemplate redis;
    @Override @BeforeEach void fixture() throws Exception {
        // Establish fixture readiness before testing authenticated behavior on a slow Docker host.
        redis.opsForValue().get("series-test-readiness");
        super.fixture();
    }
    @Test void seriesResumeSelectsFirstLatestAndNextAcrossSeasons() throws Exception {
        UUID series=series(), first=episode(series,1,1,true), next=episode(series,2,1,true);
        resume(profile,series,first,0);
        progress(profile,first,120,false);
        resume(profile,series,first,120);
        resume(foreign,series,first,0);
        progress(profile,first,600,true);
        resume(profile,series,next,0);
        progress(profile,next,600,true);
        resume(profile,series,next,0);
        progress(profile,first,30,false);
        resume(profile,series,first,30);
        progress(profile,next,0,false);
        resume(profile,series,next,0);
        jdbc.update("UPDATE catalog_movies SET published=false WHERE id=?",next);
        resume(profile,series,first,30);
        mvc.perform(get(url(profile,series)).header("Authorization","Bearer "+bearer))
                .andExpect(status().isOk()).andExpect(jsonPath("$.progress.length()").value(1))
                .andExpect(jsonPath("$.progress[0].episodeId").value(first.toString()));
        jdbc.update("UPDATE catalog_movies SET published=false WHERE id=?",series);
        mvc.perform(get(url(profile,series)).header("Authorization","Bearer "+bearer)).andExpect(status().isNotFound());
    }
    @Test void seriesResumeRequiresOwnershipAndHandlesEmptySeries() throws Exception {
        UUID series=series();
        mvc.perform(get(url(profile,series))).andExpect(status().isUnauthorized());
        mvc.perform(get(url(profile,series)).header("Authorization","Bearer "+bearer))
                .andExpect(status().isOk()).andExpect(header().string("Cache-Control","no-store"))
                .andExpect(jsonPath("$.episodeId").isEmpty()).andExpect(jsonPath("$.progress").isEmpty());
        mvc.perform(get(url(UUID.randomUUID(),series)).header("Authorization","Bearer "+bearer)).andExpect(status().isNotFound());
        mvc.perform(get(url(profile,movie)).header("Authorization","Bearer "+bearer)).andExpect(status().isNotFound());
        UUID stranger=UUID.randomUUID();
        jdbc.update("INSERT INTO identity_accounts(id,email,password_hash,role) VALUES (?,?,'unused','VIEWER')",stranger,stranger+"@example.test");
        jdbc.update("UPDATE identity_profiles SET account_id=? WHERE id=?",stranger,foreign);
        mvc.perform(get(url(foreign,series)).header("Authorization","Bearer "+bearer)).andExpect(status().isNotFound());
    }
    private UUID series() {
        UUID id=UUID.randomUUID();
        jdbc.update("INSERT INTO catalog_movies(id,title,published,content_type) VALUES (?,'Series',true,'SERIES')",id);
        return id;
    }
    private UUID episode(UUID series,int seasonNumber,int number,boolean published) {
        UUID season=UUID.randomUUID(), id=UUID.randomUUID();
        jdbc.update("INSERT INTO catalog_seasons(id,series_id,number,title) VALUES (?,?,?,'Season')",season,series,seasonNumber);
        jdbc.update("INSERT INTO catalog_movies(id,title,published,content_type) VALUES (?,'Episode',?,'EPISODE')",id,published);
        jdbc.update("INSERT INTO catalog_episodes(id,series_id,season_id,number) VALUES (?,?,?,?)",id,series,season,number);
        return id;
    }
    private void progress(UUID profileId,UUID episode,double position,boolean completed) {
        jdbc.update("""
            INSERT INTO activity_watch_progress(profile_id,movie_id,asset_id,manifest_key,session_id,write_epoch,position_seconds,duration_seconds,completed)
            VALUES (?,?,?,'fixture/master.m3u8',?,?,?,600,?)
            ON CONFLICT(profile_id,movie_id) DO UPDATE SET position_seconds=excluded.position_seconds,completed=excluded.completed,updated_at=clock_timestamp()
            """,profileId,episode,UUID.randomUUID(),UUID.randomUUID(),UUID.randomUUID(),position,completed);
    }
    private String url(UUID profileId,UUID series) { return "/api/v1/profiles/"+profileId+"/series/"+series+"/resume"; }
    private void resume(UUID profileId,UUID series,UUID expected,int position) throws Exception {
        mvc.perform(get(url(profileId,series)).header("Authorization","Bearer "+bearer))
                .andExpect(status().isOk()).andExpect(header().string("Cache-Control","no-store"))
                .andExpect(jsonPath("$.seriesId").value(series.toString()))
                .andExpect(jsonPath("$.episodeId").value(expected.toString())).andExpect(jsonPath("$.positionSeconds").value(position));
    }
}
