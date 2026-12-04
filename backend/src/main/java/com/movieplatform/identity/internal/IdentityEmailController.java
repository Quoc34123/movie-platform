package com.movieplatform.identity.internal;

import com.movieplatform.identity.IdentityRuleViolation;
import com.movieplatform.shared.ApiErrorWriter;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import jakarta.validation.Valid;
import jakarta.validation.constraints.Size;
import org.springframework.boot.autoconfigure.condition.ConditionalOnWebApplication;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.*;
import java.io.IOException;
import java.util.Map;

@RestController
@RequestMapping("/api/v1/auth")
@ConditionalOnWebApplication(type=ConditionalOnWebApplication.Type.SERVLET)
class IdentityEmailController {
    private final IdentityEmails emails;
    private final AuthRateLimiter limits;
    private final AuthCookies cookies;
    private final ApiErrorWriter errors;
    IdentityEmailController(IdentityEmails emails,AuthRateLimiter limits,AuthCookies cookies,ApiErrorWriter errors) {
        this.emails=emails; this.limits=limits; this.cookies=cookies; this.errors=errors;
    }
    @PostMapping("/verification/resend")
    @ResponseStatus(HttpStatus.ACCEPTED)
    Map<String,String> resend(@Valid @RequestBody EmailRequest input) { return request(input,"VERIFY"); }
    @PostMapping("/password/forgot")
    @ResponseStatus(HttpStatus.ACCEPTED)
    Map<String,String> forgot(@Valid @RequestBody EmailRequest input) { return request(input,"RESET"); }
    private Map<String,String> request(EmailRequest input,String purpose) {
        limits.account(input.email()); emails.request(input.email(),purpose);
        return Map.of("message","The request has been processed.");
    }
    @PostMapping("/verification/confirm")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void confirm(@Valid @RequestBody TokenRequest input) { emails.confirm(input.token()); }
    @PostMapping("/password/reset")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void reset(@Valid @RequestBody ResetRequest input,HttpServletRequest request,HttpServletResponse response) {
        emails.reset(input.token(),input.password()); cookies.clear(request,response);
    }
    @ExceptionHandler(AuthFailure.class)
    void failure(AuthFailure failure,HttpServletRequest request,HttpServletResponse response) throws IOException { errors.write(request,response,failure.status()); }
    @ExceptionHandler(IdentityRuleViolation.class)
    void invalid(IdentityRuleViolation failure,HttpServletRequest request,HttpServletResponse response) throws IOException { errors.write(request,response,400); }
    record EmailRequest(@Size(max=300) String email) { @Override public String toString() { return "EmailRequest[redacted]"; } }
    record TokenRequest(@Size(max=43) String token) { @Override public String toString() { return "TokenRequest[redacted]"; } }
    record ResetRequest(@Size(max=43) String token,@Size(max=72) String password) { @Override public String toString() { return "ResetRequest[redacted]"; } }
}
