package com.movieplatform.billing.internal;

import com.movieplatform.shared.ApiErrorWriter;
import com.movieplatform.shared.HttpSecurityPolicy;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.boot.autoconfigure.condition.ConditionalOnWebApplication;
import org.springframework.context.annotation.Bean;
import org.springframework.core.annotation.Order;
import org.springframework.http.HttpMethod;
import org.springframework.http.ResponseEntity;
import org.springframework.security.config.annotation.web.builders.HttpSecurity;
import org.springframework.security.config.http.SessionCreationPolicy;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.security.web.SecurityFilterChain;
import org.springframework.web.bind.annotation.*;
import java.io.IOException;
import java.util.Map;
import java.util.UUID;

@RestController
@ConditionalOnWebApplication(type=ConditionalOnWebApplication.Type.SERVLET)
class BillingController {
    private final Billing billing;
    private final BillingWebhooks webhooks;
    private final StripeClient stripe;
    private final BillingReceipts receipts;
    BillingController(Billing billing,BillingWebhooks webhooks,StripeClient stripe,BillingReceipts receipts) { this.billing=billing; this.webhooks=webhooks; this.stripe=stripe; this.receipts=receipts; }
    @Bean HttpSecurityPolicy billingPublicPolicy() {
        return http->http.authorizeHttpRequests(auth->auth.requestMatchers(HttpMethod.GET,"/api/v1/billing/plans").permitAll());
    }
    @Bean @Order(1) SecurityFilterChain billingWebhookSecurity(HttpSecurity http) throws Exception {
        // This separate chain exempts exactly one machine-authenticated POST. Identity's universal unsafe CSRF rule stays intact.
        return http.securityMatcher(r->r.getMethod().equals("POST") && r.getRequestURI().equals(r.getContextPath()+"/api/v1/billing/webhooks/stripe"))
                .csrf(c->c.disable()).sessionManagement(s->s.sessionCreationPolicy(SessionCreationPolicy.STATELESS))
                .requestCache(c->c.disable()).authorizeHttpRequests(a->a.anyRequest().permitAll()).build();
    }
    @GetMapping("/api/v1/billing/plans") ResponseEntity<?> plans() {
        return response(Map.of("sandbox",true,"notice","SANDBOX ONLY - No real charges. Use Stripe test cards only.","available",stripe.configured(),"plan","Premium - USD 10.00 / month (test)","plans",BillingCatalog.plans()));
    }
    @PostMapping("/api/v1/billing/checkout") ResponseEntity<?> checkout(@AuthenticationPrincipal Jwt jwt) { return response(billing.checkout(account(jwt))); }
    @GetMapping("/api/v1/billing/checkout/status") ResponseEntity<?> paymentStatus(@AuthenticationPrincipal Jwt jwt) { return response(receipts.latest(account(jwt))); }
    @GetMapping("/api/v1/billing/subscription") ResponseEntity<?> subscription(@AuthenticationPrincipal Jwt jwt) { return response(billing.subscription(account(jwt))); }
    @PostMapping("/api/v1/billing/subscription/cancel") ResponseEntity<?> cancel(@AuthenticationPrincipal Jwt jwt) {
        billing.cancel(account(jwt)); return ResponseEntity.accepted().header("Cache-Control","no-store").body(Map.of("message","Cancellation requested. Refresh to see provider confirmation."));
    }
    @PostMapping(value="/api/v1/billing/webhooks/stripe",consumes="application/json") ResponseEntity<Void> webhook(HttpServletRequest request) throws IOException {
        if (request.getContentLengthLong()>65536) throw new BillingProblem(413);
        byte[] raw=request.getInputStream().readNBytes(65537);
        webhooks.accept(raw,request.getHeader("Stripe-Signature"));
        return ResponseEntity.noContent().header("Cache-Control","no-store").build();
    }
    private UUID account(Jwt jwt) {
        try { return UUID.fromString(jwt.getSubject()); } catch (RuntimeException e) { throw new BillingProblem(401); }
    }
    private ResponseEntity<?> response(Object body) { return ResponseEntity.ok().header("Cache-Control","no-store").body(body); }
}

@RestControllerAdvice(basePackages="com.movieplatform.billing.internal")
class BillingErrors {
    private final ApiErrorWriter errors;
    BillingErrors(ApiErrorWriter errors) { this.errors=errors; }
    @ExceptionHandler(BillingProblem.class) void failure(BillingProblem problem,HttpServletRequest request,HttpServletResponse response) throws IOException { errors.write(request,response,problem.status()); }
}
