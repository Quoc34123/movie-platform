package com.movieplatform.identity;

/** Safe business failure; adapters map reasons without exposing submitted values. */
public final class IdentityRuleViolation extends RuntimeException {
    public enum Reason {
        INVALID_INPUT, DUPLICATE_EMAIL, ACCOUNT_NOT_FOUND, PROFILE_NOT_FOUND, PROFILE_LIMIT, LAST_PROFILE
    }

    private final Reason reason;

    public IdentityRuleViolation(Reason reason) {
        super(reason.name());
        this.reason = reason;
    }

    public Reason reason() { return reason; }
}
