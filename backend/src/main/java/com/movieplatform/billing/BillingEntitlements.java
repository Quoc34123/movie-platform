package com.movieplatform.billing;

import java.util.UUID;

/** PostgreSQL-backed decision; callers must also enforce their own ownership and verification gates. */
public interface BillingEntitlements {
    boolean hasPremium(UUID accountId);
}
