package com.movieplatform.billing.internal;

import com.movieplatform.jobs.JobQueue;
import com.movieplatform.jobs.JobRequest;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;
import tools.jackson.databind.json.JsonMapper;
import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.time.Instant;
import java.util.HexFormat;
import java.util.Set;

@Service
class BillingWebhooks {
    private final String secret;
    private final JdbcTemplate jdbc;
    private final JobQueue jobs;
    private final TransactionTemplate tx;
    private final JsonMapper json;
    BillingWebhooks(@Value("${movie.billing.webhook-secret:}") String secret,JdbcTemplate jdbc,JobQueue jobs,PlatformTransactionManager manager,JsonMapper json) {
        this.secret=secret; this.jdbc=jdbc; this.jobs=jobs; this.tx=new TransactionTemplate(manager); this.json=json;
    }
    void accept(byte[] body,String header) {
        if (!secret.startsWith("whsec_") || secret.length()<16) throw new BillingProblem(503);
        if (body.length>65536) throw new BillingProblem(413);
        verify(body,header);
        String event,sub;
        try {
            var root=json.readTree(body);
            if (!root.path("livemode").isBoolean() || root.path("livemode").asBoolean() || !root.path("object").asText().equals("event")) throw new BillingProblem(400);
            event=root.path("id").asText();
            if (!event.matches("evt_[A-Za-z0-9_]{1,90}")) throw new BillingProblem(400);
            if (!Set.of("customer.subscription.created","customer.subscription.updated","customer.subscription.deleted").contains(root.path("type").asText())) return;
            sub=root.path("data").path("object").path("id").asText();
            if (!sub.matches("sub_[A-Za-z0-9_]{1,90}")) throw new BillingProblem(400);
        } catch (BillingProblem e) { throw e; }
        catch (Exception e) { throw new BillingProblem(400); }
        tx.executeWithoutResult(s->{
            if (jdbc.update("INSERT INTO billing_events(id,subscription_id) VALUES (?,?) ON CONFLICT DO NOTHING",event,sub)==1)
                jobs.enqueue(new JobRequest("billing.sync","{\"eventId\":\""+event+"\"}","billing.sync:"+event));
        });
    }
    private void verify(byte[] body,String header) {
        try {
            if (header==null || header.length()>4096) throw new BillingProblem(400);
            String timestamp=null;
            for (String part:header.split(",")) {
                if (part.startsWith("t=")) { if (timestamp!=null) throw new BillingProblem(400); timestamp=part.substring(2); }
            }
            if (timestamp==null || !timestamp.matches("[0-9]{1,12}")) throw new BillingProblem(400);
            long t=Long.parseLong(timestamp),now=Instant.now().getEpochSecond();
            if (t<now-300 || t>now+300) throw new BillingProblem(400);
            Mac mac=Mac.getInstance("HmacSHA256"); mac.init(new SecretKeySpec(secret.getBytes(StandardCharsets.UTF_8),"HmacSHA256"));
            mac.update((timestamp+".").getBytes(StandardCharsets.UTF_8)); byte[] expected=mac.doFinal(body);
            boolean valid=false;
            for (String part:header.split(",")) if (part.matches("v1=[0-9a-f]{64}")) valid|=MessageDigest.isEqual(expected,HexFormat.of().parseHex(part.substring(3)));
            if (!valid) throw new BillingProblem(400);
        } catch (BillingProblem e) { throw e; }
        catch (Exception e) { throw new BillingProblem(400); }
    }
}
