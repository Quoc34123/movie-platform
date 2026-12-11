package com.movieplatform.identity;

import java.util.UUID;

/** Synchronous local cleanup notification, published inside the account deletion transaction. */
public record AccountDeletionRequested(UUID accountId) { }
