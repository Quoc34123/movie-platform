package com.movieplatform.catalog.internal;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.annotation.Profile;
import org.springframework.stereotype.Component;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

import java.io.IOException;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.time.LocalDate;
import java.time.format.DateTimeParseException;

@Component
@Profile("worker")
class CatalogTmdbClient {
    private static final int MAX_BODY_BYTES = 128 * 1024;
    private final String baseUrl;
    private final String token;
    private final HttpClient http;
    private final JsonMapper json = JsonMapper.builder().build();

    CatalogTmdbClient(@Value("${movie.catalog.tmdb-base-url:https://api.themoviedb.org/3}") String baseUrl,
                      @Value("${movie.catalog.tmdb-token:}") String token) {
        this.baseUrl = baseUrl.endsWith("/") ? baseUrl.substring(0, baseUrl.length() - 1) : baseUrl;
        this.token = token;
        this.http = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(2)).build();
    }

    TmdbDetails fetch(int tmdbId) throws Exception {
        if (token == null || token.isBlank()) throw new IllegalStateException("TMDB token is not configured");
        if (tmdbId <= 0) throw new IllegalArgumentException("TMDB ID must be positive");
        HttpRequest request = HttpRequest.newBuilder(URI.create(baseUrl + "/movie/" + tmdbId))
                .timeout(Duration.ofSeconds(5)).header("Accept", "application/json")
                .header("Authorization", "Bearer " + token).GET().build();
        HttpResponse<java.io.InputStream> response = http.send(request, HttpResponse.BodyHandlers.ofInputStream());
        try (var stream = response.body()) {
            if (response.statusCode() != 200) throw new IOException("TMDB returned non-success status");
            byte[] body = stream.readNBytes(MAX_BODY_BYTES + 1);
            if (body.length > MAX_BODY_BYTES) throw new IOException("TMDB response exceeded limit");
            return parse(body, tmdbId);
        }
    }

    private TmdbDetails parse(byte[] body, int expectedId) throws IOException {
        try {
            JsonNode node = json.readTree(new String(body, StandardCharsets.UTF_8));
            if (node == null || node.get("id") == null || node.get("id").asInt() != expectedId)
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
