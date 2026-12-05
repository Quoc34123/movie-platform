package com.movieplatform.catalog.internal;

import com.movieplatform.jobs.JobExecution;
import com.movieplatform.jobs.JobHandler;
import org.springframework.context.annotation.Profile;
import org.springframework.stereotype.Component;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

import java.util.UUID;

@Component
@Profile("worker")
class CatalogTmdbJobHandler implements JobHandler {
    private final CatalogTmdbSync sync;
    private final CatalogTmdbClient client;
    private final JsonMapper json = JsonMapper.builder().build();

    CatalogTmdbJobHandler(CatalogTmdbSync sync, CatalogTmdbClient client) {
        this.sync = sync;
        this.client = client;
    }

    @Override public String type() { return "catalog.tmdb-sync"; }

    @Override public void handle(JobExecution execution) throws Exception {
        JsonNode payload = json.readTree(execution.payload());
        if (payload == null || payload.get("movieId") == null || payload.get("tmdbId") == null
                || payload.get("generation") == null) throw new IllegalArgumentException("Invalid TMDB job payload");
        UUID movieId = UUID.fromString(payload.get("movieId").asText());
        int tmdbId = payload.get("tmdbId").asInt();
        long generation = payload.get("generation").asLong();
        if (tmdbId <= 0 || generation <= 0) throw new IllegalArgumentException("Invalid TMDB job payload");
        if (!sync.isCurrent(movieId, generation)) return;
        TmdbDetails details = client.fetch(tmdbId);
        sync.apply(movieId, generation, details);
    }
}
