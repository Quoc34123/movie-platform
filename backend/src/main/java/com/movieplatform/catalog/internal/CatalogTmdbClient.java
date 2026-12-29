package com.movieplatform.catalog.internal;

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

class CatalogTmdbClient {
    private static final int MAX_BODY_BYTES = 128 * 1024;
    private final String baseUrl;
    private final String token;
    private final Duration responseTimeout;
    private final HttpClient http;
    private final JsonMapper json = JsonMapper.builder().build();

    CatalogTmdbClient(String baseUrl, String token) {
        this(baseUrl, token, Duration.ofSeconds(2), Duration.ofSeconds(5));
    }

    CatalogTmdbClient(String baseUrl, String token, Duration responseTimeout) {
        this(baseUrl, token, Duration.ofSeconds(2), responseTimeout);
    }

    CatalogTmdbClient(String baseUrl, String token, Duration connectTimeout, Duration responseTimeout) {
        this.baseUrl = baseUrl.endsWith("/") ? baseUrl.substring(0, baseUrl.length() - 1) : baseUrl;
        this.token = token;
        this.responseTimeout = responseTimeout;
        this.http = HttpClient.newBuilder().connectTimeout(connectTimeout).build();
    }

    TmdbDetails fetch(int tmdbId) throws Exception {
        validate(tmdbId);
        return parseDetails(request("/movie/" + tmdbId + "?language=en-US"), tmdbId);
    }

    void validate(int tmdbId) {
        if (token == null || token.isBlank()) throw new IllegalStateException("TMDB token is not configured");
        if (tmdbId <= 0) throw new IllegalArgumentException("TMDB ID must be positive");
    }

    TmdbSearchResult search(String query, int page) throws Exception {
        validate(1);
        if (query == null || query.isBlank() || query.codePointCount(0, query.length()) > 200
                || malformedUnicode(query) || query.codePoints().anyMatch(Character::isISOControl)
                || page < 1 || page > 500) throw new IllegalArgumentException("Invalid TMDB search");
        JsonNode node = request("/search/movie?query=" + java.net.URLEncoder.encode(query.trim(), StandardCharsets.UTF_8)
                + "&page=" + page + "&language=en-US&include_adult=false");
        try {
            int actualPage = positiveInteger(node.get("page"));
            JsonNode total = node.get("total_pages");
            if (total == null || !total.isIntegralNumber() || !total.canConvertToInt() || total.intValue() < 0)
                throw new IOException("Invalid TMDB pagination");
            var items = new java.util.ArrayList<TmdbDetails>();
            JsonNode results = node.get("results");
            if (results != null && !results.isNull()) {
                if (!results.isArray()) throw new IOException("Invalid TMDB search results");
                for (JsonNode result : results) {
                    if (items.size() == 20) break;
                    items.add(parseMovie(result, positiveInteger(result.get("id"))));
                }
            }
            return new TmdbSearchResult(List.copyOf(items), actualPage, total.intValue());
        } catch (IOException | IllegalArgumentException invalid) { throw new CatalogTmdbFailure(false, Duration.ZERO); }
    }

    private JsonNode request(String path) throws Exception {
        return request(path, MAX_BODY_BYTES);
    }

    JsonNode request(String path, int maximumBytes) throws Exception {
        if (maximumBytes < 1 || maximumBytes > 4 * 1024 * 1024) throw new IllegalArgumentException("Invalid body limit");
        HttpRequest request = HttpRequest.newBuilder(URI.create(baseUrl + path))
                .timeout(responseTimeout).header("Accept", "application/json")
                .header("Authorization", "Bearer " + token).GET().build();
        var pending = http.sendAsync(request, info -> new LimitedBodySubscriber(
                responseFailure(info.statusCode(),info.headers().firstValue("Retry-After").orElse(null)), maximumBytes));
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
        try { return decode(response.body()); }
        catch (IOException | tools.jackson.core.JacksonException invalid) { throw new CatalogTmdbFailure(false, Duration.ZERO); }
    }

    private static CatalogTmdbFailure responseFailure(int status,String retryAfter) {
        boolean transientFailure=status==429 || (status>=500 && status<600);
        return new CatalogTmdbFailure(transientFailure,
                transientFailure ? CatalogTmdbRetry.retryAfter(retryAfter,java.time.Instant.now()) : Duration.ZERO, status);
    }

    private JsonNode decode(byte[] body) throws IOException {
        String payload = StandardCharsets.UTF_8.newDecoder().onMalformedInput(CodingErrorAction.REPORT)
                .onUnmappableCharacter(CodingErrorAction.REPORT).decode(ByteBuffer.wrap(body)).toString();
        JsonNode node = json.readTree(payload);
        if (node == null || !node.isObject()) throw new IOException("Invalid TMDB response");
        return node;
    }

    private TmdbDetails parseDetails(JsonNode node, int expectedId) throws CatalogTmdbFailure {
        try { return parseMovie(node, expectedId); }
        catch (IOException | IllegalArgumentException invalid) { throw new CatalogTmdbFailure(false, Duration.ZERO); }
    }

    private TmdbDetails parseMovie(JsonNode node, int expectedId) throws IOException {
        if (positiveInteger(node.get("id")) != expectedId) throw new IOException("TMDB movie ID mismatch");
        String title = requiredText(node, "title", 200, false);
        String synopsis = optionalText(node, "overview", 4000);
        String date = optionalText(node, "release_date", 10);
        LocalDate releaseDate;
        try { releaseDate = date.isEmpty() ? null : LocalDate.parse(date); }
        catch (DateTimeParseException invalid) { throw new IOException("Invalid TMDB release date"); }
        Integer year = releaseDate == null ? null : releaseDate.getYear();
        if (year != null && (year < 1888 || year > 2100)) throw new IOException("TMDB year outside catalog bounds");
        JsonNode runtimeNode = node.get("runtime");
        Integer runtime = runtimeNode != null && runtimeNode.isIntegralNumber() && runtimeNode.canConvertToInt()
                && runtimeNode.intValue() > 0 ? runtimeNode.intValue() : null;
        JsonNode vote = node.get("vote_average");
        Double rating = vote != null && vote.isNumber() && Double.isFinite(vote.doubleValue())
                && vote.doubleValue() >= 0 && vote.doubleValue() <= 10 ? vote.doubleValue() : null;
        var genres = new java.util.LinkedHashMap<Integer,TmdbGenre>();
        JsonNode genreNodes = node.get("genres");
        if (genreNodes != null && !genreNodes.isNull()) {
            if (!genreNodes.isArray() || genreNodes.size() > 20) throw new IOException("Invalid TMDB genres");
            for (JsonNode genre : genreNodes) {
                int id = positiveInteger(genre.get("id"));
                genres.putIfAbsent(id, new TmdbGenre(id, requiredText(genre,"name",60,false)));
            }
        }
        return new TmdbDetails(title,synopsis,year,expectedId,releaseDate,runtime,List.copyOf(genres.values()),
                image(node.get("poster_path"),"w500"),image(node.get("backdrop_path"),"w1280"),rating);
    }

    private static int positiveInteger(JsonNode node) throws IOException {
        if (node == null || !node.isIntegralNumber() || !node.canConvertToInt() || node.intValue() <= 0)
            throw new IOException("Invalid TMDB identifier");
        return node.intValue();
    }

    private static String optionalText(JsonNode node, String key, int limit) throws IOException {
        JsonNode field = node.get(key);
        return field == null || field.isNull() ? "" : requiredText(node,key,limit,true);
    }

    static String image(JsonNode node, String size) {
        if (node == null || !node.isTextual()) return null;
        String path = node.asText();
        return path.matches("/[A-Za-z0-9_-]{1,200}\\.(?:jpg|jpeg|png|webp)")
                ? "https://image.tmdb.org/t/p/" + size + path : null;
    }

    private static final class LimitedBodySubscriber implements HttpResponse.BodySubscriber<byte[]> {
        private final CompletableFuture<byte[]> result = new CompletableFuture<>();
        private final ByteArrayOutputStream body = new ByteArrayOutputStream();
        private final CatalogTmdbFailure limitFailure;
        private final int maximumBytes;
        private Flow.Subscription subscription;

        LimitedBodySubscriber(CatalogTmdbFailure limitFailure, int maximumBytes) { this.limitFailure=limitFailure; this.maximumBytes=maximumBytes; }

        @Override public CompletionStage<byte[]> getBody() { return result; }

        @Override public void onSubscribe(Flow.Subscription subscription) {
            this.subscription = subscription;
            subscription.request(1);
        }

        @Override public void onNext(List<ByteBuffer> buffers) {
            for (ByteBuffer buffer : buffers) {
                if (buffer.remaining() > maximumBytes - body.size()) {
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
