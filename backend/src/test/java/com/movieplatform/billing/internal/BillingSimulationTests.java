package com.movieplatform.billing.internal;

import com.movieplatform.TestcontainersConfiguration;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.context.annotation.Import;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;
import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.util.UUID;
import static org.assertj.core.api.Assertions.*;

@SpringBootTest(webEnvironment=SpringBootTest.WebEnvironment.RANDOM_PORT,properties={"management.server.port=0","movie.identity.jwt-secret=public-test-fixture-signing-key-not-for-production",
        "movie.billing.secret-key=sk_test_public_fixture", "movie.billing.price=price_fixture",
        "movie.billing.webhook-secret=whsec_public_fixture", "movie.billing.endpoint=${MOVIE_STRIPE_SIMULATION_URL}"})
@ActiveProfiles({"api","billing-test"}) @Import(TestcontainersConfiguration.class)
@EnabledIfEnvironmentVariable(named="MOVIE_STRIPE_SIMULATION_URL",matches="http://127\\.0\\.0\\.1:[0-9]+/stripe")
class BillingSimulationTests {
    @Autowired Billing billing;
    @Autowired BillingReceipts receipts;
    @Autowired BillingWebhooks webhooks;
    @Autowired JdbcTemplate jdbc;
    @org.springframework.boot.test.web.server.LocalServerPort int port;
    @Test void actualProviderHttpCheckoutWebhookProjectionAndCancellation() throws Exception {
        runSavedRequests();
        UUID account=UUID.randomUUID();
        jdbc.update("INSERT INTO identity_accounts(id,email,password_hash,role,email_verified) VALUES (?,?,'unused','VIEWER',true)",account,account+"@example.test");
        var checkout=billing.checkout(account);
        assertThat(checkout.url()).startsWith("https://checkout.stripe.com/c/pay/cs_test_");
        assertThat(billing.subscription(account).premium()).isFalse();
        var receipt=receipts.latest(account);
        assertThat(receipt.status()).isEqualTo("succeeded");
        assertThat(receipt.totalMinor()).isEqualTo(1000);
        assertThat(receipt.currency()).isEqualTo("usd");
        assertThat(receipt.subscription().premium()).isFalse(); // Payment read never grants access.
        UUID attempt=jdbc.queryForObject("SELECT checkout_id FROM billing_accounts WHERE account_id=?",UUID.class,account);
        String sub="sub_"+attempt.toString().replace("-","");
        String event="evt_"+attempt.toString().replace("-","");
        String body=BillingTests.event(event,sub);
        String signature=BillingTests.signature(body,Instant.now().getEpochSecond());
        webhooks.accept(body.getBytes(StandardCharsets.UTF_8),signature);
        webhooks.accept(body.getBytes(StandardCharsets.UTF_8),signature);
        assertThat(jdbc.queryForObject("SELECT count(*) FROM platform_jobs WHERE deduplication_key=?",Integer.class,"billing.sync:"+event)).isEqualTo(1);
        billing.sync(event);
        assertThat(billing.subscription(account).premium()).isTrue();
        billing.cancel(account); billing.performCancellation(account);
        assertThat(billing.subscription(account).cancelAtPeriodEnd()).isTrue();
        assertThat(billing.subscription(account).cancellationPending()).isFalse();
        assertThat(billing.subscription(account).premium()).isTrue();
    }
    private void runSavedRequests() throws Exception {
        var root=java.nio.file.Path.of("..").toAbsolutePath().normalize();
        var evidence=root.resolve(".artifacts/billing-sandbox"); java.nio.file.Files.createDirectories(evidence);
        var output=evidence.resolve("postman-public.log").toFile();
        String binary=System.getProperty("os.name").startsWith("Windows")?"postman.exe":"postman";
        Process process=new ProcessBuilder(binary,"collection","run",root.resolve("postman/collections/billing-sandbox").toString(),
                "--env-var","base_url=http://127.0.0.1:"+port,"--no-report-events").redirectErrorStream(true).redirectOutput(output).start();
        try {
            assertThat(process.waitFor(60,java.util.concurrent.TimeUnit.SECONDS)).as("Saved requests must finish").isTrue();
            assertThat(process.exitValue()).as("Saved Billing assertions; see .artifacts/billing-sandbox/postman-public.log").isZero();
        } finally { if (process.isAlive()) process.destroyForcibly(); }
    }
}
