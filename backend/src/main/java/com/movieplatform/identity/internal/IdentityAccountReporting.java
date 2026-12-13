package com.movieplatform.identity.internal;

import com.movieplatform.identity.AccountReporting;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import java.sql.Timestamp;
import java.time.LocalDate;
import java.time.ZoneOffset;
import java.time.temporal.ChronoUnit;
import java.util.*;

@Service
class IdentityAccountReporting implements AccountReporting {
    private final JdbcTemplate jdbc;
    IdentityAccountReporting(JdbcTemplate jdbc) { this.jdbc=jdbc; }
    public Map<UUID,Customer> customers(Collection<UUID> ids) {
        if(ids.size()>50) throw new IllegalArgumentException("At most 50 customers");
        if(ids.isEmpty()) return Map.of();
        String placeholders=String.join(",",Collections.nCopies(ids.size(),"?"));
        var rows=jdbc.query("SELECT a.id,a.email,(SELECT p.name FROM identity_profiles p WHERE p.account_id=a.id ORDER BY p.slot LIMIT 1) AS name FROM identity_accounts a WHERE a.id IN ("+placeholders+")",
            (rs,n)->new Customer(rs.getObject("id",UUID.class),rs.getString("email"),rs.getString("name")),ids.toArray());
        var result=new HashMap<UUID,Customer>();
        rows.forEach(row->result.put(row.id(),row));
        return Map.copyOf(result);
    }
    public List<RegistrationDay> registrations(LocalDate from,LocalDate to) {
        if(from==null || to==null || to.isBefore(from) || ChronoUnit.DAYS.between(from,to)>=366) throw new IllegalArgumentException("Invalid registration range");
        var rows=jdbc.query("SELECT (created_at AT TIME ZONE 'UTC')::date AS day,count(*) AS total FROM identity_accounts WHERE created_at>=? AND created_at<? GROUP BY day ORDER BY day",
            (rs,n)->new RegistrationDay(rs.getDate("day").toLocalDate(),rs.getLong("total")),
            Timestamp.from(from.atStartOfDay().toInstant(ZoneOffset.UTC)),Timestamp.from(to.plusDays(1).atStartOfDay().toInstant(ZoneOffset.UTC)));
        var counts=new HashMap<LocalDate,Long>(); rows.forEach(row->counts.put(row.date(),row.count()));
        return from.datesUntil(to.plusDays(1)).map(day->new RegistrationDay(day,counts.getOrDefault(day,0L))).toList();
    }
}
