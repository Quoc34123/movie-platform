package com.movieplatform.identity.internal;

import com.movieplatform.BackendApplication;
import org.springframework.boot.Banner;
import org.springframework.boot.SpringApplication;
import org.springframework.boot.WebApplicationType;

import java.io.PrintStream;
import java.util.Arrays;
import java.util.Map;

/** Explicit operator entrypoint; never a bean or startup runner in the API/worker. */
public final class IdentityAdminCommand {
    private IdentityAdminCommand() { }

    public static void main(String[] args) {
        // A one-shot command must not be relaunched by development-time restart machinery.
        System.setProperty("spring.devtools.restart.enabled", "false");
        char[] buffer = null;
        int code;
        try {
            String password = null;
            if (args.length == 1) {
                if (System.console() != null) {
                    buffer = System.console().readPassword("Administrator password: ");
                    if (buffer != null) password = new String(buffer);
                } else password = System.getenv("MOVIE_ADMIN_PASSWORD");
            }
            code = execute(args, password, System.out);
        } catch (Exception failure) {
            System.err.println("Administrator provisioning failed.");
            code = 1;
        } finally {
            if (buffer != null) Arrays.fill(buffer, '\0');
        }
        System.exit(code);
    }

    static int execute(String[] args, String password, PrintStream output) {
        try {
            if (args.length != 1) throw new IllegalArgumentException();
            IdentityInput.password(password);
            // Fixed command-line properties outrank inherited profiles and prevent a polling/web runtime.
            try (var context = application().run("--spring.profiles.active=admin",
                    "--spring.main.web-application-type=none", "--logging.level.root=OFF")) {
                context.getBean(IdentityAccounts.class).createAdmin(args[0], password);
            }
            output.println("Administrator created.");
            return 0;
        } catch (Exception failure) {
            // Neither submitted fields nor exception messages belong in operator diagnostics.
            output.println("Administrator provisioning failed.");
            return 1;
        }
    }

    static SpringApplication application() {
        var application = new SpringApplication(BackendApplication.class);
        application.setWebApplicationType(WebApplicationType.NONE);
        application.setBannerMode(Banner.Mode.OFF);
        application.setLogStartupInfo(false);
        application.setDefaultProperties(Map.of("logging.level.root", "OFF"));
        // Config data resolves includes/groups before initializers, before any worker bean can be registered.
        application.addInitializers(context -> {
            if (!Arrays.equals(context.getEnvironment().getActiveProfiles(), new String[]{"admin"})) {
                throw new IllegalStateException("Administrator command requires only the admin profile");
            }
        });
        return application;
    }
}
