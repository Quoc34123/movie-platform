package com.movieplatform.identity.internal;

import com.movieplatform.identity.IdentityRuleViolation;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;
import org.springframework.security.crypto.password.DelegatingPasswordEncoder;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Component;

import java.util.Map;

@Component
class IdentityPasswords {
    private final PasswordEncoder encoder = new DelegatingPasswordEncoder(
            "bcrypt", Map.of("bcrypt", new BCryptPasswordEncoder(12)));

    String encode(String value) {
        IdentityInput.password(value);
        return encoder.encode(value);
    }

    boolean matches(String value, String encoded) {
        try {
            IdentityInput.password(value);
            return encoder.matches(value, encoded);
        } catch (IdentityRuleViolation failure) {
            return false;
        }
    }
}
