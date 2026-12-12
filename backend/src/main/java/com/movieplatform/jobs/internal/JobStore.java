package com.movieplatform.jobs.internal;

import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Repository;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;

import java.time.Duration;
import java.util.Optional;
import java.util.UUID;

@Repository
@Transactional(propagation = Propagation.REQUIRES_NEW)
class JobStore {
    private final JdbcTemplate jdbc;

    JobStore(JdbcTemplate jdbc) {
        this.jdbc = jdbc;
    }

    public Optional<ClaimedJob> claim(Duration lease) {
        long millis = positiveMillis(lease);
        jdbc.update("""
                UPDATE platform_jobs SET status = 'failed', claim_token = NULL, lease_until = NULL,
                    completed_at = clock_timestamp(), last_error = 'Lease expired on final attempt'
                WHERE status = 'processing' AND lease_until <= clock_timestamp() AND attempts >= max_attempts
                """);
        return jdbc.query("""
                UPDATE platform_jobs SET status = 'processing', attempts = attempts + 1,
                    claim_token = ?, lease_until = clock_timestamp() + (? * interval '1 millisecond')
                WHERE id = (
                    SELECT id FROM platform_jobs
                    WHERE attempts < max_attempts AND (
                        (status = 'queued' AND available_at <= clock_timestamp())
                        OR (status = 'processing' AND lease_until <= clock_timestamp()))
                    ORDER BY created_at, id FOR UPDATE SKIP LOCKED LIMIT 1
                )
                RETURNING id, type, payload::text, attempts, claim_token
                """, (rs, row) -> new ClaimedJob(rs.getObject("id", UUID.class), rs.getString("type"),
                rs.getString("payload"), rs.getInt("attempts"), rs.getObject("claim_token", UUID.class)),
                UUID.randomUUID(), millis).stream().findFirst();
    }

    public boolean renew(ClaimedJob job, Duration lease) {
        return jdbc.update("""
                UPDATE platform_jobs SET lease_until = clock_timestamp() + (? * interval '1 millisecond')
                WHERE id = ? AND claim_token = ? AND status = 'processing' AND lease_until > clock_timestamp()
                """, positiveMillis(lease), job.id(), job.claimToken()) == 1;
    }

    public boolean complete(ClaimedJob job) {
        return jdbc.update("""
                UPDATE platform_jobs SET status = 'succeeded', completed_at = clock_timestamp(),
                    claim_token = NULL, lease_until = NULL
                WHERE id = ? AND claim_token = ? AND status = 'processing' AND lease_until > clock_timestamp()
                """, job.id(), job.claimToken()) == 1;
    }

    public boolean fail(ClaimedJob job, Duration delay, String error) {
        if (delay.isNegative()) throw new IllegalArgumentException("Retry delay must be non-negative");
        return jdbc.update("""
                UPDATE platform_jobs SET status = CASE WHEN attempts >= max_attempts THEN 'failed' ELSE 'queued' END,
                    completed_at = CASE WHEN attempts >= max_attempts THEN clock_timestamp() ELSE NULL END,
                    available_at = clock_timestamp() + (? * interval '1 millisecond'),
                    claim_token = NULL, lease_until = NULL, last_error = ?
                WHERE id = ? AND claim_token = ? AND status = 'processing' AND lease_until > clock_timestamp()
                """, delay.toMillis(), error.substring(0, Math.min(error.length(), 255)), job.id(), job.claimToken()) == 1;
    }

    public boolean defer(ClaimedJob job, Duration delay) {
        long millis = positiveMillis(delay);
        if (delay.compareTo(Duration.ofMinutes(15)) > 0) throw new IllegalArgumentException("Deferral exceeds limit");
        return jdbc.update("""
                UPDATE platform_jobs SET status='queued', attempts=attempts-1,
                    available_at=clock_timestamp() + (? * interval '1 millisecond'),
                    claim_token=NULL, lease_until=NULL, last_error='JobDeferred'
                WHERE id=? AND claim_token=? AND status='processing'
                    AND lease_until > clock_timestamp() AND attempts > 0
                """, millis, job.id(), job.claimToken()) == 1;
    }

    private static long positiveMillis(Duration duration) {
        if (duration.toMillis() <= 0) throw new IllegalArgumentException("Lease must be positive");
        return duration.toMillis();
    }
}
