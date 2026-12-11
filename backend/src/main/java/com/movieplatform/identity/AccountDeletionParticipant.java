package com.movieplatform.identity;

import java.util.UUID;

/** Durable remote cleanup extension. Called outside a transaction, possibly more than once. */
public interface AccountDeletionParticipant {
    /** Return only after cleanup is confirmed complete; throw to retain pending work for retry. */
    void erase(UUID accountId);
}
