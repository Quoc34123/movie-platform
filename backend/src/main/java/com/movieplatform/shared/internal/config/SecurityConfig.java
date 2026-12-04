
package com.movieplatform.shared.internal.config;

import com.movieplatform.shared.internal.web.ApiProblems;
import com.movieplatform.shared.HttpSecurityPolicy;
import org.springframework.beans.factory.ObjectProvider;
import jakarta.servlet.DispatcherType;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.context.annotation.Import;
import org.springframework.boot.autoconfigure.condition.ConditionalOnWebApplication;
import org.springframework.boot.security.autoconfigure.actuate.web.servlet.EndpointRequest;
import org.springframework.core.annotation.Order;
import org.springframework.security.config.annotation.web.builders.HttpSecurity;
import org.springframework.security.web.SecurityFilterChain;

@Configuration
@Import(ApiProblems.class)
@ConditionalOnWebApplication(type = ConditionalOnWebApplication.Type.SERVLET)
public class SecurityConfig {

    @Bean
    @Order(0)
    public SecurityFilterChain managementSecurity(HttpSecurity http) throws Exception {
        // The management listener is never published; monitoring uses the internal Compose network.
        http.securityMatcher(EndpointRequest.to("health", "prometheus"))
                .authorizeHttpRequests(auth -> auth.anyRequest().permitAll());
        return http.build();
    }

    @Bean
    public SecurityFilterChain securityFilterChain(
            HttpSecurity http, ApiProblems problems, ObjectProvider<HttpSecurityPolicy> policies) throws Exception {

        for (var policy : policies.orderedStream().toList()) policy.configure(http);

        http.authorizeHttpRequests(auth -> auth
                .dispatcherTypeMatchers(DispatcherType.ERROR).permitAll()
                .requestMatchers(
                        "/api/v1/health",
                        "/api/v1/openapi.json"
                ).permitAll()
                .anyRequest().authenticated()
        );

        http.exceptionHandling(errors -> errors
                .authenticationEntryPoint((request, response, exception) -> problems.write(request, response, 401))
                .accessDeniedHandler((request, response, exception) -> problems.write(request, response, 403)));

        return http.build();
    }
}
