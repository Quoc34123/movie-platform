package com.movieplatform.shared;

import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import java.io.IOException;

/** Technical error rendering boundary, without exposing Shared implementation classes. */
public interface ApiErrorWriter {
    void write(HttpServletRequest request, HttpServletResponse response, int status) throws IOException;
}
