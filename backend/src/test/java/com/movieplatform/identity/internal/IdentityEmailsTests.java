package com.movieplatform.identity.internal;

import com.movieplatform.TestcontainersConfiguration;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.context.annotation.Import;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.mail.javamail.JavaMailSenderImpl;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;
import org.testcontainers.containers.GenericContainer;
import tools.jackson.databind.json.JsonMapper;
import java.net.URI;
import java.net.http.*;
import java.util.UUID;
import java.util.concurrent.*;
import static org.assertj.core.api.Assertions.*;

@SpringBootTest
@Import(TestcontainersConfiguration.class)
class IdentityEmailsTests {
    @Autowired IdentityAccounts accounts;
    @Autowired IdentityEmails emails;
    @Autowired EmailCipher cipher;
    @Autowired IdentityEmailDelivery delivery;
    @Autowired JavaMailSenderImpl sender;
    @Autowired AuthSessions sessions;
    @Autowired JdbcTemplate jdbc;
    @Autowired PlatformTransactionManager manager;
    UUID account;

    @BeforeEach void clean() {
        jdbc.execute("TRUNCATE identity_email_deliveries, identity_email_tokens, identity_refresh_tokens, identity_sessions, identity_audit_log, identity_profiles, identity_accounts, platform_jobs");
        account = accounts.createViewer("viewer@example.com", IdentityAccountsTests.PASSWORD, "Viewer");
    }

    @Test void registrationQueuesEncryptedVerificationAtomicallyAndHashesToken() {
        String raw = token("VERIFY");
        assertThat(raw).matches("[A-Za-z0-9_-]{43}");
        assertThat(jdbc.queryForObject("SELECT row_to_json(t)::text FROM identity_email_tokens t", String.class)).doesNotContain(raw);
        assertThat(jdbc.queryForObject("SELECT row_to_json(t)::text FROM identity_email_deliveries t", String.class)).doesNotContain(raw);
        assertThat(jdbc.queryForObject("SELECT payload::text FROM platform_jobs", String.class)).doesNotContain(raw, "viewer@example.com");
        assertThat(jdbc.queryForObject("SELECT expires_at BETWEEN created_at + interval '23 hours 59 minutes' AND created_at + interval '24 hours 1 minute' FROM identity_email_tokens", Boolean.class)).isTrue();
        new TransactionTemplate(manager).executeWithoutResult(tx -> { accounts.createViewer("rollback@example.com", IdentityAccountsTests.PASSWORD, "Viewer"); tx.setRollbackOnly(); });
        assertThat(jdbc.queryForObject("SELECT count(*) FROM identity_accounts", Integer.class)).isEqualTo(1);
        assertThat(jdbc.queryForObject("SELECT count(*) FROM platform_jobs", Integer.class)).isEqualTo(1);
    }

    @Test void verificationIsSingleUsePurposeBoundAndResendInvalidatesOldToken() {
        String old = token("VERIFY");
        emails.request("viewer@example.com", "VERIFY");
        String current = token("VERIFY");
        denied(() -> emails.confirm(old));
        denied(() -> emails.reset(current, "Replacement-password-42"));
        emails.confirm(current);
        denied(() -> emails.confirm(current));
        assertThat(jdbc.queryForObject("SELECT email_verified FROM identity_accounts", Boolean.class)).isTrue();
        int count = jdbc.queryForObject("SELECT count(*) FROM identity_email_tokens", Integer.class);
        emails.request("absent@example.com", "VERIFY"); emails.request("viewer@example.com", "VERIFY");
        assertThat(jdbc.queryForObject("SELECT count(*) FROM identity_email_tokens", Integer.class)).isEqualTo(count);
    }

    @Test void resetExpiresRejectsReuseAndRevokesAllSessionsWithoutVerifyingEmail() {
        var first = sessions.login("viewer@example.com", IdentityAccountsTests.PASSWORD);
        var second = sessions.login("viewer@example.com", IdentityAccountsTests.PASSWORD);
        emails.request("viewer@example.com", "RESET");
        String raw = token("RESET");
        assertThat(jdbc.queryForObject("SELECT expires_at BETWEEN created_at + interval '29 minutes' AND created_at + interval '31 minutes' FROM identity_email_tokens WHERE purpose='RESET'", Boolean.class)).isTrue();
        emails.reset(raw, "Replacement-password-42");
        assertThat(sessions.isActive(account, first.sessionId(), "VIEWER")).isFalse();
        assertThat(sessions.isActive(account, second.sessionId(), "VIEWER")).isFalse();
        assertThatThrownBy(() -> sessions.refresh(first.refreshToken())).isInstanceOf(AuthFailure.class);
        assertThatThrownBy(() -> sessions.login("viewer@example.com", IdentityAccountsTests.PASSWORD)).isInstanceOf(AuthFailure.class);
        assertThat(sessions.login("viewer@example.com", "Replacement-password-42")).isNotNull();
        assertThat(jdbc.queryForObject("SELECT email_verified FROM identity_accounts", Boolean.class)).isFalse();
        denied(() -> emails.reset(raw, "Another-password-value"));
        emails.request("viewer@example.com", "RESET"); String expired = token("RESET");
        jdbc.update("UPDATE identity_email_tokens SET expires_at = CURRENT_TIMESTAMP - interval '1 second'");
        denied(() -> emails.reset(expired, "Another-password-value"));
    }

    @Test void concurrentConfirmationSucceedsExactlyOnceAndCipherBindsTokenId() throws Exception {
        String raw = token("VERIFY");
        var start = new CountDownLatch(1);
        try (var pool = Executors.newFixedThreadPool(2)) {
            var tasks = new java.util.ArrayList<Future<Boolean>>();
            for (int i=0;i<2;i++) tasks.add(pool.submit(() -> { start.await(); try { emails.confirm(raw); return true; } catch (AuthFailure rejected) { return false; } }));
            start.countDown(); int success=0;
            for (var task:tasks) if(task.get(15,TimeUnit.SECONDS)) success++;
            assertThat(success).isEqualTo(1);
        }
        UUID id=UUID.randomUUID(); String encrypted=cipher.seal(id,"fixture-token");
        assertThat(cipher.open(id,encrypted)).isEqualTo("fixture-token");
        assertThatThrownBy(() -> cipher.open(UUID.randomUUID(),encrypted)).isInstanceOf(IllegalStateException.class);
    }

    @Test void resetRacingLoginAndRefreshLeavesNoActiveOldSession() throws Exception {
        var initial=sessions.login("viewer@example.com",IdentityAccountsTests.PASSWORD);
        emails.request("viewer@example.com","RESET"); String raw=token("RESET");
        var start=new CountDownLatch(1);
        try(var pool=Executors.newFixedThreadPool(3)) {
            var reset=pool.submit(() -> { start.await(); emails.reset(raw,"Replacement-password-42"); return true; });
            var refresh=pool.submit(() -> { start.await(); try { sessions.refresh(initial.refreshToken()); } catch(AuthFailure rejected) { assertThat(rejected.status()).isEqualTo(401); } return true; });
            var login=pool.submit(() -> { start.await(); try { sessions.login("viewer@example.com",IdentityAccountsTests.PASSWORD); } catch(AuthFailure rejected) { assertThat(rejected.status()).isEqualTo(401); } return true; });
            start.countDown(); reset.get(20,TimeUnit.SECONDS); refresh.get(20,TimeUnit.SECONDS); login.get(20,TimeUnit.SECONDS);
        }
        assertThat(jdbc.queryForObject("SELECT count(*) FROM identity_sessions WHERE revoked_at IS NULL",Integer.class)).isZero();
        assertThatThrownBy(() -> sessions.login("viewer@example.com",IdentityAccountsTests.PASSWORD)).isInstanceOf(AuthFailure.class);
        assertThat(sessions.login("viewer@example.com","Replacement-password-42")).isNotNull();
    }

    @Test void concurrentResendsKeepOneOutstandingTokenAndConfigurationRejectsUnsafeValues() throws Exception {
        var start=new CountDownLatch(1);
        try(var pool=Executors.newFixedThreadPool(2)) {
            var one=pool.submit(() -> { start.await(); emails.request("viewer@example.com","VERIFY"); return true; });
            var two=pool.submit(() -> { start.await(); emails.request("viewer@example.com","VERIFY"); return true; });
            start.countDown(); one.get(15,TimeUnit.SECONDS); two.get(15,TimeUnit.SECONDS);
        }
        assertThat(jdbc.queryForObject("SELECT count(*) FROM identity_email_tokens WHERE used_at IS NULL",Integer.class)).isEqualTo(1);
        for(String key:new String[]{"","bad-base64","c2hvcnQ="}) assertThatThrownBy(() -> new EmailCipher(key)).isInstanceOf(IllegalStateException.class).hasMessageContaining("MOVIE_EMAIL_TOKEN_KEY");
        for(String url:new String[]{"javascript:alert(1)","https://user@movie.example","https://movie.example?query=x","https://movie.example#fragment"})
            assertThatThrownBy(() -> new IdentityEmailDelivery(jdbc,cipher,sender,manager,url,"no-reply@movie.local")).isInstanceOf(IllegalStateException.class);
        assertThatThrownBy(() -> new IdentityEmailDelivery(jdbc,cipher,sender,manager,"https://movie.example","sender@movie.local\r\nBcc: injected@example.com")).isInstanceOf(IllegalStateException.class);
    }

    @Test void tokenExpiringWhileWaitingForAccountLockCannotBeConsumed() throws Exception {
        String raw=token("VERIFY");
        var locked=new CountDownLatch(1); var release=new CountDownLatch(1);
        try(var pool=Executors.newFixedThreadPool(2)) {
            var owner=pool.submit(() -> { new TransactionTemplate(manager).executeWithoutResult(tx -> {
                jdbc.queryForList("SELECT id FROM identity_accounts WHERE id=? FOR UPDATE",account); locked.countDown();
                try { if(!release.await(15,TimeUnit.SECONDS)) throw new AssertionError("Lock release timeout"); }
                catch(InterruptedException interrupted) { Thread.currentThread().interrupt(); throw new IllegalStateException(interrupted); }
            }); return true; });
            try {
                assertThat(locked.await(5,TimeUnit.SECONDS)).isTrue();
                jdbc.update("UPDATE identity_email_tokens SET expires_at=clock_timestamp()+interval '2 seconds' WHERE account_id=?",account);
                var consume=pool.submit(() -> { try { emails.confirm(raw); return true; } catch(AuthFailure rejected) { return false; } });
                org.awaitility.Awaitility.await().atMost(java.time.Duration.ofSeconds(5)).until(() -> jdbc.queryForObject("SELECT EXISTS (SELECT 1 FROM pg_stat_activity WHERE wait_event_type='Lock' AND query LIKE 'SELECT id FROM identity_accounts%FOR UPDATE%')",Boolean.class));
                org.awaitility.Awaitility.await().atMost(java.time.Duration.ofSeconds(5)).until(() -> jdbc.queryForObject("SELECT expires_at<clock_timestamp() FROM identity_email_tokens WHERE account_id=?",Boolean.class,account));
                release.countDown(); owner.get(5,TimeUnit.SECONDS);
                assertThat(consume.get(5,TimeUnit.SECONDS)).isFalse();
                assertThat(jdbc.queryForObject("SELECT email_verified FROM identity_accounts WHERE id=?",Boolean.class,account)).isFalse();
            } finally { release.countDown(); }
        }
    }

    @Test void smtpFailureKeepsDurableDeliveryRecoverySendsOnceAndClearsCiphertext() throws Exception {
        UUID id = id("VERIFY"); String raw=token("VERIFY");
        int savedPort=sender.getPort(); String savedHost=sender.getHost();
        try (var smtp = new GenericContainer<>("axllent/mailpit:latest").withExposedPorts(1025,8025)) {
            sender.setHost("127.0.0.1"); sender.setPort(1);
            assertThatThrownBy(() -> delivery.deliver(id)).isInstanceOf(RuntimeException.class);
            assertThat(jdbc.queryForObject("SELECT completed_at IS NULL AND encrypted_token IS NOT NULL FROM identity_email_deliveries WHERE token_id=?",Boolean.class,id)).isTrue();
            smtp.start(); sender.setHost(smtp.getHost()); sender.setPort(smtp.getMappedPort(1025));
            delivery.deliver(id); delivery.deliver(id);
            var http=HttpClient.newHttpClient(); String base="http://"+smtp.getHost()+":"+smtp.getMappedPort(8025);
            var json=JsonMapper.builder().build();
            var list=json.readTree(http.send(HttpRequest.newBuilder(URI.create(base+"/api/v1/messages")).build(), HttpResponse.BodyHandlers.ofString()).body());
            assertThat(list.get("total").asInt()).isEqualTo(1);
            String messageId=list.get("messages").get(0).get("ID").asText();
            var message=json.readTree(http.send(HttpRequest.newBuilder(URI.create(base+"/api/v1/message/"+messageId)).build(),HttpResponse.BodyHandlers.ofString()).body());
            assertThat(message.get("Text").asText()).contains("/verify#token="+raw);
            assertThat(jdbc.queryForObject("SELECT encrypted_token IS NULL AND completed_at IS NOT NULL FROM identity_email_deliveries WHERE token_id=?",Boolean.class,id)).isTrue();
            emails.request("viewer@example.com","RESET"); UUID expired=id("RESET");
            jdbc.update("UPDATE identity_email_tokens SET expires_at=CURRENT_TIMESTAMP-interval '1 second' WHERE id=?",expired);
            delivery.deliver(expired);
            assertThat(jdbc.queryForObject("SELECT encrypted_token IS NULL FROM identity_email_deliveries WHERE token_id=?",Boolean.class,expired)).isTrue();
        } finally { sender.setPort(savedPort); sender.setHost(savedHost); }
    }

    UUID id(String purpose) { return jdbc.queryForObject("SELECT id FROM identity_email_tokens WHERE account_id=? AND purpose=? AND used_at IS NULL",UUID.class,account,purpose); }
    String token(String purpose) { UUID id=id(purpose); return cipher.open(id,jdbc.queryForObject("SELECT encrypted_token FROM identity_email_deliveries WHERE token_id=?",String.class,id)); }
    void denied(Runnable action) { assertThatThrownBy(action::run).isInstanceOf(AuthFailure.class).extracting(e -> ((AuthFailure)e).status()).isEqualTo(400); }
}
