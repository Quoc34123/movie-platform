package com.movieplatform.identity;

import java.util.List;
import java.util.UUID;

/**
 * Owned profile operations. Callers must supply the account UUID from trusted authentication,
 * never an untrusted request field. HTTP authentication adapters are not implemented yet.
 */
public interface IdentityProfiles {
    List<Profile> list(UUID accountId);
    Profile create(UUID accountId, String name);
    Profile rename(UUID accountId, UUID profileId, String name);
    void delete(UUID accountId, UUID profileId);
}
