package com.movieplatform.catalog.internal;

import com.sun.net.httpserver.HttpServer;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.atomic.AtomicReference;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

class CatalogTmdbClientTests {
    private HttpServer server;
    private String baseUrl;
    private final AtomicReference<String> response = new AtomicReference<>();
    private final AtomicReference<Integer> status = new AtomicReference<>(200);
    private final AtomicReference<String> authorization = new AtomicReference<>();

    @BeforeEach void start() throws Exception {
        server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        server.createContext("/3/movie/11", exchange -> {
            authorization.set(exchange.getRequestHeaders().getFirst("Authorization"));
            byte[] data = response.get().getBytes(StandardCharsets.UTF_8);
            exchange.sendResponseHeaders(status.get(), data.length);
            try (var stream = exchange.getResponseBody()) { stream.write(data); }
        });
        server.start();
        baseUrl = "http://127.0.0.1:" + server.getAddress().getPort() + "/3";
        response.set("{\"id\":11,\"title\":\"Updated\",\"overview\":\"Plain text\",\"release_date\":\"2014-11-05\"}");
    }

    @AfterEach void stop() { server.stop(0); }

    @Test void fetchesBoundedDetailsWithServerSideBearer() throws Exception {
        TmdbDetails details = new CatalogTmdbClient(baseUrl, "test-token").fetch(11);
        assertThat(details).isEqualTo(new TmdbDetails("Updated", "Plain text", 2014));
        assertThat(authorization.get()).isEqualTo("Bearer test-token");
    }

    @Test void invalidAndOversizedResponsesNeverBecomeMovieFields() {
        CatalogTmdbClient client = new CatalogTmdbClient(baseUrl, "test-token");
        status.set(503);
        assertThatThrownBy(() -> client.fetch(11)).isInstanceOf(Exception.class);
        status.set(200);
        response.set("{\"id\":12,\"title\":\"Wrong movie\",\"overview\":\"Text\",\"release_date\":\"2014-11-05\"}");
        assertThatThrownBy(() -> client.fetch(11)).isInstanceOf(Exception.class);
        response.set("{\"id\":11,\"title\":\"Updated\",\"overview\":\"" + "x".repeat(140_000) + "\",\"release_date\":\"2014-11-05\"}");
        assertThatThrownBy(() -> client.fetch(11)).isInstanceOf(Exception.class);
    }

    @Test void missingTokenDoesNotMakeNetworkRequest() {
        assertThatThrownBy(() -> new CatalogTmdbClient(baseUrl, "").fetch(11)).isInstanceOf(IllegalStateException.class);
        assertThat(authorization.get()).isNull();
    }
}
