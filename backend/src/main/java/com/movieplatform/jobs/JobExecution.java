package com.movieplatform.jobs;

import java.util.UUID;

/** The ID is stable across retries and can identify idempotent output at a provider. */
public record JobExecution(UUID id, String type, String payload, int attempt) {}
