package com.movieplatform.catalog.internal;

import com.movieplatform.shared.ApiErrorWriter;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.RestControllerAdvice;
import org.springframework.core.annotation.Order;
import org.springframework.core.Ordered;

import java.io.IOException;

@RestControllerAdvice(basePackages = "com.movieplatform.catalog.internal")
@Order(Ordered.HIGHEST_PRECEDENCE)
class CatalogErrors {
    private final ApiErrorWriter errors;
    CatalogErrors(ApiErrorWriter errors) { this.errors = errors; }
    @ExceptionHandler(com.movieplatform.catalog.CatalogDeletionBlocked.class)
    void blocked(com.movieplatform.catalog.CatalogDeletionBlocked failure, HttpServletRequest request, HttpServletResponse response) throws IOException {
        errors.write(request,response,409);
    }
    @ExceptionHandler(CatalogProblem.class)
    void failure(CatalogProblem failure, HttpServletRequest request, HttpServletResponse response) throws IOException {
        if (failure instanceof TmdbRateLimited limited) response.setHeader("Retry-After",Long.toString(limited.seconds));
        errors.write(request, response, failure.status());
    }
}
