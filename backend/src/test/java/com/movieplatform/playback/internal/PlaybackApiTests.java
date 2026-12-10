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
@Import(TestcontainersConfiguration.class)
class PlaybackApiTests {
    static final String ROOT="/api/v1/playback/sessions",EDGE="public-fixture-delivery-edge-key-0000001";
    @Autowired MockMvc mvc;
    @Autowired JdbcTemplate jdbc;
    @Autowired JsonMapper json;
    @Autowired IdentityProfiles profiles;
    @Autowired org.springframework.transaction.PlatformTransactionManager transactions;
    UUID account,profile,other,movie,asset,attempt;
    String email,bearer,prefix;
    @BeforeEach void fixture() throws Exception {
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
    int createStatus(String access,RequestPostProcessor csrf) throws Exception { return mvc.perform(post(ROOT).with(csrf).header("Authorization","Bearer "+access).contentType("application/json").content(input())).andReturn().getResponse().getStatus(); }
    org.springframework.mock.web.MockHttpServletResponse start(String access) throws Exception { return mvc.perform(post(ROOT).with(csrf()).header("Authorization","Bearer "+access).contentType("application/json").content(input())).andExpect(status().isCreated()).andReturn().getResponse(); }
    void denied(int status) throws Exception { mvc.perform(post(ROOT).with(csrf()).header("Authorization","Bearer "+bearer).contentType("application/json").content(input())).andExpect(status().is(status)).andExpect(header().string("Cache-Control","no-store")); }
    String input() { return "{\"profileId\":\""+profile+"\",\"movieId\":\""+movie+"\"}"; }
    Cookie cookie(org.springframework.mock.web.MockHttpServletResponse response) { String pair=response.getHeader("Set-Cookie").split(";",2)[0]; return new Cookie("movie-viewer",pair.substring(pair.indexOf('=')+1)); }
    void authorize(Cookie cookie,int status) throws Exception { mvc.perform(get("/internal/media/authorize").cookie(cookie).header("X-Media-Edge",EDGE).header("X-Media-Path",prefix+"master.m3u8")).andExpect(status().is(status)); }
    String login() throws Exception { var response=mvc.perform(post("/api/v1/auth/login").with(csrf()).contentType("application/json").content(json.writeValueAsString(java.util.Map.of("email",email,"password","A-long-test-password-42")))).andExpect(status().isOk()).andReturn().getResponse(); return json.readTree(response.getContentAsString()).get("accessToken").asText(); }
    RequestPostProcessor csrf() throws Exception { var response=mvc.perform(get("/api/v1/auth/csrf")).andExpect(status().isOk()).andReturn().getResponse(); Cookie cookie=response.getCookie("movie-csrf"); String token=json.readTree(response.getContentAsString()).get("token").asText(); return request->{request.setCookies(cookie); request.addHeader("X-CSRF-TOKEN",token);return request;}; }
}
