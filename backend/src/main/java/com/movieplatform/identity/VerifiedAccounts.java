package com.movieplatform.identity;

import java.util.UUID;

/** Identity-owned, authoritative verification check for server-side business gates. */
public interface VerifiedAccounts {
    boolean isVerified(UUID accountId);
}
