package com.movieplatform.playback.internal;

import com.movieplatform.TestcontainersConfiguration;
import com.movieplatform.identity.IdentityProfiles;
import jakarta.servlet.http.Cookie;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.context.annotation.Import;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.RequestPostProcessor;
import tools.jackson.databind.json.JsonMapper;
import java.util.UUID;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;
import static org.assertj.core.api.Assertions.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

@SpringBootTest(properties={"movie.identity.jwt-secret=public-test-fixture-signing-key-not-for-production","movie.identity.cookie-secure=false",
        "movie.media.delivery-signing-key=public-fixture-delivery-signing-key-0001","movie.media.edge-secret=public-fixture-delivery-edge-key-0000001"})
@AutoConfigureMockMvc
@ActiveProfiles("api")
@Import({TestcontainersConfiguration.class,PlaybackApiTests.FailureConfiguration.class})
class PlaybackApiTests {
    static final String ROOT="/api/v1/playback/sessions",EDGE="public-fixture-delivery-edge-key-0000001";
    @Autowired MockMvc mvc;
    @Autowired JdbcTemplate jdbc;
    @Autowired JsonMapper json;
    @Autowired IdentityProfiles profiles;
    @Autowired PlaybackSessions sessions;
    @Autowired StartFailureProbe startFailure;
    @Autowired org.springframework.transaction.PlatformTransactionManager transactions;
    UUID account,profile,other,movie,asset,attempt;
    String email,bearer,prefix;
    @BeforeEach void fixture() throws Exception {
        startFailure.profile=null;
        account=UUID.randomUUID(); profile=UUID.randomUUID(); other=UUID.randomUUID(); movie=UUID.randomUUID(); asset=UUID.randomUUID(); attempt=UUID.randomUUID();
        email=account+"@example.test"; prefix="/media/hls/"+asset+"/"+attempt+"/";
        jdbc.update("INSERT INTO identity_accounts(id,email,password_hash,role,email_verified) VALUES (?,?,?,'VIEWER',true)",account,email,"{bcrypt}"+new BCryptPasswordEncoder(4).encode("A-long-test-password-42"));
        jdbc.update("INSERT INTO identity_profiles(id,account_id,slot,name) VALUES (?,?,1,'Main'),(?,?,2,'Other')",profile,account,other,account);
        jdbc.update("INSERT INTO catalog_movies(id,title,published) VALUES (?,'Sintel',true)",movie);
        jdbc.update("INSERT INTO media_assets(id,movie_id,created_by,state,expected_bytes,content_type,object_key,verified_etag,uploaded_at,playable,manifest_key) VALUES (?,?,?,'ready',4,'video/mp4',?,'etag',CURRENT_TIMESTAMP,true,?)",asset,movie,account,"originals/"+asset+".mp4","hls/"+asset+"/"+attempt+"/master.m3u8");
        jdbc.update("INSERT INTO billing_accounts(account_id,checkout_id,checkout_expires_at,status,period_end) VALUES (?,?,CURRENT_TIMESTAMP+INTERVAL '1 hour','active',CURRENT_TIMESTAMP+INTERVAL '1 day')",account,UUID.randomUUID());
        bearer=login();
    }
    @Test void createsPrivateSessionAndCookieOnlyAfterBearerCsrfAndGates() throws Exception {
        mvc.perform(post(ROOT).with(csrf()).contentType("application/json").content(input())).andExpect(status().isUnauthorized());
        mvc.perform(post(ROOT).header("Authorization","Bearer "+bearer).contentType("application/json").content(input())).andExpect(status().isForbidden());
        var response=start(bearer);
        assertThat(response.getHeader("Cache-Control")).isEqualTo("no-store");
        assertThat(response.getHeader("Set-Cookie")).contains("movie-viewer=","HttpOnly","SameSite=Strict","Path="+prefix).doesNotContain("Domain=");
        assertThat(json.readTree(response.getContentAsString()).get("manifestUrl").asText()).isEqualTo(prefix+"master.m3u8");
        authorize(cookie(response),204);
    }
    @Test void unverifiedFreeForeignDraftAndUnreadyRequestsFailClosed() throws Exception {
        jdbc.update("UPDATE identity_accounts SET email_verified=false WHERE id=?",account); denied(403);
        jdbc.update("UPDATE identity_accounts SET email_verified=true WHERE id=?",account);
        jdbc.update("UPDATE billing_accounts SET status='canceled' WHERE account_id=?",account); denied(403);
        jdbc.update("UPDATE billing_accounts SET status='active',period_end=CURRENT_TIMESTAMP-INTERVAL '1 second' WHERE account_id=?",account); denied(403);
        jdbc.update("UPDATE billing_accounts SET period_end=CURRENT_TIMESTAMP+INTERVAL '1 day' WHERE account_id=?",account);
        UUID actual=profile; profile=UUID.randomUUID(); denied(404); profile=actual;
        jdbc.update("UPDATE catalog_movies SET published=false WHERE id=?",movie); denied(404);
        jdbc.update("UPDATE catalog_movies SET published=true WHERE id=?",movie);
        jdbc.update("UPDATE media_assets SET state='failed',playable=false WHERE id=?",asset); denied(404);
    }
    @Test void fullSeriesPlaybackIsRejectedButPublishedSeriesTrailersRemainPlayable() throws Exception {
        jdbc.update("UPDATE catalog_movies SET content_type='SERIES' WHERE id=?",movie);
        denied(404);
        trailerFixture();
        jdbc.update("UPDATE billing_accounts SET status='canceled' WHERE account_id=?",account);
        var response=startMode("TRAILER");
        authorize(cookie(response),204);
        String id=json.readTree(response.getContentAsString()).get("id").asText();
        mvc.perform(post(ROOT+"/"+id+"/renew").with(csrf()).header("Authorization","Bearer "+bearer)).andExpect(status().isOk());
    }
    @Test void parentPublicationGatesEpisodeStartRenewalAndExistingDeliveryCapability() throws Exception {
        UUID series=UUID.randomUUID(),season=UUID.randomUUID();
        jdbc.update("INSERT INTO catalog_movies(id,title,published,content_type) VALUES (?,'Parent',true,'SERIES')",series);
        jdbc.update("INSERT INTO catalog_seasons(id,series_id,number,title) VALUES (?,?,1,'Season')",season,series);
        jdbc.update("UPDATE catalog_movies SET content_type='EPISODE' WHERE id=?",movie);
        jdbc.update("INSERT INTO catalog_episodes(id,series_id,season_id,number) VALUES (?,?,?,1)",movie,series,season);
        var response=start(bearer);
        String id=json.readTree(response.getContentAsString()).get("id").asText();
        authorize(cookie(response),204);
        jdbc.update("UPDATE catalog_movies SET published=false WHERE id=?",series);
        denied(404);
        mvc.perform(post(ROOT+"/"+id+"/renew").with(csrf()).header("Authorization","Bearer "+bearer)).andExpect(status().isNotFound());
        authorize(cookie(response),403);
        jdbc.update("UPDATE catalog_movies SET published=true WHERE id=?",series);
        mvc.perform(post(ROOT+"/"+id+"/renew").with(csrf()).header("Authorization","Bearer "+bearer)).andExpect(status().isOk());
    }
    @Test void fullSeriesLegacySessionCannotRenewOrAuthorizeDelivery() throws Exception {
        var response=start(bearer);
        String id=json.readTree(response.getContentAsString()).get("id").asText();
        jdbc.update("UPDATE catalog_movies SET content_type='SERIES' WHERE id=?",movie);
        mvc.perform(post(ROOT+"/"+id+"/renew").with(csrf()).header("Authorization","Bearer "+bearer)).andExpect(status().isNotFound());
        authorize(cookie(response),403);
    }

    @Test void repeatedStartReusesDeviceAndRenewalIsBoundToItsIdentitySession() throws Exception {
        var first=start(bearer); String id=json.readTree(first.getContentAsString()).get("id").asText();
        assertThat(json.readTree(start(bearer).getContentAsString()).get("id").asText()).isEqualTo(id);
        mvc.perform(post(ROOT+"/"+id+"/renew").with(csrf()).header("Authorization","Bearer "+bearer)).andExpect(status().isOk());
        String otherDevice=login();
        mvc.perform(post(ROOT+"/"+id+"/renew").with(csrf()).header("Authorization","Bearer "+otherDevice)).andExpect(status().isNotFound());
        mvc.perform(delete(ROOT+"/"+id).with(csrf()).header("Authorization","Bearer "+otherDevice)).andExpect(status().isNoContent());
        authorize(cookie(first),204);
    }
    @Test void replacingSameDeviceProfileInvalidatesTheOldSession() throws Exception {
        var first=start(bearer); String oldId=json.readTree(first.getContentAsString()).get("id").asText();
        profile=other; var replacement=start(bearer);
        assertThat(json.readTree(replacement.getContentAsString()).get("id").asText()).isNotEqualTo(oldId);
        authorize(cookie(first),403); authorize(cookie(replacement),204);
        assertThat(jdbc.queryForObject("SELECT count(*) FROM playback_sessions WHERE account_id=?",Integer.class,account)).isEqualTo(1);
    }
    @Test void identitySessionExpiryRevokesStillUnexpiredPlayback() throws Exception {
        var first=start(bearer);
        jdbc.update("UPDATE identity_sessions SET expires_at=clock_timestamp()-INTERVAL '1 second' WHERE account_id=?",account);
        authorize(cookie(first),403);
    }
    @Test void threeConcurrentDevicesAdmitExactlyTwo() throws Exception {
        String second=login(),third=login();
        var one=csrf(); var two=csrf(); var three=csrf();
        try(var pool=Executors.newFixedThreadPool(3)) {
            var a=pool.submit(()->createStatus(bearer,one)); var b=pool.submit(()->createStatus(second,two)); var c=pool.submit(()->createStatus(third,three));
            assertThat(java.util.List.of(a.get(15,TimeUnit.SECONDS),b.get(15,TimeUnit.SECONDS),c.get(15,TimeUnit.SECONDS))).containsExactlyInAnyOrder(201,201,409);
        }
    }
    @Test void closeAndExpiryDenyOldCapabilitiesAndReleaseSlots() throws Exception {
        var first=start(bearer); String id=json.readTree(first.getContentAsString()).get("id").asText();
        for(int i=0;i<2;i++) mvc.perform(delete(ROOT+"/"+id).with(csrf()).header("Authorization","Bearer "+bearer)).andExpect(status().isNoContent());
        authorize(cookie(first),403);
        mvc.perform(get("/internal/media/content").cookie(cookie(first)).header("X-Media-Edge",EDGE).header("X-Media-Path",prefix+"master.m3u8")).andExpect(status().isForbidden());
        var next=start(bearer); String nextId=json.readTree(next.getContentAsString()).get("id").asText();
        jdbc.update("UPDATE playback_sessions SET expires_at=clock_timestamp()-INTERVAL '1 second' WHERE id=?",UUID.fromString(nextId));
        authorize(cookie(next),403);
        mvc.perform(post(ROOT+"/"+nextId+"/renew").with(csrf()).header("Authorization","Bearer "+bearer)).andExpect(status().isNotFound());
    }
    @Test void liveEntitlementVerificationPublicationAndLogoutAreRecheckedForMedia() throws Exception {
        var first=start(bearer); var cookie=cookie(first);
        jdbc.update("UPDATE billing_accounts SET status='canceled' WHERE account_id=?",account); authorize(cookie,403);
        jdbc.update("UPDATE billing_accounts SET status='active' WHERE account_id=?",account); authorize(cookie,204);
        jdbc.update("UPDATE identity_accounts SET email_verified=false WHERE id=?",account); authorize(cookie,403);
        jdbc.update("UPDATE identity_accounts SET email_verified=true WHERE id=?",account);
        jdbc.update("UPDATE catalog_movies SET published=false WHERE id=?",movie); authorize(cookie,403);
        jdbc.update("UPDATE catalog_movies SET published=true WHERE id=?",movie);
        mvc.perform(post("/api/v1/auth/logout-all").with(csrf()).header("Authorization","Bearer "+bearer)).andExpect(status().isNoContent());
        authorize(cookie,403);
    }
    @Test void deletingProfileRevokesMediaAndClearsItsSessions() throws Exception {
        profile=other; var first=start(bearer);
        new org.springframework.transaction.support.TransactionTemplate(transactions).executeWithoutResult(tx->{ profiles.delete(account,profile); tx.setRollbackOnly(); });
        authorize(cookie(first),204);
        profiles.delete(account,profile);
        assertThat(jdbc.queryForObject("SELECT count(*) FROM playback_sessions WHERE profile_id=?",Integer.class,profile)).isZero();
        authorize(cookie(first),403);
    }
    @Test void renewalBlockedPastExpiryCannotResurrectItsLease() throws Exception {
        var first=start(bearer); UUID id=UUID.fromString(json.readTree(first.getContentAsString()).get("id").asText());
        var csrf=csrf();
        try(var lock=jdbc.getDataSource().getConnection(); var pool=Executors.newSingleThreadExecutor()) {
            lock.setAutoCommit(false);
            try(var statement=lock.prepareStatement("SELECT id FROM identity_accounts WHERE id=? FOR UPDATE")) { statement.setObject(1,account); statement.executeQuery().close(); }
            var renewing=pool.submit(()->mvc.perform(post(ROOT+"/"+id+"/renew").with(csrf).header("Authorization","Bearer "+bearer)).andReturn().getResponse().getStatus());
            try {
                long until=System.nanoTime()+TimeUnit.SECONDS.toNanos(5); boolean blocked=false;
                while(System.nanoTime()<until) {
                    blocked=Boolean.TRUE.equals(jdbc.queryForObject("SELECT EXISTS(SELECT 1 FROM pg_stat_activity WHERE pid<>pg_backend_pid() AND wait_event_type='Lock' AND query LIKE '%identity_accounts%')",Boolean.class));
                    if(blocked) break;
                    Thread.sleep(10);
                }
                assertThat(blocked).isTrue();
                jdbc.update("UPDATE playback_sessions SET expires_at=clock_timestamp()-INTERVAL '1 second' WHERE id=?",id);
            } finally { lock.commit(); }
            assertThat(renewing.get(10,TimeUnit.SECONDS)).isEqualTo(404);
        }
        authorize(cookie(first),403);
    }
    @Test void viewerGrantCannotBeForgedOrUsedForAnotherAssetOrAsAdmin() throws Exception {
        var first=start(bearer); var cookie=cookie(first);
        authorize(new Cookie("movie-viewer",cookie.getValue().substring(0,cookie.getValue().length()-2)+"XX"),403);
        authorize(new Cookie("movie-media",cookie.getValue()),403);
        mvc.perform(get("/internal/media/authorize").cookie(cookie).header("X-Media-Edge",EDGE).header("X-Media-Path",prefix.replace(asset.toString(),UUID.randomUUID().toString())+"master.m3u8")).andExpect(status().isForbidden());
    }
    @Test void freeTrailerUsesItsOwnSourceAndCannotAuthorizeFullMediaOrProgress() throws Exception {
        var full=start(bearer); var saved=json.readTree(full.getContentAsString());
        progress(saved,1,42,100,204);
        UUID fullAsset=asset; String fullPrefix=prefix;
        trailerFixture();
        jdbc.update("UPDATE billing_accounts SET status='canceled' WHERE account_id=?",account);
        denied(403);
        var trailer=startMode("TRAILER"); var binding=json.readTree(trailer.getContentAsString());
        assertThat(binding.get("mode").asText()).isEqualTo("TRAILER");
        assertThat(binding.get("assetId").asText()).isEqualTo(asset.toString());
        assertThat(binding.get("writeEpoch").isNull()).isTrue();
        authorize(cookie(trailer),204);
        mvc.perform(get("/internal/media/authorize").cookie(cookie(trailer)).header("X-Media-Edge",EDGE).header("X-Media-Path",fullPrefix+"master.m3u8")).andExpect(status().isForbidden());
        mvc.perform(post(ROOT+"/"+binding.get("id").asText()+"/renew").with(csrf()).header("Authorization","Bearer "+bearer))
                .andExpect(status().isOk()).andExpect(jsonPath("$.mode").value("TRAILER")).andExpect(jsonPath("$.assetId").value(asset.toString()));
        mvc.perform(put(progressPath()).with(csrf()).header("Authorization","Bearer "+bearer).contentType("application/json")
                .content("{\"sessionId\":\""+binding.get("id").asText()+"\",\"writeEpoch\":\""+saved.get("writeEpoch").asText()+"\",\"sequence\":2,\"positionSeconds\":80,\"durationSeconds\":100}"))
                .andExpect(status().isNotFound());
        mvc.perform(get(progressPath()).header("Authorization","Bearer "+bearer)).andExpect(status().isOk()).andExpect(jsonPath("$.positionSeconds").value(42));
        assertThat(jdbc.queryForObject("SELECT asset_id FROM activity_watch_progress WHERE profile_id=? AND movie_id=?",UUID.class,profile,movie)).isEqualTo(fullAsset);
    }
    @Test void liveTrailerKindChangeRevokesDeliveryAndRenewal() throws Exception {
        trailerFixture(); var trailer=startMode("TRAILER"); var id=json.readTree(trailer.getContentAsString()).get("id").asText();
        jdbc.update("UPDATE media_assets SET kind='FULL' WHERE id=?",asset);
        authorize(cookie(trailer),403);
        mvc.perform(post(ROOT+"/"+id+"/renew").with(csrf()).header("Authorization","Bearer "+bearer)).andExpect(status().isNotFound());
    }
    @Test void qualifiedViewsRequireAcceptedFullProgressAndCannotBeInflatedByRestartsOrOldWriters() throws Exception {
        var binding=json.readTree(start(bearer).getContentAsString());
        assertThat(jdbc.queryForObject("SELECT count(*) FROM activity_qualified_views WHERE profile_id=?",Long.class,profile)).isZero();
        progress(binding,1,900,3600,204); // seeking/resuming at minute 15 is not fifteen minutes watched
        assertThat(jdbc.queryForObject("SELECT count(*) FROM activity_qualified_views WHERE profile_id=?",Long.class,profile)).isZero();
        jdbc.update("UPDATE activity_watch_progress SET view_seconds=20,view_position_seconds=900,view_observed_at=clock_timestamp()-INTERVAL '10 seconds' WHERE profile_id=? AND movie_id=?",profile,movie);
        progress(binding,2,910,3600,204);
        assertThat(jdbc.queryForObject("SELECT count(*) FROM activity_qualified_views WHERE profile_id=?",Long.class,profile)).isEqualTo(1);
        var before=jdbc.queryForMap("SELECT * FROM activity_watch_progress WHERE profile_id=? AND movie_id=?",profile,movie);
        progress(binding,2,950,3600,204);
        assertThat(jdbc.queryForMap("SELECT * FROM activity_watch_progress WHERE profile_id=? AND movie_id=?",profile,movie)).isEqualTo(before);
        var current=json.readTree(start(bearer).getContentAsString());
        assertThat(jdbc.queryForObject("SELECT view_seconds FROM activity_watch_progress WHERE profile_id=? AND movie_id=?",Double.class,profile,movie)).isZero();
        progress(binding,3,950,3600,409);
        progress(current,1,910,3600,204);
        assertThat(jdbc.queryForObject("SELECT count(*) FROM activity_qualified_views WHERE profile_id=?",Long.class,profile)).isEqualTo(1);
        mvc.perform(delete("/api/v1/profiles/"+profile+"/watch-history").with(csrf()).header("Authorization","Bearer "+bearer)).andExpect(status().isNoContent());
        assertThat(jdbc.queryForObject("SELECT count(*) FROM activity_qualified_views WHERE profile_id=?",Long.class,profile)).isEqualTo(1);
    }
    @Test void progressAcceptsBackwardSeekButIgnoresDuplicateAndStaleSequences() throws Exception {
        var binding=json.readTree(start(bearer).getContentAsString());
        progress(binding,1,70,100,204); progress(binding,3,20,100,204);
        var timestamp=jdbc.queryForObject("SELECT updated_at FROM activity_watch_progress WHERE profile_id=? AND movie_id=?",java.sql.Timestamp.class,profile,movie);
        progress(binding,3,90,100,204); progress(binding,2,80,100,204);
        mvc.perform(get(progressPath()).header("Authorization","Bearer "+bearer)).andExpect(status().isOk()).andExpect(jsonPath("$.positionSeconds").value(20));
        assertThat(jdbc.queryForObject("SELECT updated_at FROM activity_watch_progress WHERE profile_id=? AND movie_id=?",java.sql.Timestamp.class,profile,movie)).isEqualTo(timestamp);
    }
    @Test void sameDeviceRestartFencesOldEpochAndRenewalPreservesNewestWriterAndPosition() throws Exception {
        var old=json.readTree(start(bearer).getContentAsString()); progress(old,1,42,100,204);
        var current=json.readTree(start(bearer).getContentAsString());
        assertThat(current.get("id").asText()).isEqualTo(old.get("id").asText());
        assertThat(current.get("writeEpoch").asText()).isNotEqualTo(old.get("writeEpoch").asText());
        progress(old,2,80,100,409); progress(current,1,30,100,204);
        mvc.perform(post(ROOT+"/"+current.get("id").asText()+"/renew").with(csrf()).header("Authorization","Bearer "+bearer))
                .andExpect(status().isOk()).andExpect(jsonPath("$.writeEpoch").isEmpty());
        progress(current,2,35,100,204);
        mvc.perform(get(progressPath()).header("Authorization","Bearer "+bearer)).andExpect(status().isOk()).andExpect(jsonPath("$.positionSeconds").value(35));
    }
    @Test void newerDeviceFencesPreviousProgressWriter() throws Exception {
        var old=json.readTree(start(bearer).getContentAsString()); progress(old,1,42,100,204);
        var current=json.readTree(start(login()).getContentAsString());
        assertThat(current.get("id").asText()).isNotEqualTo(old.get("id").asText());
        progress(old,2,80,100,409);
        mvc.perform(get(progressPath()).header("Authorization","Bearer "+bearer)).andExpect(status().isOk()).andExpect(jsonPath("$.positionSeconds").value(42)).andExpect(jsonPath("$.writeEpoch").value(current.get("writeEpoch").asText()));
    }
    @Test void progressRejectsInvalidNumericInputsWithoutChangingAcknowledgedPosition() throws Exception {
        var binding=json.readTree(start(bearer).getContentAsString()); progress(binding,1,42,100,204);
        for(String values:java.util.List.of("0,10,100","-1,10,100","2147483648,10,100","1.5,10,100","2,-1,100","2,101,100","2,0,0","2,0,86401","2,1e309,100","2,10,1e309","null,10,100","2,null,100","2,10,null")) {
            String[] numbers=values.split(",");
            mvc.perform(put(progressPath()).with(csrf()).header("Authorization","Bearer "+bearer).contentType("application/json")
                    .content(progressInput(binding,numbers[0],numbers[1],numbers[2]))).andExpect(status().isBadRequest());
        }
        mvc.perform(get(progressPath()).header("Authorization","Bearer "+bearer)).andExpect(status().isOk()).andExpect(jsonPath("$.positionSeconds").value(42));
    }
    @Test void completionAtNinetyFivePercentLeavesContinueWatchingAndBackwardSeekRestoresIt() throws Exception {
        var binding=json.readTree(start(bearer).getContentAsString()); progress(binding,1,94,100,204);
        mvc.perform(get("/api/v1/profiles/"+profile+"/continue-watching").header("Authorization","Bearer "+bearer)).andExpect(status().isOk()).andExpect(jsonPath("$.items.length()").value(1));
        progress(binding,2,95,100,204);
        mvc.perform(get(progressPath()).header("Authorization","Bearer "+bearer)).andExpect(status().isOk()).andExpect(jsonPath("$.completed").value(true));
        mvc.perform(get("/api/v1/profiles/"+profile+"/continue-watching").header("Authorization","Bearer "+bearer)).andExpect(status().isOk()).andExpect(jsonPath("$.items.length()").value(0));
        progress(binding,3,20,100,204);
        mvc.perform(get("/api/v1/profiles/"+profile+"/continue-watching").header("Authorization","Bearer "+bearer)).andExpect(status().isOk()).andExpect(jsonPath("$.items.length()").value(1));
    }
    @Test void progressRequiresCsrfOwnershipAndLivePremiumWhileFreeHistoryRemainsReadable() throws Exception {
        var binding=json.readTree(start(bearer).getContentAsString()); progress(binding,1,42,100,204);
        String body=progressInput(binding,"2","50","100");
        mvc.perform(put(progressPath()).header("Authorization","Bearer "+bearer).contentType("application/json").content(body)).andExpect(status().isForbidden());
        mvc.perform(get(progressPath())).andExpect(status().isUnauthorized());
        UUID owned=profile; profile=other; progress(binding,2,50,100,404); profile=owned;
        jdbc.update("UPDATE billing_accounts SET status='canceled' WHERE account_id=?",account); progress(binding,2,50,100,403);
        mvc.perform(get(progressPath()).header("Authorization","Bearer "+bearer)).andExpect(status().isOk()).andExpect(header().string("Cache-Control","no-store")).andExpect(jsonPath("$.positionSeconds").value(42));
    }
    @Test void profileDeletionRollbackRestoresProgressAndCommittedDeletionBlocksLateWrites() throws Exception {
        profile=other; var response=start(bearer); var binding=json.readTree(response.getContentAsString()); progress(binding,1,42,100,204);
        new org.springframework.transaction.support.TransactionTemplate(transactions).executeWithoutResult(tx->{ profiles.delete(account,profile); tx.setRollbackOnly(); });
        progress(binding,2,43,100,204); authorize(cookie(response),204);
        profiles.delete(account,profile); progress(binding,3,80,100,404);
        assertThat(jdbc.queryForObject("SELECT count(*) FROM activity_watch_progress WHERE profile_id=?",Integer.class,profile)).isZero();
    }
    @Test void failingStartListenerRollsBackSessionReplacementAndProgressWriterInitialization() throws Exception {
        var response=start(bearer); var binding=json.readTree(response.getContentAsString()); progress(binding,1,42,100,204);
        var before=jdbc.queryForMap("SELECT * FROM activity_watch_progress WHERE profile_id=? AND movie_id=?",profile,movie);
        UUID login=jdbc.queryForObject("SELECT id FROM identity_sessions WHERE account_id=?",UUID.class,account);
        startFailure.profile=profile;
        assertThatThrownBy(()->sessions.create(account,login,profile,movie)).isInstanceOf(IllegalStateException.class);
        assertThat(jdbc.queryForMap("SELECT * FROM activity_watch_progress WHERE profile_id=? AND movie_id=?",profile,movie)).isEqualTo(before);
        authorize(cookie(response),204); progress(binding,2,43,100,204);
    }
    @Test void newSourceGenerationResetsProgressAndFencesPreviousEpoch() throws Exception {
        var old=json.readTree(start(bearer).getContentAsString()); progress(old,1,42,100,204);
        attempt=UUID.randomUUID();
        jdbc.update("UPDATE media_assets SET manifest_key=? WHERE id=?","hls/"+asset+"/"+attempt+"/master.m3u8",asset);
        var current=json.readTree(start(bearer).getContentAsString());
        mvc.perform(get(progressPath()).header("Authorization","Bearer "+bearer)).andExpect(status().isOk()).andExpect(jsonPath("$.positionSeconds").value(0)).andExpect(jsonPath("$.durationSeconds").value(0)).andExpect(jsonPath("$.completed").value(false));
        progress(old,2,80,100,409); progress(current,1,10,100,204);
    }
    @Test void profilesKeepIndependentProgressForTheSameMovie() throws Exception {
        var first=json.readTree(start(bearer).getContentAsString()); progress(first,1,42,100,204);
        UUID main=profile; profile=other;
        var second=json.readTree(start(bearer).getContentAsString()); progress(second,1,15,100,204);
        mvc.perform(get(progressPath()).header("Authorization","Bearer "+bearer)).andExpect(status().isOk()).andExpect(jsonPath("$.positionSeconds").value(15));
        profile=main;
        mvc.perform(get(progressPath()).header("Authorization","Bearer "+bearer)).andExpect(status().isOk()).andExpect(jsonPath("$.positionSeconds").value(42));
    }
    @Test void checkpointWaitingBehindProfileDeletionCannotRecreateProgress() throws Exception {
        profile=other; var binding=json.readTree(start(bearer).getContentAsString()); progress(binding,1,42,100,204);
        var deleted=new java.util.concurrent.CountDownLatch(1); var release=new java.util.concurrent.CountDownLatch(1);
        var csrf=csrf();
        try(var pool=Executors.newFixedThreadPool(2)) {
            var deletion=pool.submit(()->new org.springframework.transaction.support.TransactionTemplate(transactions).executeWithoutResult(tx->{
                profiles.delete(account,profile); deleted.countDown();
                try { assertThat(release.await(15,TimeUnit.SECONDS)).isTrue(); } catch(InterruptedException failure) { Thread.currentThread().interrupt(); throw new IllegalStateException(failure); }
            }));
            try {
                assertThat(deleted.await(10,TimeUnit.SECONDS)).isTrue();
                var saving=pool.submit(()->mvc.perform(put(progressPath()).with(csrf).header("Authorization","Bearer "+bearer).contentType("application/json").content(progressInput(binding,"2","80","100"))).andReturn().getResponse().getStatus());
                long until=System.nanoTime()+TimeUnit.SECONDS.toNanos(5); boolean blocked=false;
                while(System.nanoTime()<until) {
                    blocked=Boolean.TRUE.equals(jdbc.queryForObject("SELECT EXISTS(SELECT 1 FROM pg_stat_activity WHERE pid<>pg_backend_pid() AND wait_event_type='Lock' AND query LIKE '%identity_accounts%')",Boolean.class));
                    if(blocked) break;
                    Thread.sleep(10);
                }
                assertThat(blocked).isTrue(); release.countDown(); deletion.get(10,TimeUnit.SECONDS);
                assertThat(saving.get(10,TimeUnit.SECONDS)).isEqualTo(404);
            } finally { release.countDown(); }
        }
        assertThat(jdbc.queryForObject("SELECT count(*) FROM activity_watch_progress WHERE profile_id=?",Integer.class,profile)).isZero();
    }
    @org.springframework.boot.test.context.TestConfiguration(proxyBeanMethods=false)
    static class FailureConfiguration {
        @org.springframework.context.annotation.Bean StartFailureProbe startFailureProbe() { return new StartFailureProbe(); }
    }
    static class StartFailureProbe {
        volatile UUID profile;
        @org.springframework.context.event.EventListener @org.springframework.core.annotation.Order(Integer.MAX_VALUE)
        public void started(com.movieplatform.playback.PlaybackStarted event) {
            if(event.profileId().equals(profile)) throw new IllegalStateException("fixture start listener failure");
        }
    }
    void trailerFixture() {
        asset=UUID.randomUUID(); attempt=UUID.randomUUID(); prefix="/media/hls/"+asset+"/"+attempt+"/";
        jdbc.update("INSERT INTO media_assets(id,movie_id,created_by,kind,state,expected_bytes,content_type,object_key,verified_etag,uploaded_at,playable,manifest_key) VALUES (?,?,?,'TRAILER','ready',4,'video/mp4',?,'etag',CURRENT_TIMESTAMP,true,?)",asset,movie,account,"originals/"+asset+".mp4","hls/"+asset+"/"+attempt+"/master.m3u8");
    }
    org.springframework.mock.web.MockHttpServletResponse startMode(String mode) throws Exception { return mvc.perform(post(ROOT).with(csrf()).header("Authorization","Bearer "+bearer).contentType("application/json").content("{\"profileId\":\""+profile+"\",\"movieId\":\""+movie+"\",\"mode\":\""+mode+"\"}")).andExpect(status().isCreated()).andReturn().getResponse(); }
    String progressPath() { return "/api/v1/profiles/"+profile+"/watch-progress/"+movie; }
    String progressInput(tools.jackson.databind.JsonNode binding,String sequence,String position,String duration) { return "{\"sessionId\":\""+binding.get("id").asText()+"\",\"writeEpoch\":\""+binding.get("writeEpoch").asText()+"\",\"sequence\":"+sequence+",\"positionSeconds\":"+position+",\"durationSeconds\":"+duration+"}"; }
    void progress(tools.jackson.databind.JsonNode binding,int sequence,double position,double duration,int expected) throws Exception { mvc.perform(put(progressPath()).with(csrf()).header("Authorization","Bearer "+bearer).contentType("application/json").content(progressInput(binding,Integer.toString(sequence),Double.toString(position),Double.toString(duration)))).andExpect(status().is(expected)); }
    int createStatus(String access,RequestPostProcessor csrf) throws Exception { return mvc.perform(post(ROOT).with(csrf).header("Authorization","Bearer "+access).contentType("application/json").content(input())).andReturn().getResponse().getStatus(); }
    org.springframework.mock.web.MockHttpServletResponse start(String access) throws Exception { return mvc.perform(post(ROOT).with(csrf()).header("Authorization","Bearer "+access).contentType("application/json").content(input())).andExpect(status().isCreated()).andReturn().getResponse(); }
    void denied(int status) throws Exception { mvc.perform(post(ROOT).with(csrf()).header("Authorization","Bearer "+bearer).contentType("application/json").content(input())).andExpect(status().is(status)).andExpect(header().string("Cache-Control","no-store")); }
    String input() { return "{\"profileId\":\""+profile+"\",\"movieId\":\""+movie+"\"}"; }
    Cookie cookie(org.springframework.mock.web.MockHttpServletResponse response) { String pair=response.getHeader("Set-Cookie").split(";",2)[0]; return new Cookie("movie-viewer",pair.substring(pair.indexOf('=')+1)); }
    void authorize(Cookie cookie,int status) throws Exception { mvc.perform(get("/internal/media/authorize").cookie(cookie).header("X-Media-Edge",EDGE).header("X-Media-Path",prefix+"master.m3u8")).andExpect(status().is(status)); }
    String login() throws Exception { var response=mvc.perform(post("/api/v1/auth/login").with(csrf()).contentType("application/json").content(json.writeValueAsString(java.util.Map.of("email",email,"password","A-long-test-password-42")))).andExpect(status().isOk()).andReturn().getResponse(); return json.readTree(response.getContentAsString()).get("accessToken").asText(); }
    RequestPostProcessor csrf() throws Exception { var response=mvc.perform(get("/api/v1/auth/csrf")).andExpect(status().isOk()).andReturn().getResponse(); Cookie cookie=response.getCookie("movie-csrf"); String token=json.readTree(response.getContentAsString()).get("token").asText(); return request->{request.setCookies(cookie); request.addHeader("X-CSRF-TOKEN",token);return request;}; }
}
