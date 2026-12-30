package com.movieplatform.media.internal;

import com.movieplatform.shared.ApiErrorWriter;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.core.Ordered;
import org.springframework.core.annotation.Order;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.RestControllerAdvice;

import java.io.IOException;

@RestControllerAdvice(basePackages = "com.movieplatform.media.internal")
@Order(Ordered.HIGHEST_PRECEDENCE)
class MediaErrors {
    private final ApiErrorWriter errors;
    MediaErrors(ApiErrorWriter errors) { this.errors = errors; }
    @ExceptionHandler(com.movieplatform.catalog.CatalogContentNotFound.class)
    void missing(com.movieplatform.catalog.CatalogContentNotFound failure, HttpServletRequest request, HttpServletResponse response) throws IOException {
        errors.write(request,response,404);
    }
    @ExceptionHandler(MediaProblem.class)
    void failure(MediaProblem failure, HttpServletRequest request, HttpServletResponse response) throws IOException {
        errors.write(request, response, failure.status());
    }
}
