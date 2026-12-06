package com.movieplatform.billing.internal;

import com.sun.net.httpserver.HttpServer;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.mock.env.MockEnvironment;
import tools.jackson.databind.json.JsonMapper;
import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.util.UUID;
import java.util.concurrent.atomic.AtomicReference;
import static org.assertj.core.api.Assertions.*;

class StripeClientTests {
    HttpServer server;
    String base;
    AtomicReference<String> response=new AtomicReference<>();
    AtomicReference<String> key=new AtomicReference<>(),form=new AtomicReference<>();
    AtomicReference<Integer> status=new AtomicReference<>(200);
    UUID attempt=UUID.randomUUID();
    static final String PRICE="{\"id\":\"price_fixture\",\"livemode\":false,\"currency\":\"usd\",\"unit_amount\":1000,\"recurring\":{\"interval\":\"month\",\"interval_count\":1}}";
    @BeforeEach void start() throws Exception {
        server=HttpServer.create(new InetSocketAddress("127.0.0.1",0),0);
        server.createContext("/v1/",exchange->{
            assertThat(exchange.getRequestHeaders().getFirst("Stripe-Version")).isEqualTo(StripeClient.VERSION);
            assertThat(exchange.getRequestHeaders().getFirst("Authorization")).isEqualTo("Bearer sk_test_public_fixture");
            key.set(exchange.getRequestHeaders().getFirst("Idempotency-Key"));
            form.set(new String(exchange.getRequestBody().readAllBytes(),StandardCharsets.UTF_8));
            String value=exchange.getRequestURI().getPath().startsWith("/v1/prices/")?PRICE:response.get();
            byte[] bytes=value.getBytes(StandardCharsets.UTF_8);
            exchange.sendResponseHeaders(status.get(),bytes.length);
            try (var out=exchange.getResponseBody()) { out.write(bytes); }
        });
        server.start(); base="http://127.0.0.1:"+server.getAddress().getPort();
        response.set(subscription());
    }
    @AfterEach void stop() { server.stop(0); }
    @Test void pinnedHttpCheckoutUsesServerPriceMetadataAndStableIdempotency() {
        response.set("{\"id\":\"cs_test_fixture\",\"livemode\":false,\"url\":\"https://checkout.stripe.com/c/pay/cs_test_fixture\"}");
        client("sk_test_public_fixture").checkout(attempt,2000000000);
        assertThat(key.get()).isEqualTo("billing.checkout:"+attempt);
        assertThat(form.get()).contains("mode=subscription","line_items%5B0%5D%5Bprice%5D=price_fixture","subscription_data%5Bmetadata%5D%5Bcheckout_id%5D="+attempt,"expires_at=2000000000","SANDBOX");
    }
    @Test void readsItemPeriodAndCancelUsesStableKey() {
        var client=client("sk_test_public_fixture");
        assertThat(client.subscription("sub_fixture").checkoutId()).isEqualTo(attempt);
        assertThat(client.subscription("sub_fixture").periodEnd().getEpochSecond()).isEqualTo(2000000000);
        client.cancel("sub_fixture");
        assertThat(key.get()).isEqualTo("billing.cancel:sub_fixture");
        assertThat(form.get()).isEqualTo("cancel_at_period_end=true");
    }
    @Test void rejectsLiveModeWrongPriceQuantityAndUnboundedOrFailedResponses() {
        for (String bad:java.util.List.of(subscription().replace("false","true"),subscription().replace("\"quantity\":1","\"quantity\":2"),"x".repeat(65537),"<html>Unavailable</html>")) {
            response.set(bad);
            assertThatThrownBy(()->client("sk_test_public_fixture").subscription("sub_fixture")).isInstanceOf(BillingProblem.class);
        }
        status.set(503); response.set(subscription());
        assertThatThrownBy(()->client("sk_test_public_fixture").subscription("sub_fixture")).isInstanceOf(BillingProblem.class);
    }
    @Test void unsupportedPriceProjectsAnInactiveStateInsteadOfRetainingOldPremium() {
        response.set(subscription().replace("price_fixture","price_other"));
        assertThat(client("sk_test_public_fixture").subscription("sub_fixture").status()).isEqualTo("unsupported");
    }
    @Test void rejectsLiveKeysAndNonStripeEndpointsBeforeSending() {
        assertThat(client("sk_live_fixture").configured()).isFalse();
        assertThatThrownBy(()->client("sk_live_fixture").subscription("sub_fixture")).isInstanceOf(BillingProblem.class);
        assertThat(form.get()).isNull();
        assertThatThrownBy(()->new StripeClient("sk_test_public_fixture","price_fixture",base,"http://localhost",JsonMapper.builder().build(),new MockEnvironment())).isInstanceOf(IllegalArgumentException.class);
    }
    private StripeClient client(String secret) {
        var env=new MockEnvironment(); env.setActiveProfiles("billing-test");
        return new StripeClient(secret,"price_fixture",base,"http://localhost:8080",JsonMapper.builder().build(),env);
    }
    private String subscription() {
        return "{\"id\":\"sub_fixture\",\"livemode\":false,\"status\":\"active\",\"cancel_at_period_end\":false,\"metadata\":{\"checkout_id\":\""+attempt+"\"},\"items\":{\"has_more\":false,\"data\":[{\"quantity\":1,\"current_period_end\":2000000000,\"price\":"+PRICE+"}]}}";
    }
}
