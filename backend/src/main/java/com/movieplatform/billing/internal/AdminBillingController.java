package com.movieplatform.billing.internal;

import com.movieplatform.shared.ApiErrorWriter;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.boot.autoconfigure.condition.ConditionalOnWebApplication;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;
import java.io.IOException;
import java.time.LocalDate;
import java.util.UUID;

@RestController
@RequestMapping("/api/v1/admin/billing")
@ConditionalOnWebApplication(type=ConditionalOnWebApplication.Type.SERVLET)
class AdminBillingController {
    private final AdminBillingReads reads;
    private final ApiErrorWriter errors;
    AdminBillingController(AdminBillingReads reads,ApiErrorWriter errors) { this.reads=reads;this.errors=errors; }
    @GetMapping("/plans") ResponseEntity<?> plans() { return response(reads.plans()); }
    @GetMapping("/subscriptions") ResponseEntity<?> subscriptions(@RequestParam(defaultValue="20") int limit,
            @RequestParam(required=false) UUID before,@RequestParam(required=false) String q,
            @RequestParam(required=false) String status) {
        return response(reads.subscriptions(limit,before,q,status));
    }
    @GetMapping("/subscriptions/{accountId}") ResponseEntity<?> subscription(@PathVariable UUID accountId) { return response(reads.subscription(accountId)); }
    @GetMapping("/checkouts") ResponseEntity<?> checkouts(@RequestParam(defaultValue="20") int limit,
            @RequestParam(required=false) UUID before,@RequestParam(required=false) String q,
            @RequestParam(required=false) LocalDate from,@RequestParam(required=false) LocalDate to) {
        return response(reads.checkouts(limit,before,q,from,to));
    }
    @GetMapping("/checkouts/{accountId}") ResponseEntity<?> checkout(@PathVariable UUID accountId) { return response(reads.checkout(accountId)); }
    @GetMapping("/analytics") ResponseEntity<?> analytics(@RequestParam(required=false) LocalDate from,
            @RequestParam(required=false) LocalDate to) { return response(reads.analytics(from,to)); }
    private static ResponseEntity<?> response(Object body) { return ResponseEntity.ok().header("Cache-Control","no-store").body(body); }
    @ExceptionHandler(BillingProblem.class) void failure(BillingProblem problem,HttpServletRequest request,HttpServletResponse response) throws IOException { errors.write(request,response,problem.status()); }
}
