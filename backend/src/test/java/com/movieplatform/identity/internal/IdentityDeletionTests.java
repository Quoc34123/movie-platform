package com.movieplatform.identity.internal;

import com.movieplatform.TestcontainersConfiguration;
import com.movieplatform.identity.AccountDeletionParticipant;
import com.movieplatform.identity.AccountDeletionRequested;
import com.movieplatform.identity.IdentityProfiles;
import com.movieplatform.identity.IdentityRuleViolation;
import com.movieplatform.identity.ProfileDeleted;
import com.movieplatform.jobs.JobQueue;
import jakarta.servlet.http.Cookie;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Import;
import org.springframework.context.event.EventListener;
import org.springframework.core.annotation.Order;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.bean.override.mockito.MockitoSpyBean;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.RequestPostProcessor;
import org.springframework.transaction.support.TransactionSynchronizationManager;
import tools.jackson.databind.json.JsonMapper;
import java.util.UUID;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;
import static org.assertj.core.api.Assertions.*;
import static org.mockito.ArgumentMatchers.argThat;
import static org.mockito.Mockito.doThrow;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

@SpringBootTest(properties={"movie.identity.jwt-secret=public-test-fixture-signing-key-not-for-production","movie.identity.cookie-secure=false",
        "movie.media.delivery-signing-key=public-fixture-delivery-signing-key-0001","movie.media.edge-secret=public-fixture-delivery-edge-key-0000001"})
@AutoConfigureMockMvc @ActiveProfiles("api")
@Import({TestcontainersConfiguration.class,IdentityDeletionTests.FailureConfiguration.class})
class IdentityDeletionTests {
    static final String PASSWORD="A-long-test-password-42",ROOT="/api/v1/auth/account";
    @Autowired JdbcTemplate jdbc;
    @Autowired MockMvc mvc;
    @Autowired JsonMapper json;
    @Autowired IdentityDeletion deletion;
    @Autowired IdentityProfiles profiles;
    @Autowired FailureProbe probe;
    @MockitoSpyBean JobQueue jobs;
    UUID account,profile,movie,session,asset;
    String bearer,email;

    @BeforeEach void fixture() throws Exception {
        probe.profile=null; probe.providerFailure=false; probe.deleting=null; probe.release=null;
        account=UUID.randomUUID(); profile=UUID.randomUUID(); movie=UUID.randomUUID(); asset=UUID.randomUUID(); email=account+"@example.test";
        jdbc.update("INSERT INTO identity_accounts(id,email,password_hash,role,email_verified) VALUES (?,?,?,'VIEWER',true)",account,email,"{bcrypt}"+new BCryptPasswordEncoder(4).encode(PASSWORD));
        jdbc.update("INSERT INTO identity_profiles(id,account_id,slot,name) VALUES (?,?,1,'Main')",profile,account);
        jdbc.update("INSERT INTO identity_audit_log(id,account_id,profile_id,event) VALUES (?,?,?,'ACCOUNT_CREATED')",UUID.randomUUID(),account,profile);
        jdbc.update("INSERT INTO catalog_movies(id,title,published) VALUES (?,'Deletion fixture',true)",movie);
        jdbc.update("INSERT INTO media_assets(id,movie_id,created_by,state,expected_bytes,content_type,object_key,verified_etag,uploaded_at,playable,manifest_key) VALUES (?,?,?,'ready',4,'video/mp4',?,'etag',CURRENT_TIMESTAMP,true,?)",asset,movie,account,"originals/"+asset+".mp4","hls/"+asset+"/"+UUID.randomUUID()+"/master.m3u8");
        jdbc.update("INSERT INTO billing_accounts(account_id,checkout_id,checkout_session_id,checkout_url,checkout_expires_at,status,period_end) VALUES (?,?,'cs_test_delete','https://checkout.stripe.com/delete',CURRENT_TIMESTAMP+INTERVAL '1 hour','active',CURRENT_TIMESTAMP+INTERVAL '1 day')",account,UUID.randomUUID());
        var login=mvc.perform(post("/api/v1/auth/login").with(csrf()).contentType("application/json").content(json.writeValueAsString(java.util.Map.of("email",email,"password",PASSWORD)))).andExpect(status().isOk()).andReturn().getResponse();
        bearer=json.readTree(login.getContentAsString()).get("accessToken").asText();
        session=jdbc.queryForObject("SELECT id FROM identity_sessions WHERE account_id=?",UUID.class,account);
        mvc.perform(post("/api/v1/playback/sessions").with(csrf()).header("Authorization","Bearer "+bearer).contentType("application/json")
                .content("{\"profileId\":\""+profile+"\",\"movieId\":\""+movie+"\"}")).andExpect(status().isCreated());
        jdbc.update("INSERT INTO activity_my_list(profile_id,movie_id) VALUES (?,?)",profile,movie);
        UUID token=UUID.randomUUID();
        jdbc.update("INSERT INTO identity_email_tokens(id,account_id,purpose,token_hash,expires_at) VALUES (?,?,'RESET',?,CURRENT_TIMESTAMP+INTERVAL '1 hour')",token,account,token.toString().replace("-","").repeat(2));
        jdbc.update("INSERT INTO identity_email_deliveries(token_id,encrypted_token) VALUES (?,'test-encrypted-delivery')",token);
    }

    @Test void deletionRequiresBearerCsrfCurrentPasswordAndExactConfirmation() throws Exception {
        mvc.perform(delete(ROOT).with(csrf()).contentType("application/json").content(body(PASSWORD,"DELETE"))).andExpect(status().isUnauthorized());
        mvc.perform(delete(ROOT).header("Authorization","Bearer "+bearer).contentType("application/json").content(body(PASSWORD,"DELETE"))).andExpect(status().isForbidden());
        request("wrong-password","DELETE",400); request(PASSWORD,"delete",400); request(PASSWORD,"",400);
        assertLocalRows(true);
    }
    @Test void adminAndRevokedOrExpiredLoginCannotDelete() throws Exception {
        String viewer=bearer;
        jdbc.update("UPDATE identity_accounts SET role='ADMIN' WHERE id=?",account);
        var admin=mvc.perform(post("/api/v1/auth/login").with(csrf()).contentType("application/json").content(json.writeValueAsString(java.util.Map.of("email",email,"password",PASSWORD)))).andExpect(status().isOk()).andReturn().getResponse();
        bearer=json.readTree(admin.getContentAsString()).get("accessToken").asText(); request(PASSWORD,"DELETE",403);
        jdbc.update("UPDATE identity_accounts SET role='VIEWER' WHERE id=?",account);
        bearer=viewer;
        jdbc.update("UPDATE identity_sessions SET revoked_at=clock_timestamp() WHERE id=?",session); request(PASSWORD,"DELETE",401);
        jdbc.update("UPDATE identity_sessions SET revoked_at=NULL,expires_at=clock_timestamp()-INTERVAL '1 second' WHERE id=?",session); request(PASSWORD,"DELETE",401);
        assertThat(jdbc.queryForObject("SELECT count(*) FROM identity_accounts WHERE id=?",Integer.class,account)).isEqualTo(1);
        assertThat(jdbc.queryForObject("SELECT count(*) FROM identity_account_deletions WHERE account_id=?",Integer.class,account)).isZero();
    }
    @Test void acceptedDeletionAtomicallyCascadesPrivateDataAndRetainsOnlyRoutingReceiptAndJob() throws Exception {
        var response=request(PASSWORD,"DELETE",202);
        assertThat(json.readTree(response.getContentAsString()).get("providerCleanup").asText()).isEqualTo("pending");
        assertThat(response.getHeaders("Set-Cookie")).hasSize(2).allMatch(value->value.contains("Max-Age=0"))
                .anyMatch(value->value.startsWith("movie-refresh=")).anyMatch(value->value.startsWith("movie-csrf="));
        assertLocalRows(false);
        assertThat(jdbc.queryForObject("SELECT count(*) FROM identity_refresh_tokens WHERE session_id=?",Integer.class,session)).isZero();
        assertThat(jdbc.queryForObject("SELECT count(*) FROM identity_email_deliveries d JOIN identity_email_tokens t ON t.id=d.token_id WHERE t.account_id=?",Integer.class,account)).isZero();
        assertThat(jdbc.queryForObject("SELECT deletion_requested FROM billing_accounts WHERE account_id=?",Boolean.class,account)).isTrue();
        assertThat(jdbc.queryForObject("SELECT checkout_url FROM billing_accounts WHERE account_id=?",String.class,account)).isNull();
        assertThat(jdbc.queryForObject("SELECT count(*) FROM identity_account_deletions WHERE account_id=? AND completed_at IS NULL",Integer.class,account)).isEqualTo(1);
        assertThat(jdbc.queryForObject("SELECT count(*) FROM platform_jobs WHERE type='identity.delete-account' AND payload=?::jsonb AND status='queued'",Integer.class,"{\"accountId\":\""+account+"\"}")).isEqualTo(1);
        mvc.perform(get("/api/v1/auth/me").header("Authorization","Bearer "+bearer)).andExpect(status().isUnauthorized());
        assertThatThrownBy(()->profiles.create(account,"Late profile")).isInstanceOf(IdentityRuleViolation.class);
        assertThatThrownBy(()->profiles.rename(account,profile,"Late rename")).isInstanceOf(IdentityRuleViolation.class);
    }
    @Test void enqueueFailureRollsBackAllListenersTombstoneReceiptAndIdentityDeletion() {
        JobQueue target=org.springframework.test.util.AopTestUtils.getUltimateTargetObject(jobs);
        doThrow(new IllegalStateException("fixture queue failure")).when(target).enqueue(argThat(job->job.type().equals("identity.delete-account")));
        assertThatThrownBy(()->deletion.request(account,session,PASSWORD,"DELETE")).isInstanceOf(IllegalStateException.class);
        assertRollback();
    }
    @Test void synchronousProfileListenerFailureRollsBackEveryModule() {
        probe.profile=profile;
        assertThatThrownBy(()->deletion.request(account,session,PASSWORD,"DELETE")).isInstanceOf(IllegalStateException.class);
        assertRollback();
    }
    @Test void providerFailureKeepsLocalAccessRevokedAndReceiptPendingUntilRetrySucceeds() {
        deletion.request(account,session,PASSWORD,"DELETE");
        // There is no remote checkout in this test: keep real Billing's empty-row path,
        // and fail only the external participant boundary after local revocation.
        jdbc.update("DELETE FROM billing_accounts WHERE account_id=?",account);
        probe.providerFailure=true;
        assertThatThrownBy(()->deletion.complete(account)).isInstanceOf(IllegalStateException.class);
        assertLocalRows(false);
        assertThat(jdbc.queryForObject("SELECT completed_at FROM identity_account_deletions WHERE account_id=?",java.sql.Timestamp.class,account)).isNull();
        probe.providerFailure=false; deletion.complete(account); deletion.complete(account);
        assertThat(jdbc.queryForObject("SELECT completed_at FROM identity_account_deletions WHERE account_id=?",java.sql.Timestamp.class,account)).isNotNull();
    }
    @Test void profileCreateWaitingBehindAccountDeletionCannotResurrectIdentity() throws Exception {
        probe.deleting=new java.util.concurrent.CountDownLatch(1); probe.release=new java.util.concurrent.CountDownLatch(1);
        try(var pool=Executors.newFixedThreadPool(2)) {
            var deleting=pool.submit(()->deletion.request(account,session,PASSWORD,"DELETE"));
            try {
                assertThat(probe.deleting.await(10,TimeUnit.SECONDS)).isTrue();
                var create=pool.submit(()->profiles.create(account,"Racing create"));
                awaitAccountLock();
                probe.release.countDown(); deleting.get(10,TimeUnit.SECONDS);
                assertThatThrownBy(()->create.get(10,TimeUnit.SECONDS)).hasCauseInstanceOf(IdentityRuleViolation.class);
            } finally { probe.release.countDown(); }
        }
        assertThat(jdbc.queryForObject("SELECT count(*) FROM identity_profiles WHERE account_id=?",Integer.class,account)).isZero();
    }

    void awaitAccountLock() throws Exception {
        long until=System.nanoTime()+TimeUnit.SECONDS.toNanos(5); boolean blocked=false;
        while(System.nanoTime()<until) {
            blocked=Boolean.TRUE.equals(jdbc.queryForObject("SELECT EXISTS(SELECT 1 FROM pg_stat_activity WHERE pid<>pg_backend_pid() AND wait_event_type='Lock' AND query LIKE '%identity_accounts%')",Boolean.class));
            if(blocked) break;
            Thread.sleep(10);
        }
        assertThat(blocked).isTrue();
    }
    void assertRollback() {
        assertLocalRows(true);
        assertThat(jdbc.queryForObject("SELECT deletion_requested FROM billing_accounts WHERE account_id=?",Boolean.class,account)).isFalse();
        assertThat(jdbc.queryForObject("SELECT checkout_url FROM billing_accounts WHERE account_id=?",String.class,account)).isEqualTo("https://checkout.stripe.com/delete");
        assertThat(jdbc.queryForObject("SELECT count(*) FROM identity_account_deletions WHERE account_id=?",Integer.class,account)).isZero();
        assertThat(jdbc.queryForObject("SELECT count(*) FROM platform_jobs WHERE type='identity.delete-account' AND payload->>'accountId'=?",Integer.class,account.toString())).isZero();
    }
    void assertLocalRows(boolean present) {
        int expected=present?1:0;
        assertThat(jdbc.queryForObject("SELECT count(*) FROM identity_accounts WHERE id=?",Integer.class,account)).isEqualTo(expected);
        for(String table:java.util.List.of("identity_profiles","identity_audit_log","identity_sessions","identity_email_tokens"))
            assertThat(jdbc.queryForObject("SELECT count(*) FROM "+table+" WHERE account_id=?",Integer.class,account)).as(table).isEqualTo(expected);
        for(String table:java.util.List.of("activity_my_list","activity_watch_progress","playback_sessions"))
            assertThat(jdbc.queryForObject("SELECT count(*) FROM "+table+" WHERE profile_id=?",Integer.class,profile)).as(table).isEqualTo(expected);
    }
    org.springframework.mock.web.MockHttpServletResponse request(String password,String confirmation,int expected) throws Exception {
        return mvc.perform(delete(ROOT).with(csrf()).header("Authorization","Bearer "+bearer).contentType("application/json").content(body(password,confirmation))).andExpect(status().is(expected)).andReturn().getResponse();
    }
    String body(String password,String confirmation) { return json.writeValueAsString(java.util.Map.of("password",password,"confirmation",confirmation)); }
    RequestPostProcessor csrf() throws Exception {
        var response=mvc.perform(get("/api/v1/auth/csrf")).andExpect(status().isOk()).andReturn().getResponse();
        Cookie cookie=response.getCookie("movie-csrf"); String token=json.readTree(response.getContentAsString()).get("token").asText();
        return request->{request.setCookies(cookie);request.addHeader("X-CSRF-TOKEN",token);return request;};
    }
    @TestConfiguration(proxyBeanMethods=false) static class FailureConfiguration {
        @Bean FailureProbe failureProbe() { return new FailureProbe(); }
    }
    static class FailureProbe implements AccountDeletionParticipant {
        volatile UUID profile;
        volatile boolean providerFailure;
        volatile java.util.concurrent.CountDownLatch deleting,release;
        @EventListener @Order(Integer.MAX_VALUE) public void requested(AccountDeletionRequested event) throws InterruptedException {
            if(deleting!=null) { deleting.countDown(); assertThat(release.await(15,TimeUnit.SECONDS)).isTrue(); }
        }
        @EventListener @Order(Integer.MAX_VALUE) public void deleted(ProfileDeleted event) {
            if(event.profileId().equals(profile)) throw new IllegalStateException("fixture synchronous listener failure");
        }
        @Override public void erase(UUID account) {
            assertThat(TransactionSynchronizationManager.isActualTransactionActive()).isFalse();
            if(providerFailure) throw new IllegalStateException("fixture remote provider outage");
        }
    }
}
