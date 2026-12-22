package com.movieplatform.catalog.internal;

import com.sun.net.httpserver.HttpServer;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.concurrent.atomic.AtomicReference;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

class CatalogTmdbClientTests {
    private HttpServer server;
    private String baseUrl;
    private final AtomicReference<String> response = new AtomicReference<>();
    private final AtomicReference<Integer> status = new AtomicReference<>(200);
    private final AtomicReference<String> authorization = new AtomicReference<>();
    private final AtomicReference<String> retryAfter = new AtomicReference<>();

    @BeforeEach void start() throws Exception {
        server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        server.createContext("/3/movie/11", exchange -> {
            authorization.set(exchange.getRequestHeaders().getFirst("Authorization"));
            if(retryAfter.get()!=null) exchange.getResponseHeaders().set("Retry-After",retryAfter.get());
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
        assertThat(details.title()).isEqualTo("Updated");
        assertThat(details.releaseYear()).isEqualTo(2014);
        assertThat(details.tmdbId()).isEqualTo(11);
        assertThat(details.releaseDate()).isEqualTo(java.time.LocalDate.of(2014, 11, 5));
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

    @Test void classifiesProviderFailuresWithoutRetryingInsideClient() {
        var client = new CatalogTmdbClient(baseUrl, "test-token");
        status.set(429);
        assertThatThrownBy(() -> client.fetch(11)).isInstanceOfSatisfying(CatalogTmdbFailure.class,
                failure -> assertThat(failure.transientFailure()).isTrue());
        status.set(401);
        assertThatThrownBy(() -> client.fetch(11)).isInstanceOfSatisfying(CatalogTmdbFailure.class,
                failure -> assertThat(failure.transientFailure()).isFalse());
        status.set(200);
        response.set("{}");
        assertThatThrownBy(() -> client.fetch(11)).isInstanceOfSatisfying(CatalogTmdbFailure.class,
                failure -> assertThat(failure.transientFailure()).isFalse());
        response.set("not-json");
        assertThatThrownBy(() -> client.fetch(11)).isInstanceOfSatisfying(CatalogTmdbFailure.class,
                failure -> assertThat(failure.transientFailure()).isFalse());
    }

    @Test void slowBodyCannotHoldWorkerPastResponseTimeout() throws Exception {
        server.createContext("/3/movie/12", exchange -> {
            exchange.sendResponseHeaders(200, 0);
            try (var stream = exchange.getResponseBody()) {
                stream.write("{\"id\":12,".getBytes(StandardCharsets.UTF_8));
                stream.flush();
                Thread.sleep(800);
                stream.write("\"title\":\"Late\",\"overview\":\"Text\",\"release_date\":\"2014-11-05\"}".getBytes(StandardCharsets.UTF_8));
            } catch (java.io.IOException ignored) { /* client timed out and closed its stream */ }
            catch (InterruptedException interrupted) { Thread.currentThread().interrupt(); }
        });
        CatalogTmdbClient client = new CatalogTmdbClient(baseUrl, "test-token", Duration.ofMillis(200));
        assertThatThrownBy(() -> client.fetch(12)).isInstanceOf(java.net.http.HttpTimeoutException.class);
    }

    @Test void rejectsNonIntegralMovieIds() {
        CatalogTmdbClient client = new CatalogTmdbClient(baseUrl, "test-token");
        response.set("{\"id\":\"11\",\"title\":\"Wrong type\",\"overview\":\"Text\",\"release_date\":\"2014-11-05\"}");
        assertThatThrownBy(() -> client.fetch(11)).isInstanceOf(Exception.class);
        response.set("{\"id\":11.5,\"title\":\"Fractional\",\"overview\":\"Text\",\"release_date\":\"2014-11-05\"}");
        assertThatThrownBy(() -> client.fetch(11)).isInstanceOf(Exception.class);
    }

    @Test void oversizedRateLimitBodyRetainsTransientStatusAndRetryGuidance() {
        status.set(429);
        retryAfter.set("60");
        response.set("x".repeat(140_000));
        assertThatThrownBy(() -> new CatalogTmdbClient(baseUrl,"test-token").fetch(11))
                .isInstanceOfSatisfying(CatalogTmdbFailure.class,failure -> {
                    assertThat(failure.transientFailure()).isTrue();
                    assertThat(failure.retryAfter()).isEqualTo(Duration.ofSeconds(60));
                    assertThat(failure.providerStatus()).isEqualTo(429);
                });
    }
    @Test void normalizesOptionalMetadataAndSafeImages() throws Exception {
        response.set("""
                {"id":11,"title":"Movie","overview":null,"release_date":null,"runtime":0,
                 "poster_path":"/abc.jpg","backdrop_path":"https://evil.example/x.jpg","vote_average":11,
                 "genres":[{"id":18,"name":"Drama"},{"id":18,"name":"Drama"}]}
                """);
        var details = new CatalogTmdbClient(baseUrl,"test-token").fetch(11);
        assertThat(details.synopsis()).isEmpty();
        assertThat(details.releaseDate()).isNull();
        assertThat(details.runtimeMinutes()).isNull();
        assertThat(details.poster()).isEqualTo("https://image.tmdb.org/t/p/w500/abc.jpg");
        assertThat(details.backdrop()).isNull();
        assertThat(details.voteAverage()).isNull();
        assertThat(details.genres()).containsExactly(new TmdbGenre(18,"Drama"));
    }

    @Test void searchesEncodedTitlesAndAcceptsNullResults() throws Exception {
        var query = new AtomicReference<String>();
        server.createContext("/3/search/movie", exchange -> {
            query.set(exchange.getRequestURI().getRawQuery());
            byte[] data = "{\"page\":2,\"total_pages\":3,\"results\":null}".getBytes(StandardCharsets.UTF_8);
            exchange.sendResponseHeaders(200,data.length);
            try(var stream=exchange.getResponseBody()) { stream.write(data); }
        });
        var result = new CatalogTmdbClient(baseUrl,"test-token").search("A & B",2);
        assertThat(result.items()).isEmpty();
        assertThat(result.page()).isEqualTo(2);
        assertThat(result.totalPages()).isEqualTo(3);
        assertThat(query.get()).contains("query=A+%26+B","page=2","language=en-US","include_adult=false");
    }

    @Test void searchesAtMostTwentyValidatedMovieSummaries() throws Exception {
        server.createContext("/3/search/movie", exchange -> {
            String item = "{\"id\":11,\"title\":\"Movie\",\"overview\":null,\"release_date\":\"\",\"poster_path\":\"/abc.jpg\",\"vote_average\":7.5}";
            byte[] data = ("{\"page\":1,\"total_pages\":1,\"results\":[" +
                    String.join(",",java.util.Collections.nCopies(25,item)) + "]}").getBytes(StandardCharsets.UTF_8);
            exchange.sendResponseHeaders(200,data.length);
            try(var stream=exchange.getResponseBody()) { stream.write(data); }
        });
        var result = new CatalogTmdbClient(baseUrl,"test-token").search("Movie",1);
        assertThat(result.items()).hasSize(20);
        assertThat(result.items().getFirst().voteAverage()).isEqualTo(7.5);
        assertThat(result.items().getFirst().genres()).isEmpty();
        assertThat(result.items().getFirst().runtimeMinutes()).isNull();
    }

    @Test void rejectsOversizedFieldsMalformedUnicodeAndInvalidGenres() {
        var client = new CatalogTmdbClient(baseUrl,"test-token");
        response.set("{\"id\":11,\"title\":\"" + "x".repeat(201) + "\"}");
        assertThatThrownBy(() -> client.fetch(11)).isInstanceOf(CatalogTmdbFailure.class);
        response.set("{\"id\":11,\"title\":\"Movie\",\"genres\":[{\"id\":0,\"name\":\"Drama\"}]}");
        assertThatThrownBy(() -> client.fetch(11)).isInstanceOf(CatalogTmdbFailure.class);
        response.set("{\"id\":11,\"title\":\"" + "\\ud800" + "\"}");
        assertThatThrownBy(() -> client.fetch(11)).isInstanceOf(CatalogTmdbFailure.class);
    }

}
