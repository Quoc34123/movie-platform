package com.movieplatform.shared.internal.web;

import com.movieplatform.shared.internal.config.SecurityConfig;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.servlet.DispatcherType;
import jakarta.servlet.RequestDispatcher;
import org.junit.jupiter.api.Test;
import org.slf4j.MDC;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.webmvc.test.autoconfigure.WebMvcTest;
import org.springframework.context.annotation.Import;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.ResultActions;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RestController;

import static org.assertj.core.api.Assertions.assertThat;
import static org.hamcrest.Matchers.matchesPattern;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.csrf;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.user;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

@WebMvcTest(controllers = {HealthController.class, ApiInfrastructureTests.ProbeController.class})
@Import({SecurityConfig.class, ApiInfrastructureTests.ProbeController.class, ApiErrorController.class})
class ApiInfrastructureTests {
    @Autowired MockMvc mvc;

    @Test
    void healthRetainsItsBodyAndGetsAnId() throws Exception {
        mvc.perform(get("/api/v1/health"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.status").value("UP"))
                .andExpect(jsonPath("$.service").value("movie-platform-api"))
                .andExpect(header().string("X-Request-ID", matchesPattern("[A-Za-z0-9._-]{1,64}")));
        assertThat(MDC.get("requestId")).isNull();
    }

    @Test
    void validIdIsReturnedAndVisibleDuringHandlingButDoesNotLeakAfterwards() throws Exception {
        mvc.perform(get("/__test/mdc").with(user("viewer")).header("X-Request-ID", "trace.123_a-b"))
                .andExpect(status().isOk())
                .andExpect(header().string("X-Request-ID", "trace.123_a-b"))
                .andExpect(content().string("trace.123_a-b"));
        assertThat(MDC.get("requestId")).isNull();
    }

    @Test
    void untrustedAndOversizedIdsAreReplaced() throws Exception {
        for (String value : new String[]{"injected\r\nheader", "a".repeat(65), "", "token=secret", "a,b"}) {
            mvc.perform(get("/api/v1/health").header("X-Request-ID", value))
                    .andExpect(status().isOk())
                    .andExpect(header().string("X-Request-ID", matchesPattern("[0-9a-f-]{36}")));
        }
    }

    @Test
    void anonymousSecurityRejectionUsesTheSameProblemContract() throws Exception {
        problem(mvc.perform(get("/api/v1/private?token=never-echo-this")
                .header("X-Request-ID", "anonymous-123")), 401, "AUTHENTICATION_REQUIRED")
                .andExpect(jsonPath("$.instance").value("/api/v1/private"));
    }

    @Test
    void csrfIsStillRequiredAndItsRejectionIsAProblem() throws Exception {
        problem(mvc.perform(post("/__test/input").with(user("viewer"))
                .contentType(MediaType.APPLICATION_JSON).content("{\"name\":\"valid\"}")
                .header("X-Request-ID", "csrf-123")), 403, "ACCESS_DENIED");
    }

    @Test
    void malformedJsonAndValidationDoNotEchoSubmittedSecrets() throws Exception {
        problem(mvc.perform(post("/__test/input").with(user("viewer")).with(csrf())
                .contentType(MediaType.APPLICATION_JSON).content("{\"name\":never-echo-this")
                .header("X-Request-ID", "invalid-json")), 400, "INVALID_REQUEST");
        problem(mvc.perform(post("/__test/input").with(user("viewer")).with(csrf())
                .contentType(MediaType.APPLICATION_JSON).content("{\"name\":\"\"}")
                .header("X-Request-ID", "invalid-field")), 400, "INVALID_REQUEST");
    }

    @Test
    void missingResourcesUnsupportedMethodsAndMediaAreConsistent() throws Exception {
        problem(mvc.perform(get("/__test/missing").with(user("viewer"))
                .header("X-Request-ID", "missing-123")), 404, "NOT_FOUND");
        problem(mvc.perform(post("/api/v1/health").with(user("viewer")).with(csrf())
                .header("X-Request-ID", "method-123")), 405, "METHOD_NOT_ALLOWED")
                .andExpect(header().string("Allow", org.hamcrest.Matchers.containsString("GET")));
        problem(mvc.perform(post("/__test/input").with(user("viewer")).with(csrf())
                .contentType(MediaType.TEXT_PLAIN).content("never-echo-this")
                .header("X-Request-ID", "media-123")), 415, "UNSUPPORTED_MEDIA_TYPE");
    }

    @Test
    void unexpectedExceptionIsSanitizedAndMdcIsCleaned() throws Exception {
        problem(mvc.perform(get("/__test/failure").with(user("viewer"))
                .header("X-Request-ID", "failure-123")), 500, "INTERNAL_ERROR");
        assertThat(MDC.get("requestId")).isNull();
    }

    @Test
    void staticOpenApiContractIsPublicAndDescribesHealth() throws Exception {
        mvc.perform(get("/api/v1/openapi.json"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.openapi").value("3.1.0"))
                .andExpect(jsonPath("$.paths['/api/v1/health'].get.responses['200']").exists())
                .andExpect(jsonPath("$.components.schemas.Problem.required").isArray());
    }

    @Test
    void containerErrorDispatchUsesOriginalPathAndSanitizedProblem() throws Exception {
        problem(mvc.perform(get("/error").with(request -> {
                    request.setDispatcherType(DispatcherType.ERROR);
                    return request;
                })
                .requestAttr(RequestDispatcher.ERROR_STATUS_CODE, 500)
                .requestAttr(RequestDispatcher.ERROR_REQUEST_URI, "/api/v1/original")
                .requestAttr(RequestDispatcher.ERROR_EXCEPTION, new IllegalStateException("never-echo-this"))
                .header("X-Request-ID", "container-error")), 500, "INTERNAL_ERROR")
                .andExpect(jsonPath("$.instance").value("/api/v1/original"));
        assertThat(MDC.get("requestId")).isNull();
    }

    @Test
    void incompatibleAndMalformedAcceptHeadersProduceSanitizedProblems() throws Exception {
        for (String accept : new String[]{"text/html", "{never-echo-this}"}) {
            problem(mvc.perform(get("/api/v1/health").header("Accept", accept)
                    .header("X-Request-ID", "negotiation-123")), 406, "NOT_ACCEPTABLE");
            assertThat(MDC.get("requestId")).isNull();
        }
    }

    private ResultActions problem(ResultActions result, int status, String code) throws Exception {
        return result.andExpect(status().is(status))
                .andExpect(content().contentTypeCompatibleWith(MediaType.APPLICATION_PROBLEM_JSON))
                .andExpect(header().string("Cache-Control", "no-store"))
                .andExpect(jsonPath("$.type").value("about:blank"))
                .andExpect(jsonPath("$.status").value(status))
                .andExpect(jsonPath("$.code").value(code))
                .andExpect(jsonPath("$.title").isNotEmpty())
                .andExpect(jsonPath("$.detail").isNotEmpty())
                .andExpect(jsonPath("$.requestId").value(result.andReturn().getResponse().getHeader("X-Request-ID")))
                .andExpect(content().string(org.hamcrest.Matchers.not(org.hamcrest.Matchers.containsString("never-echo-this"))));
    }

    @RestController
    static class ProbeController {
        @GetMapping("/__test/mdc")
        String mdc() { return MDC.get("requestId"); }

        @GetMapping("/__test/failure")
        String failure() { throw new IllegalStateException("password=never-echo-this"); }

        @PostMapping(value = "/__test/input", consumes = MediaType.APPLICATION_JSON_VALUE)
        Input input(@Valid @RequestBody Input value) { return value; }

        record Input(@NotBlank String name) { }
    }
}
