package com.movieplatform.activity.internal;

import com.movieplatform.shared.HttpSecurityPolicy;
import org.springframework.boot.autoconfigure.condition.ConditionalOnWebApplication;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.http.HttpMethod;

@Configuration(proxyBeanMethods=false)
@ConditionalOnWebApplication(type=ConditionalOnWebApplication.Type.SERVLET)
class RankingSecurity {
    @Bean HttpSecurityPolicy rankingPolicy() {
        return http->http.authorizeHttpRequests(auth->auth.requestMatchers(HttpMethod.GET,"/api/v1/rankings").permitAll());
    }
}
