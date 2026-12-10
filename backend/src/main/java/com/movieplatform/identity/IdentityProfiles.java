package com.movieplatform.identity;

import java.util.List;
import java.util.UUID;

/**
 * Owned profile operations. Callers must supply the account UUID from trusted authentication,
 * never an untrusted request field. The HTTP adapter derives it from a validated JWT.
 */
public interface IdentityProfiles {
    List<Profile> list(UUID accountId);
    Profile create(UUID accountId, String name);
    Profile rename(UUID accountId, UUID profileId, String name);
    void delete(UUID accountId, UUID profileId);
    /** Requires an existing transaction; holds the profile's account lock until the caller commits. */
    void lockOwned(UUID accountId, UUID profileId);
}
