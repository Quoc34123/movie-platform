package com.movieplatform.shared.internal.web;

/** Public error representation; never populate it from exception messages or submitted values. */
public record ApiProblem(String type, String title, int status, String detail,
                         String instance, String code, String requestId) {
}
