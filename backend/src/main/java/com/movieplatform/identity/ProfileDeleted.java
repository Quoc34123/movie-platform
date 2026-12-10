package com.movieplatform.identity;

import java.util.UUID;

/** Synchronous notification inside profile deletion's transaction. Listeners must join that transaction. */
public record ProfileDeleted(UUID profileId) { }
