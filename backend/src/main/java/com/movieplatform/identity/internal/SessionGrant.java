package com.movieplatform.identity.internal;

import java.time.Instant;
import java.util.UUID;

record SessionGrant(UUID accountId, UUID sessionId, String role, String refreshToken, Instant expiresAt) {
    @Override public String toString() { return "SessionGrant[redacted]"; }
}
