package com.movieplatform.catalog.internal;

import com.movieplatform.jobs.JobQueue;
import com.movieplatform.jobs.JobRequest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;

import java.util.UUID;

record TmdbSyncInput(Integer tmdbId) { }
record TmdbSyncQueued(UUID jobId) { }

@Service
class CatalogTmdbSync {
    private final JdbcTemplate jdbc;
    private final JobQueue jobs;
    private final TransactionTemplate transactions;

    CatalogTmdbSync(JdbcTemplate jdbc, JobQueue jobs, PlatformTransactionManager manager) {
        this.jdbc = jdbc;
        this.jobs = jobs;
        this.transactions = new TransactionTemplate(manager);
    }

    TmdbSyncQueued enqueue(UUID movieId, TmdbSyncInput input) {
        if (input == null || input.tmdbId() == null || input.tmdbId() <= 0) throw new CatalogProblem(400);
        return transactions.execute(status -> {
            var generations = jdbc.query("""
                    UPDATE catalog_movies SET sync_generation = sync_generation + 1 WHERE id = ? AND content_type='MOVIE'
                    RETURNING sync_generation
                    """, (rs, row) -> rs.getLong(1), movieId);
            if (generations.isEmpty()) {
                boolean exists=Boolean.TRUE.equals(jdbc.queryForObject("SELECT EXISTS(SELECT 1 FROM catalog_movies WHERE id=?)",Boolean.class,movieId));
                throw new CatalogProblem(exists?400:404);
            }
            long generation = generations.getFirst();
            String payload = "{\"movieId\":\"" + movieId + "\",\"tmdbId\":" + input.tmdbId()
                    + ",\"generation\":" + generation + "}";
            UUID jobId = jobs.enqueue(new JobRequest("catalog.tmdb-sync", payload,
                    "catalog-tmdb:" + movieId + ":" + generation));
            return new TmdbSyncQueued(jobId);
        });
    }

    boolean isCurrent(UUID movieId, long generation) {
        return jdbc.queryForObject("SELECT count(*) FROM catalog_movies WHERE id = ? AND sync_generation = ? AND content_type='MOVIE'",
                Integer.class, movieId, generation) == 1;
    }

    boolean apply(UUID movieId, long generation, TmdbDetails details) {
        return jdbc.update("""
                UPDATE catalog_movies SET title = ?, synopsis = ?, release_year = ?, updated_at = CURRENT_TIMESTAMP
                WHERE id = ? AND sync_generation = ? AND content_type='MOVIE'
                """, details.title(), details.synopsis(), details.releaseYear(), movieId, generation) == 1;
    }
}
