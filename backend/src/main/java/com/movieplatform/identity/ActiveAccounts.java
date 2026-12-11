package com.movieplatform.identity;

import java.util.UUID;

/** Locks the authoritative account row in the caller's transaction, before other module locks. */
public interface ActiveAccounts {
    /** False when the account is absent or unverified. Requires an existing transaction. */
    boolean lockVerified(UUID accountId);
}
