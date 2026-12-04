package com.movieplatform.identity.internal;

import com.movieplatform.TestcontainersConfiguration;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.web.server.servlet.ServletWebServerFactory;
import org.springframework.context.annotation.Import;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;
import org.testcontainers.postgresql.PostgreSQLContainer;

import java.io.ByteArrayOutputStream;
import java.io.PrintStream;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
import java.util.concurrent.TimeUnit;

import static org.assertj.core.api.Assertions.*;

@SpringBootTest
@ActiveProfiles("api")
@Import(TestcontainersConfiguration.class)
class IdentityAdminCommandTests {
    @Autowired IdentityAccounts accounts;
    @Autowired IdentityPasswords passwords;
    @Autowired JdbcTemplate jdbc;
    @Autowired PostgreSQLContainer postgres;

    @BeforeEach
    void clean() { jdbc.execute("TRUNCATE identity_email_deliveries, identity_email_tokens, identity_refresh_tokens, identity_sessions, identity_audit_log, identity_profiles, identity_accounts"); }

    @Test
    void missingPasswordAndInvalidArgumentCountsFailBeforeStartingContext() {
        var output = new ByteArrayOutputStream();
        try (var console = new PrintStream(output, true, StandardCharsets.UTF_8)) {
            assertThat(IdentityAdminCommand.execute(new String[]{"admin@example.com"}, null, console)).isEqualTo(1);
            assertThat(IdentityAdminCommand.execute(new String[]{}, IdentityAccountsTests.PASSWORD, console)).isEqualTo(1);
            assertThat(IdentityAdminCommand.execute(new String[]{"admin@example.com", "extra"}, IdentityAccountsTests.PASSWORD, console)).isEqualTo(1);
        }
        assertThat(output.toString(StandardCharsets.UTF_8)).doesNotContain(IdentityAccountsTests.PASSWORD, "admin@example.com");
        assertThat(jdbc.queryForObject("SELECT count(*) FROM identity_accounts", Integer.class)).isZero();
    }

    @Test
    void dedicatedContextHasNoHttpFactoryOrJobWorker() {
        try (var context = IdentityAdminCommand.application().run(databaseArguments())) {
            assertThat(context.getBeanNamesForType(ServletWebServerFactory.class)).isEmpty();
            assertThat(context.containsBean("jobWorker")).isFalse();
            assertThat(context.getEnvironment().getActiveProfiles()).containsExactly("admin");
        }
    }

    @Test
    void includedWorkerProfileIsRejectedBeforeCommandBeansStart() {
        refusesAdditionalProfiles("--spring.profiles.include=worker");
    }

    @Test
    void groupedWorkerProfileIsRejectedBeforeCommandBeansStart() {
        refusesAdditionalProfiles("--spring.profiles.group.admin[0]=worker");
    }

    private void refusesAdditionalProfiles(String profileSetting) {
        var arguments = new ArrayList<>(Arrays.asList(databaseArguments()));
        arguments.add(profileSetting);
        assertThatThrownBy(() -> {
            try (var ignored = IdentityAdminCommand.application().run(arguments.toArray(String[]::new))) {
                // Even a briefly started worker violates this operator command's isolation.
            }
        }).isInstanceOf(IllegalStateException.class)
                .hasMessage("Administrator command requires only the admin profile");
    }

    @Test
    void realProcessCreatesUnverifiedAdminAndOneProfileWithoutLeakingPassword() throws Exception {
        var result = launch("admin@example.com", IdentityAccountsTests.PASSWORD);
        assertThat(result.exitCode()).withFailMessage("Admin process failed: %s", result.output()).isZero();
        assertThat(result.output()).contains("Administrator created.")
                .doesNotContain(IdentityAccountsTests.PASSWORD, "admin@example.com");
        var row = jdbc.queryForMap("SELECT role, email_verified, password_hash FROM identity_accounts WHERE email = 'admin@example.com'");
        assertThat(row.get("role")).isEqualTo("ADMIN");
        assertThat(row.get("email_verified")).isEqualTo(false);
        assertThat(passwords.matches(IdentityAccountsTests.PASSWORD, (String) row.get("password_hash"))).isTrue();
        assertThat(jdbc.queryForObject("SELECT name FROM identity_profiles", String.class)).isEqualTo("Admin");
        assertThat(jdbc.queryForObject("SELECT event FROM identity_audit_log", String.class)).isEqualTo("ADMIN_CREATED");
    }

    @Test
    void realProcessCannotPromoteAnExistingViewerOrEchoInvalidInput() throws Exception {
        var id = accounts.createViewer("viewer@example.com", IdentityAccountsTests.PASSWORD, "Viewer");
        var duplicate = launch("VIEWER@example.com", "replacement-password");
        assertThat(duplicate.exitCode()).isEqualTo(1);
        assertThat(duplicate.output()).contains("Administrator provisioning failed.")
                .doesNotContain("replacement-password", "VIEWER@example.com");
        assertThat(jdbc.queryForObject("SELECT role FROM identity_accounts WHERE id = ?", String.class, id)).isEqualTo("VIEWER");
        assertThat(passwords.matches(IdentityAccountsTests.PASSWORD,
                jdbc.queryForObject("SELECT password_hash FROM identity_accounts WHERE id = ?", String.class, id))).isTrue();
        var invalid = launch("never-echo-this-invalid-email", "too-short");
        assertThat(invalid.exitCode()).isEqualTo(1);
        assertThat(invalid.output()).doesNotContain("never-echo-this-invalid-email", "too-short");
        assertThat(jdbc.queryForObject("SELECT count(*) FROM identity_accounts", Integer.class)).isEqualTo(1);
    }

    private String[] databaseArguments() {
        return new String[]{"--spring.profiles.active=admin", "--spring.datasource.url=" + postgres.getJdbcUrl(),
                "--spring.datasource.username=" + postgres.getUsername(), "--spring.datasource.password=" + postgres.getPassword()};
    }

    private Result launch(String email, String password) throws Exception {
        Path output = Files.createTempFile("identity-admin-", ".log");
        var command = new ArrayList<>(List.of(Path.of(System.getProperty("java.home"), "bin", "java").toString(),
                "-Xmx192m", "-cp", System.getProperty("java.class.path"), IdentityAdminCommand.class.getName(), email));
        assertThat(command).doesNotContain(password);
        var builder = new ProcessBuilder(command).redirectErrorStream(true).redirectOutput(output.toFile());
        builder.environment().put("MOVIE_ADMIN_PASSWORD", password);
        builder.environment().put("SPRING_DATASOURCE_URL", postgres.getJdbcUrl());
        builder.environment().put("SPRING_DATASOURCE_USERNAME", postgres.getUsername());
        builder.environment().put("SPRING_DATASOURCE_PASSWORD", postgres.getPassword());
        // Inherited profiles must not turn this command into an API or polling worker.
        builder.environment().put("SPRING_PROFILES_ACTIVE", "api,worker");
        Process process = builder.start();
        try {
            assertThat(process.waitFor(90, TimeUnit.SECONDS)).as("admin command terminates").isTrue();
            return new Result(process.exitValue(), Files.readString(output));
        } finally {
            if (process.isAlive()) process.destroyForcibly().waitFor(10, TimeUnit.SECONDS);
            Files.deleteIfExists(output);
        }
    }

    private record Result(int exitCode, String output) { }
}
