package com.movieplatform.catalog.internal;

class CatalogProblem extends RuntimeException {
    private final int status;
    CatalogProblem(int status) { this.status = status; }
    int status() { return status; }
}
