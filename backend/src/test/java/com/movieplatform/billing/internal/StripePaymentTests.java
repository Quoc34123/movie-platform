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
import static org.assertj.core.api.Assertions.*;

/** Bounded real HTTP parsing tests; the broader provider path uses the saved Postman simulation. */
class StripePaymentTests {
    private HttpServer server;
    private StripeClient stripe;
    private String response;
    private final UUID attempt=UUID.randomUUID();
    @BeforeEach void start() throws Exception {
        response="{\"id\":\"cs_test_fixture\",\"livemode\":false,\"mode\":\"subscription\",\"client_reference_id\":\""+attempt+"\",\"status\":\"complete\",\"payment_status\":\"paid\",\"subscription\":\"sub_fixture\",\"currency\":\"usd\",\"amount_subtotal\":1000,\"amount_total\":1000,\"total_details\":{\"amount_discount\":0,\"amount_tax\":0}}";
        server=HttpServer.create(new InetSocketAddress("127.0.0.1",0),0);
        server.createContext("/v1/checkout/sessions/cs_test_fixture",exchange->{
            byte[] bytes=response.getBytes(StandardCharsets.UTF_8);
            exchange.getResponseHeaders().set("Content-Type","application/json");
            exchange.sendResponseHeaders(200,bytes.length);
            try(var out=exchange.getResponseBody()) { out.write(bytes); }
        });
        server.start();
        var environment=new MockEnvironment(); environment.setActiveProfiles("billing-test");
        stripe=new StripeClient("sk_test_public_fixture","price_fixture","http://127.0.0.1:"+server.getAddress().getPort(),"http://localhost:8080",JsonMapper.builder().build(),environment);
    }
    @AfterEach void stop() { server.stop(0); }
    @Test void readsProviderAmountsWithoutReplacingThemWithCatalogPrice() {
        response=response.replace("\"usd\"","\"vnd\"").replace("1000","271300");
        var result=stripe.payment("cs_test_fixture",attempt);
        assertThat(result.paymentStatus()).isEqualTo("paid");
        assertThat(result.total()).isEqualTo(271300L);
        assertThat(result.currency()).isEqualTo("vnd");
    }
    @Test void rejectsWrongOwnerBindingLiveModeAndWrongSessionType() {
        String valid=response;
        for(String invalid:new String[]{valid.replace(attempt.toString(),UUID.randomUUID().toString()),valid.replace("false","true"),valid.replace("\"mode\":\"subscription\"","\"mode\":\"payment\""),valid.replace("cs_test_fixture","cs_test_other")}) {
            response=invalid;
            assertThatThrownBy(()->stripe.payment("cs_test_fixture",attempt)).isInstanceOfSatisfying(BillingProblem.class,p->assertThat(p.status()).isEqualTo(503));
        }
    }
    @Test void rejectsOverflowAndIncompleteSuccessfulReceipts() {
        String valid=response;
        for(String invalid:new String[]{valid.replace("\"amount_total\":1000","\"amount_total\":18446744073709552616"),valid.replace("\"amount_total\":1000","\"amount_total\":null"),valid.replace("\"usd\"","null"),valid.replace("\"paid\"","\"unknown\""),valid.replace("\"complete\"","\"open\"")}) {
            response=invalid;
            assertThatThrownBy(()->stripe.payment("cs_test_fixture",attempt)).isInstanceOf(BillingProblem.class);
        }
    }
    @Test void acceptsUnknownPendingAmountsWithoutInventingZeroValues() {
        response=response.replace("\"complete\"","\"open\"").replace("\"paid\"","\"unpaid\"")
            .replace("\"amount_total\":1000","\"amount_total\":null").replace("\"amount_subtotal\":1000","\"amount_subtotal\":null");
        var pending=stripe.payment("cs_test_fixture",attempt);
        assertThat(pending.total()).isNull();
        assertThat(pending.subtotal()).isNull();
    }
}
