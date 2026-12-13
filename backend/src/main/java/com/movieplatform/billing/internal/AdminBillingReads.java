package com.movieplatform.billing.internal;

import com.movieplatform.identity.AccountReporting;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.sql.Timestamp;
import java.time.*;
import java.time.temporal.ChronoUnit;
import java.util.*;

/** Local current snapshots and latest reservations only; never a payment ledger. */
@Service
class AdminBillingReads {
    private static final Set<String> STATES=Set.of("free","active","trialing","past_due","unpaid","canceled","incomplete","incomplete_expired","paused","unsupported");
    private final JdbcTemplate jdbc;
    private final AccountReporting accounts;
    private final StripeClient stripe;
    AdminBillingReads(JdbcTemplate jdbc,AccountReporting accounts,StripeClient stripe) { this.jdbc=jdbc; this.accounts=accounts; this.stripe=stripe; }
    Plans plans() {
        Instant now=Instant.now(); long active=active(now);
        var plans=BillingCatalog.plans().stream().map(p->new Plan(p.id(),p.name(),p.amountMinor(),p.currency(),p.interval(),p.quality(),p.simultaneousStreams(),p.features(),p.fullFilmPlayback(),p.id().equals("premium")?active:null,"configured")).toList();
        return new Plans(true,stripe.configured(),now,plans);
    }
    Page<SubscriptionRow> subscriptions(int limit,UUID before,String q,String status) {
        if(status!=null && !STATES.contains(status)) throw new BillingProblem(400);
        var selection=select(false,limit,before,q,null,null,status,null);
        var customers=accounts.customers(selection.stream().limit(limit).map(LocalRow::id).toList());
        Instant now=Instant.now();
        return page(selection.stream().limit(limit).map(r->subscription(r,customers.get(r.id()),now)).toList(),selection,limit);
    }
    SubscriptionRow subscription(UUID id) {
        var rows=select(false,1,null,null,null,null,null,id);
        if(rows.isEmpty()) throw new BillingProblem(404);
        return subscription(rows.getFirst(),accounts.customers(List.of(id)).get(id),Instant.now());
    }
    Page<CheckoutRow> checkouts(int limit,UUID before,String q,LocalDate from,LocalDate to) {
        range(from,to);
        var rows=select(true,limit,before,q,from,to,null,null);
        var customers=accounts.customers(rows.stream().limit(limit).map(LocalRow::id).toList());
        return page(rows.stream().limit(limit).map(r->checkout(r,customers.get(r.id()))).toList(),rows,limit);
    }
    CheckoutRow checkout(UUID id) {
        var rows=select(true,1,null,null,null,null,null,id);
        if(rows.isEmpty()) throw new BillingProblem(404);
        return checkout(rows.getFirst(),accounts.customers(List.of(id)).get(id));
    }
    Analytics analytics(LocalDate from,LocalDate to) {
        if(to==null) to=LocalDate.now(ZoneOffset.UTC);
        if(from==null) from=to.minusDays(29);
        range(from,to); Instant now=Instant.now();
        var days=accounts.registrations(from,to);
        var counts=jdbc.query("SELECT status,count(*) FROM billing_accounts WHERE NOT deletion_requested AND subscription_id IS NOT NULL GROUP BY status ORDER BY status",(rs,n)->new StatusCount(rs.getString(1),rs.getLong(2)));
        var totals=jdbc.queryForMap("SELECT count(*) FILTER (WHERE cancel_at_period_end) AS scheduled,count(*) FILTER (WHERE cancellation_pending) AS pending FROM billing_accounts WHERE NOT deletion_requested AND subscription_id IS NOT NULL");
        return new Analytics(true,now,from,to,new Registrations(days.stream().mapToLong(AccountReporting.RegistrationDay::count).sum(),days),new SubscriptionCounts(active(now),((Number)totals.get("scheduled")).longValue(),((Number)totals.get("pending")).longValue(),counts));
    }
    private long active(Instant now) {
        return jdbc.queryForObject("SELECT count(*) FROM billing_accounts WHERE NOT deletion_requested AND status='active' AND period_end>?",Long.class,Timestamp.from(now));
    }
    private static void range(LocalDate from,LocalDate to) {
        if(from!=null && to!=null && (to.isBefore(from) || ChronoUnit.DAYS.between(from,to)>=366)) throw new BillingProblem(400);
    }
    private List<LocalRow> select(boolean checkout,int limit,UUID before,String rawQuery,LocalDate from,LocalDate to,String status,UUID id) {
        String q=rawQuery==null?"":rawQuery.strip();
        if(limit<1 || limit>50 || q.codePointCount(0,q.length())>100) throw new BillingProblem(400);
        String date=checkout?"checkout_reserved_at":"updated_at",reference=checkout?"checkout_session_id":"subscription_id";
        String eligible=checkout?"true":"subscription_id IS NOT NULL AND NOT deletion_requested";
        var sql=new StringBuilder("SELECT account_id,checkout_id,checkout_session_id,checkout_reserved_at,checkout_expires_at,subscription_id,status,period_end,cancel_at_period_end,cancellation_pending,updated_at FROM billing_accounts WHERE "+eligible);
        var args=new ArrayList<Object>();
        if(before!=null) {
            var anchor=jdbc.query("SELECT "+date+" FROM billing_accounts WHERE account_id=? AND "+eligible,(rs,n)->rs.getTimestamp(1),before);
            if(anchor.isEmpty()) throw new BillingProblem(400);
            sql.append(" AND ("+date+",account_id)<(?,?)");args.add(anchor.getFirst());args.add(before);
        }
        if(!q.isEmpty()) { sql.append(" AND (position(lower(?) in lower(account_id::text))>0 OR position(lower(?) in lower("+reference+"))>0)");args.add(q);args.add(q); }
        if(status!=null) { sql.append(" AND status=?");args.add(status); }
        if(id!=null) { sql.append(" AND account_id=?");args.add(id); }
        if(from!=null) { sql.append(" AND checkout_reserved_at>=?");args.add(Timestamp.from(from.atStartOfDay().toInstant(ZoneOffset.UTC))); }
        if(to!=null) { sql.append(" AND checkout_reserved_at<?");args.add(Timestamp.from(to.plusDays(1).atStartOfDay().toInstant(ZoneOffset.UTC))); }
        sql.append(" ORDER BY "+date+" DESC,account_id DESC LIMIT ?");args.add(limit+1);
        return jdbc.query(sql.toString(),AdminBillingReads::local,args.toArray());
    }
    private static LocalRow local(ResultSet rs,int n) throws SQLException {
        return new LocalRow(rs.getObject("account_id",UUID.class),rs.getObject("checkout_id",UUID.class),rs.getString("checkout_session_id"),rs.getTimestamp("checkout_reserved_at").toInstant(),rs.getTimestamp("checkout_expires_at").toInstant(),rs.getString("subscription_id"),rs.getString("status"),rs.getTimestamp("period_end")==null?null:rs.getTimestamp("period_end").toInstant(),rs.getBoolean("cancel_at_period_end"),rs.getBoolean("cancellation_pending"),rs.getTimestamp("updated_at").toInstant());
    }
    private static SubscriptionRow subscription(LocalRow r,AccountReporting.Customer customer,Instant now) { return new SubscriptionRow(r.id(),customer,r.subscription(),r.status(),r.periodEnd(),r.cancel(),r.pending(),r.status().equals("active")&&r.periodEnd()!=null&&r.periodEnd().isAfter(now),r.updated()); }
    private static CheckoutRow checkout(LocalRow r,AccountReporting.Customer customer) { return new CheckoutRow(r.id(),customer,r.session(),r.reservation().toString(),r.reserved(),r.expires(),null,null,null,null); }
    private static <T> Page<T> page(List<T> items,List<LocalRow> rows,int limit) { return new Page<>(items,rows.size()>limit?rows.get(limit-1).id():null); }
    private record LocalRow(UUID id,UUID reservation,String session,Instant reserved,Instant expires,String subscription,String status,Instant periodEnd,boolean cancel,boolean pending,Instant updated) { }
    record Page<T>(List<T> items,UUID nextCursor) { }
    record SubscriptionRow(UUID accountId,AccountReporting.Customer customer,String reference,String status,Instant periodEnd,boolean cancelAtPeriodEnd,boolean cancellationPending,boolean premium,Instant updatedAt) { }
    record CheckoutRow(UUID accountId,AccountReporting.Customer customer,String reference,String reservationId,Instant reservedAt,Instant expiresAt,String paymentStatus,Long amountMinor,String currency,String paymentMethod) { }
    record Plan(String id,String name,int amountMinor,String currency,String interval,String quality,int simultaneousStreams,List<String> features,boolean fullFilmPlayback,Long activeSubscribers,String status) { }
    record Plans(boolean sandbox,boolean available,Instant observedAt,List<Plan> plans) { }
    record Registrations(long total,List<AccountReporting.RegistrationDay> daily) { }
    record StatusCount(String status,long count) { }
    record SubscriptionCounts(long activeSubscribers,long scheduledCancellations,long cancellationRequests,List<StatusCount> statusCounts) { }
    record Analytics(boolean sandbox,Instant observedAt,LocalDate from,LocalDate to,Registrations registrations,SubscriptionCounts subscriptions) { }
}
