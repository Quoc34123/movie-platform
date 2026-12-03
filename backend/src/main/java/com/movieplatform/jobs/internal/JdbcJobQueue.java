package com.movieplatform.jobs.internal;

import com.movieplatform.jobs.JobQueue;
import com.movieplatform.jobs.JobRequest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;

import java.util.UUID;

@Service
class JdbcJobQueue implements JobQueue {
    private final JdbcTemplate jdbc;

    JdbcJobQueue(JdbcTemplate jdbc) {
        this.jdbc = jdbc;
    }

    @Override
    @Transactional(propagation = Propagation.MANDATORY)
    public UUID enqueue(JobRequest request) {
        jdbc.update("""
                INSERT INTO platform_jobs (id, type, payload, deduplication_key)
                VALUES (?, ?, ?::jsonb, ?) ON CONFLICT (type, deduplication_key) DO NOTHING
                """, UUID.randomUUID(), request.type(), request.payload(), request.deduplicationKey());
        return jdbc.queryForObject("SELECT id FROM platform_jobs WHERE type = ? AND deduplication_key = ?",
                UUID.class, request.type(), request.deduplicationKey());
    }
}
