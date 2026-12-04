package com.movieplatform.identity.internal;

import com.movieplatform.identity.IdentityRuleViolation;
import jakarta.validation.Validator;
import jakarta.validation.constraints.Email;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;
import org.springframework.stereotype.Component;

import java.nio.charset.StandardCharsets;
import java.util.Locale;

import static com.movieplatform.identity.IdentityRuleViolation.Reason.INVALID_INPUT;

@Component
class IdentityInput {
    private final Validator validator;

    IdentityInput(Validator validator) { this.validator = validator; }

    String email(String value) {
        if (value == null || value.length() > 300) throw invalid();
        String normalized = value.strip().toLowerCase(Locale.ROOT);
        if (!normalized.chars().allMatch(c -> c > 32 && c < 127)
                || !validator.validate(new EmailInput(normalized)).isEmpty()) throw invalid();
        return normalized;
    }

    static String name(String value) {
        if (value == null || value.length() > 200 || !validUnicode(value)) throw invalid();
        String name = value.strip();
        if (name.isEmpty() || name.codePointCount(0, name.length()) > 50
                || name.codePoints().anyMatch(Character::isISOControl)) throw invalid();
        return name;
    }

    static void password(String value) {
        if (value == null || value.length() > 72 || !validUnicode(value) || value.indexOf('\0') >= 0
                || value.codePointCount(0, value.length()) < 12
                || value.getBytes(StandardCharsets.UTF_8).length > 72) throw invalid();
    }

    private static boolean validUnicode(String value) {
        for (int i = 0; i < value.length(); i++) {
            char c = value.charAt(i);
            if (Character.isHighSurrogate(c)) {
                if (++i == value.length() || !Character.isLowSurrogate(value.charAt(i))) return false;
            } else if (Character.isLowSurrogate(c)) return false;
        }
        return true;
    }

    private static IdentityRuleViolation invalid() { return new IdentityRuleViolation(INVALID_INPUT); }

    private record EmailInput(@NotBlank @Email @Size(max = 254) String email) { }
}
