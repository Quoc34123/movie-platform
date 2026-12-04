package com.movieplatform.identity.internal;

final class AuthFailure extends RuntimeException {
    private final int status;
    AuthFailure(int status) { super("Authentication request failed"); this.status = status; }
    int status() { return status; }
}
