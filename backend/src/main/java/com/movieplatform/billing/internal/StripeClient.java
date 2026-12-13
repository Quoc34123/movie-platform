package com.movieplatform.billing.internal;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.core.env.Environment;
import org.springframework.stereotype.Component;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;
import java.net.URI;
import java.net.HttpURLConnection;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.util.Map;
import java.util.UUID;
import java.util.stream.Collectors;

/** Bounded adapter for pinned Stripe sandbox operations. No customer/card payloads are logged. */
@Component
class StripeClient {
    static final String VERSION="2025-06-30.basil";
    private final String key,price,base,publicUrl;
    private final JsonMapper json;
    StripeClient(@Value("${movie.billing.secret-key:}") String key,@Value("${movie.billing.price:}") String price,
                 @Value("${movie.billing.endpoint:https://api.stripe.com}") String base,
                 @Value("${movie.identity.public-url:http://localhost:8080}") String publicUrl,JsonMapper json,Environment env) {
        boolean fixture=env.matchesProfiles("billing-test") && base.matches("http://127\\.0\\.0\\.1:[0-9]+(?:/[a-z_-]+)?");
        if (!base.equals("https://api.stripe.com") && !fixture) throw new IllegalArgumentException("Stripe endpoint must be HTTPS Stripe or an explicit loopback test fixture");
        this.key=key; this.price=price; this.base=base; this.publicUrl=publicUrl.replaceAll("/+$",""); this.json=json;
    }
    boolean configured() { return key.matches("sk_test_[A-Za-z0-9_]+") && price.matches("price_[A-Za-z0-9]+") && publicUrl.matches("https?://[^\\s?#]+") ; }
    StripeCheckout checkout(UUID attempt,long expires) {
        validatePrice(request("GET","/v1/prices/"+price,null,null));
        JsonNode result=request("POST","/v1/checkout/sessions",Map.of(
                "mode","subscription","line_items[0][price]",price,"line_items[0][quantity]","1",
                "subscription_data[metadata][checkout_id]",attempt.toString(),"client_reference_id",attempt.toString(),
                "success_url",publicUrl+"/payment/pending","cancel_url",publicUrl+"/payment/cancelled",
                "expires_at",Long.toString(expires),"custom_text[submit][message]","SANDBOX ONLY - No real payment. Use Stripe test cards."),"billing.checkout:"+attempt);
        String id=result.path("id").asText(),url=result.path("url").asText();
        if (!id.startsWith("cs_test_") || !isFalse(result,"livemode") || !url.startsWith("https://checkout.stripe.com/")) throw new BillingProblem(503);
        return new StripeCheckout(id,url);
    }
    StripeSubscription subscription(String id) {
        if (!id.matches("sub_[A-Za-z0-9]+")) throw new BillingProblem(503);
        JsonNode result=request("GET","/v1/subscriptions/"+id,null,null);
        JsonNode items=result.path("items"),data=items.path("data");
        if (!id.equals(result.path("id").asText()) || !isFalse(result,"livemode") || !isFalse(items,"has_more") || !data.isArray() || data.size()!=1) throw new BillingProblem(503);
        JsonNode item=data.get(0);
        boolean supported=true;
        try { validatePrice(item.path("price")); } catch (BillingProblem unsupported) { supported=false; }
        if (item.path("quantity").asInt()!=1) throw new BillingProblem(503);
        try {
            String status=result.path("status").asText();
            if (!java.util.Set.of("active","trialing","past_due","unpaid","canceled","incomplete","incomplete_expired","paused").contains(status)) throw new BillingProblem(503);
            if (!supported) status="unsupported";
            long end=item.path("current_period_end").asLong(0);
            if (end<=0 || !result.path("cancel_at_period_end").isBoolean()) throw new BillingProblem(503);
            // Unexpected pauses/pending changes must not accidentally retain access.
            if (!result.path("pause_collection").isMissingNode() && !result.path("pause_collection").isNull()) status="paused";
            return new StripeSubscription(id,UUID.fromString(result.path("metadata").path("checkout_id").asText()),status,Instant.ofEpochSecond(end),result.path("cancel_at_period_end").asBoolean());
        } catch (IllegalArgumentException e) { throw new BillingProblem(503); }
    }
    StripeCheckoutState checkoutState(String id) {
        if (!id.matches("cs_test_[A-Za-z0-9_]+")) throw new BillingProblem(503);
        JsonNode result=request("GET","/v1/checkout/sessions/"+id,null,null);
        if (!id.equals(result.path("id").asText()) || !isFalse(result,"livemode")) throw new BillingProblem(503);
        String status=result.path("status").asText(),sub=result.path("subscription").asText("");
        if (!java.util.Set.of("open","complete","expired").contains(status) || (status.equals("complete") && !sub.matches("sub_[A-Za-z0-9]+"))) throw new BillingProblem(503);
        return new StripeCheckoutState(status,sub);
    }
    StripePayment payment(String id,UUID attempt) {
        if (!id.matches("cs_test_[A-Za-z0-9_]+")) throw new BillingProblem(503);
        JsonNode result=request("GET","/v1/checkout/sessions/"+id,null,null);
        if (!id.equals(result.path("id").asText()) || !isFalse(result,"livemode")
                || !"subscription".equals(result.path("mode").asText())
                || !attempt.toString().equals(result.path("client_reference_id").asText())) throw new BillingProblem(503);
        String status=result.path("status").asText(),payment=result.path("payment_status").asText();
        if (!java.util.Set.of("open","complete","expired").contains(status)
                || !java.util.Set.of("paid","unpaid","no_payment_required").contains(payment)
                || status.equals("complete") && !result.path("subscription").asText().matches("sub_[A-Za-z0-9]+")) throw new BillingProblem(503);
        String currency=result.path("currency").isNull() || result.path("currency").isMissingNode()?null:result.path("currency").asText();
        if (currency!=null && !currency.matches("[a-z]{3}")) throw new BillingProblem(503);
        Long subtotal=amount(result.path("amount_subtotal")),total=amount(result.path("amount_total"));
        Long discount=amount(result.path("total_details").path("amount_discount")),tax=amount(result.path("total_details").path("amount_tax"));
        if (status.equals("complete") && (currency==null || subtotal==null || total==null)
                || payment.equals("paid") && !status.equals("complete")
                || status.equals("complete") && payment.equals("no_payment_required") && !Long.valueOf(0).equals(total)) throw new BillingProblem(503);
        return new StripePayment(status,payment,currency,subtotal,discount,tax,total);
    }
    private Long amount(JsonNode node) {
        if (node.isMissingNode() || node.isNull()) return null;
        long value=node.asLong(-1);
        if (!node.isIntegralNumber() || !node.canConvertToLong() || value<0 || value>9_007_199_254_740_991L) throw new BillingProblem(503);
        return value;
    }
    void cancel(String id) {
        if (!id.matches("sub_[A-Za-z0-9]+")) throw new BillingProblem(503);
        request("POST","/v1/subscriptions/"+id,Map.of("cancel_at_period_end","true"),"billing.cancel:"+id);
    }
    StripeCheckoutState deletionCheckoutState(String id,UUID attempt) {
        if (!id.matches("cs_test_[A-Za-z0-9_]+")) throw new BillingProblem(503);
        JsonNode result=request("GET","/v1/checkout/sessions/"+id,null,null);
        if (!id.equals(result.path("id").asText()) || !isFalse(result,"livemode")
                || !attempt.toString().equals(result.path("client_reference_id").asText())
                || !"subscription".equals(result.path("mode").asText())) throw new BillingProblem(503);
        String status=result.path("status").asText(),sub=result.path("subscription").asText("");
        if (!java.util.Set.of("open","complete","expired").contains(status)
                || (status.equals("complete") && !sub.matches("sub_[A-Za-z0-9]+"))) throw new BillingProblem(503);
        return new StripeCheckoutState(status,sub);
    }
    void expireCheckout(String id) {
        if (!id.matches("cs_test_[A-Za-z0-9_]+")) throw new BillingProblem(503);
        request("POST","/v1/checkout/sessions/"+id+"/expire",Map.of(),"billing.delete.expire:"+id);
        // Caller retrieves again. An already completed/expired race is resolved on the next retry.
    }
    void cancelImmediately(String id,UUID attempt) {
        String status=deletionSubscriptionStatus(id,attempt);
        if (terminal(status)) return;
        // DELETE is idempotent; no idempotency header. Do not request a final invoice or proration.
        request("DELETE","/v1/subscriptions/"+id,null,null);
        if (!terminal(deletionSubscriptionStatus(id,attempt))) throw new BillingProblem(503);
    }
    private String deletionSubscriptionStatus(String id,UUID attempt) {
        if (!id.matches("sub_[A-Za-z0-9]+")) throw new BillingProblem(503);
        JsonNode result=request("GET","/v1/subscriptions/"+id,null,null);
        if (!id.equals(result.path("id").asText()) || !isFalse(result,"livemode")
                || !attempt.toString().equals(result.path("metadata").path("checkout_id").asText())) throw new BillingProblem(503);
        String status=result.path("status").asText();
        if (!java.util.Set.of("active","trialing","past_due","unpaid","canceled","incomplete","incomplete_expired","paused").contains(status)) throw new BillingProblem(503);
        return status;
    }
    private boolean terminal(String status) { return status.equals("canceled") || status.equals("incomplete_expired"); }
    private void validatePrice(JsonNode node) {
        if (!price.equals(node.path("id").asText()) || !isFalse(node,"livemode")
                || !node.path("currency").asText().equals(BillingCatalog.CURRENCY) || node.path("unit_amount").asInt()!=BillingCatalog.PREMIUM_AMOUNT
                || !node.path("recurring").path("interval").asText().equals(BillingCatalog.INTERVAL)
                || node.path("recurring").path("interval_count").asInt()!=1) throw new BillingProblem(503);
    }
    private boolean isFalse(JsonNode node,String name) { return node.path(name).isBoolean() && !node.path(name).asBoolean(); }
    private JsonNode request(String method,String path,Map<String,String> form,String idempotency) {
        if (!configured()) throw new BillingProblem(503);
        HttpURLConnection connection=null;
        try {
            connection=(HttpURLConnection)URI.create(base+path).toURL().openConnection();
            connection.setConnectTimeout(2000); connection.setReadTimeout(3000); connection.setInstanceFollowRedirects(false);
            connection.setRequestMethod(method);
            connection.setRequestProperty("Authorization","Bearer "+key);
            connection.setRequestProperty("Stripe-Version",VERSION);
            if (idempotency!=null) connection.setRequestProperty("Idempotency-Key",idempotency);
            if (form!=null) {
                byte[] bytes=form.entrySet().stream().sorted(Map.Entry.comparingByKey()).map(e->encode(e.getKey())+"="+encode(e.getValue())).collect(Collectors.joining("&")).getBytes(StandardCharsets.UTF_8);
                connection.setDoOutput(true); connection.setFixedLengthStreamingMode(bytes.length);
                connection.setRequestProperty("Content-Type","application/x-www-form-urlencoded");
                try (var out=connection.getOutputStream()) { out.write(bytes); }
            }
            if (connection.getResponseCode()<200 || connection.getResponseCode()>=300) throw new BillingProblem(503);
            try (var in=connection.getInputStream(); var out=new java.io.ByteArrayOutputStream()) {
                byte[] buffer=new byte[4096]; int n; long deadline=System.nanoTime()+java.time.Duration.ofSeconds(5).toNanos();
                while ((n=in.read(buffer))!=-1) {
                    if (out.size()+n>65536 || System.nanoTime()>deadline) throw new BillingProblem(503);
                    out.write(buffer,0,n);
                }
                return json.readTree(out.toByteArray());
            }
        } catch (BillingProblem e) { throw e; }
        catch (Exception e) { throw new BillingProblem(503); }
        finally { if (connection!=null) connection.disconnect(); }
    }
    private String encode(String value) { return URLEncoder.encode(value,StandardCharsets.UTF_8); }
}
record StripeCheckout(String id,String url) { }
record StripePayment(String status,String paymentStatus,String currency,Long subtotal,Long discount,Long tax,Long total) { }
record StripeCheckoutState(String status,String subscriptionId) { }
record StripeSubscription(String id,UUID checkoutId,String status,Instant periodEnd,boolean cancelAtPeriodEnd) { }
