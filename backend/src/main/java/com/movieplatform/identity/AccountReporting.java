package com.movieplatform.identity;

import java.time.LocalDate;
import java.util.Collection;
import java.util.List;
import java.util.Map;
import java.util.UUID;

/** Bounded retained-account reporting; contains no authentication or session data. */
public interface AccountReporting {
    Map<UUID, Customer> customers(Collection<UUID> ids);
    List<RegistrationDay> registrations(LocalDate from, LocalDate to);
    record Customer(UUID id, String email, String name) { }
    record RegistrationDay(LocalDate date, long count) { }
}
