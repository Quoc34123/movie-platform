package com.movieplatform.catalog.internal;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.context.annotation.Profile;
import org.springframework.stereotype.Component;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

import java.io.IOException;
import java.io.ByteArrayOutputStream;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.net.http.HttpTimeoutException;
import java.nio.ByteBuffer;
import java.nio.charset.CodingErrorAction;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.time.LocalDate;
import java.time.format.DateTimeParseException;
import java.util.List;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.CompletionStage;
import java.util.concurrent.ExecutionException;
import java.util.concurrent.Flow;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.TimeoutException;

@Component
@Profile("worker")
class CatalogTmdbClient {
    private static final int MAX_BODY_BYTES = 128 * 1024;
    private final String baseUrl;
    private final String token;
    private final Duration responseTimeout;
    private final HttpClient http;
    private final JsonMapper json = JsonMapper.builder().build();

    @Autowired
    CatalogTmdbClient(@Value("${movie.catalog.tmdb-base-url:https://api.themoviedb.org/3}") String baseUrl,
                      @Value("${movie.catalog.tmdb-token:}") String token) {
        this(baseUrl, token, Duration.ofSeconds(5));
    }

    CatalogTmdbClient(String baseUrl, String token, Duration responseTimeout) {
        this.baseUrl = baseUrl.endsWith("/") ? baseUrl.substring(0, baseUrl.length() - 1) : baseUrl;
        this.token = token;
        this.responseTimeout = responseTimeout;
        this.http = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(2)).build();
    }

    TmdbDetails fetch(int tmdbId) throws Exception {
        validate(tmdbId);
        return request(tmdbId);
    }

    void validate(int tmdbId) {
        if (token == null || token.isBlank()) throw new IllegalStateException("TMDB token is not configured");
        if (tmdbId <= 0) throw new IllegalArgumentException("TMDB ID must be positive");
    }

    private TmdbDetails request(int tmdbId) throws Exception {
        HttpRequest request = HttpRequest.newBuilder(URI.create(baseUrl + "/movie/" + tmdbId))
                .timeout(responseTimeout).header("Accept", "application/json")
                .header("Authorization", "Bearer " + token).GET().build();
        var pending = http.sendAsync(request, info -> new LimitedBodySubscriber(
                responseFailure(info.statusCode(),info.headers().firstValue("Retry-After").orElse(null))));
        HttpResponse<byte[]> response;
        try {
            response = pending.get(responseTimeout.toMillis(), TimeUnit.MILLISECONDS);
        } catch (TimeoutException timeout) {
            pending.cancel(true);
            throw new HttpTimeoutException("TMDB response timed out");
        } catch (ExecutionException failure) {
            if (failure.getCause() instanceof IOException io) throw io;
            throw new IOException("TMDB request failed", failure.getCause());
        }
        if (response.statusCode() != 200) throw responseFailure(
                response.statusCode(),response.headers().firstValue("Retry-After").orElse(null));
        try { return parse(response.body(), tmdbId); }
        catch (IOException | tools.jackson.core.JacksonException invalid) { throw new CatalogTmdbFailure(false, Duration.ZERO); }
    }

    private static CatalogTmdbFailure responseFailure(int status,String retryAfter) {
        boolean transientFailure=status==429 || (status>=500 && status<600);
        return new CatalogTmdbFailure(transientFailure,
                transientFailure ? CatalogTmdbRetry.retryAfter(retryAfter,java.time.Instant.now()) : Duration.ZERO);
    }

    private TmdbDetails parse(byte[] body, int expectedId) throws IOException {
        try {
            String payload = StandardCharsets.UTF_8.newDecoder()
                    .onMalformedInput(CodingErrorAction.REPORT)
                    .onUnmappableCharacter(CodingErrorAction.REPORT)
                    .decode(ByteBuffer.wrap(body)).toString();
            JsonNode node = json.readTree(payload);
            if (node == null || node.get("id") == null || !node.get("id").isIntegralNumber()
                    || !node.get("id").bigIntegerValue().equals(java.math.BigInteger.valueOf(expectedId)))
                throw new IOException("TMDB movie ID mismatch");
            String title = requiredText(node, "title", 200, false);
            String synopsis = requiredText(node, "overview", 4000, true);
            String releaseDate = requiredText(node, "release_date", 10, true);
            Integer year = releaseDate.isEmpty() ? null : LocalDate.parse(releaseDate).getYear();
            if (year != null && (year < 1888 || year > 2100)) throw new IOException("TMDB year outside catalog bounds");
            return new TmdbDetails(title, synopsis, year);
        } catch (DateTimeParseException | IllegalArgumentException failure) {
            throw new IOException("Invalid TMDB movie details", failure);
        }
    }

    private static final class LimitedBodySubscriber implements HttpResponse.BodySubscriber<byte[]> {
        private final CompletableFuture<byte[]> result = new CompletableFuture<>();
        private final ByteArrayOutputStream body = new ByteArrayOutputStream();
        private final CatalogTmdbFailure limitFailure;
        private Flow.Subscription subscription;

        LimitedBodySubscriber(CatalogTmdbFailure limitFailure) { this.limitFailure=limitFailure; }

        @Override public CompletionStage<byte[]> getBody() { return result; }

        @Override public void onSubscribe(Flow.Subscription subscription) {
            this.subscription = subscription;
            subscription.request(1);
        }

        @Override public void onNext(List<ByteBuffer> buffers) {
            for (ByteBuffer buffer : buffers) {
                if (buffer.remaining() > MAX_BODY_BYTES - body.size()) {
                    subscription.cancel();
                    result.completeExceptionally(limitFailure);
                    return;
                }
                byte[] chunk = new byte[buffer.remaining()];
                buffer.get(chunk);
                body.writeBytes(chunk);
            }
            subscription.request(1);
        }

        @Override public void onError(Throwable failure) { result.completeExceptionally(failure); }
        @Override public void onComplete() { result.complete(body.toByteArray()); }
    }

    private static String requiredText(JsonNode node, String key, int maxLength, boolean blankAllowed) throws IOException {
        JsonNode field = node.get(key);
        if (field == null || !field.isTextual()) throw new IOException("Missing TMDB movie field");
        String value = field.asText().trim();
        if ((!blankAllowed && value.isEmpty()) || value.codePointCount(0, value.length()) > maxLength
                || value.codePoints().anyMatch(Character::isISOControl) || malformedUnicode(value))
            throw new IOException("Invalid TMDB movie field");
        return value;
    }

    private static boolean malformedUnicode(String value) {
        for (int i = 0; i < value.length(); i++) {
            char current = value.charAt(i);
            if (Character.isLowSurrogate(current)) return true;
            if (Character.isHighSurrogate(current)) {
                if (i + 1 == value.length() || !Character.isLowSurrogate(value.charAt(i + 1))) return true;
                i++;
            }
        }
        return false;
    }
}
