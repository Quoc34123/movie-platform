package com.movieplatform.shared;

import org.springframework.security.config.annotation.web.builders.HttpSecurity;

/** Modules may contribute security configuration before the closed fallback rule. */
public interface HttpSecurityPolicy {
    void configure(HttpSecurity http) throws Exception;
}
