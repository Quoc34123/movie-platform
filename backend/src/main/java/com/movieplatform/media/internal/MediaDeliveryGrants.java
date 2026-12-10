package com.movieplatform.media.internal;

import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;
import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.time.Clock;
import java.time.Instant;
import java.util.Base64;
import java.util.UUID;
import java.util.regex.Pattern;

/** Separate from Identity JWTs and from the gateway's origin credential. */
@Component
class MediaDeliveryGrants {
    static final String UUID_PATTERN="[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";
    private static final Pattern PATH=Pattern.compile("/media/hls/("+UUID_PATTERN+")/("+UUID_PATTERN+")/(?:master\\.m3u8|(?:[2-9]|[1-9][0-9]{1,3})/(?:index\\.m3u8|segment[0-9]{5}\\.ts))");
    private static final Pattern TOKEN=Pattern.compile("v1\\.([0-9]{1,12})\\.("+UUID_PATTERN+")\\.("+UUID_PATTERN+")\\.([A-Za-z0-9_-]{43})");
    private static final Pattern VIEWER=Pattern.compile("v2\\.([0-9]{1,12})\\.("+UUID_PATTERN+")\\.("+UUID_PATTERN+")\\.("+UUID_PATTERN+")\\.([A-Za-z0-9_-]{43})");
    private final String signing,edge;
    private final Clock clock;
    @Autowired
    MediaDeliveryGrants(@Value("${movie.media.delivery-signing-key:}") String signing,
                        @Value("${movie.media.edge-secret:}") String edge) {
        this(signing,edge,Clock.systemUTC());
    }
    MediaDeliveryGrants(String signing,String edge,Clock clock) { this.signing=signing; this.edge=edge; this.clock=clock; }
    private void configured() {
        if(!signing.matches("[A-Za-z0-9_-]{32,128}") || !edge.matches("[A-Za-z0-9_-]{32,128}") || signing.equals(edge)) throw new MediaProblem(503);
    }
    void checkEdge(String candidate) {
        configured();
        if(candidate==null || candidate.length()>128 || !MessageDigest.isEqual(edge.getBytes(StandardCharsets.UTF_8),candidate.getBytes(StandardCharsets.UTF_8))) throw new MediaProblem(403);
    }
    DeliveryGrant issue(UUID asset,UUID attempt) {
        configured();
        Instant expires=Instant.ofEpochSecond(clock.instant().getEpochSecond()+120);
        String payload="v1."+expires.getEpochSecond()+"."+asset+"."+attempt;
        return new DeliveryGrant(payload+"."+signature(payload),expires);
    }
    DeliveryGrant issueViewer(UUID asset,UUID attempt,UUID session,Instant lease) {
        configured();
        long now=clock.instant().getEpochSecond();
        Instant expires=Instant.ofEpochSecond(Math.min(lease.getEpochSecond(),now+120));
        if(expires.getEpochSecond()<=now) throw new MediaProblem(503);
        String payload="v2."+expires.getEpochSecond()+"."+asset+"."+attempt+"."+session;
        return new DeliveryGrant(payload+"."+signature(payload),expires);
    }
    ViewerCapability verifyViewer(String path,String token) {
        configured();
        if(path==null || path.length()>220 || token==null || token.length()>200) throw new MediaProblem(403);
        var match=PATH.matcher(path); var credential=VIEWER.matcher(token);
        if(!match.matches() || !credential.matches()) throw new MediaProblem(403);
        String payload=token.substring(0,token.lastIndexOf('.'));
        if(!MessageDigest.isEqual(signature(payload).getBytes(StandardCharsets.US_ASCII),credential.group(5).getBytes(StandardCharsets.US_ASCII))) throw new MediaProblem(403);
        long now=clock.instant().getEpochSecond(),expires=Long.parseLong(credential.group(1));
        if(expires<=now || expires>now+120 || !match.group(1).equals(credential.group(2)) || !match.group(2).equals(credential.group(3))) throw new MediaProblem(403);
        return new ViewerCapability(path.substring("/media/".length()),UUID.fromString(credential.group(4)));
    }
    String verify(String path,String token) {
        configured();
        if(path==null || path.length()>220 || token==null || token.length()>200) throw new MediaProblem(403);
        var match=PATH.matcher(path); var credential=TOKEN.matcher(token);
        if(!match.matches() || !credential.matches()) throw new MediaProblem(403);
        String payload=token.substring(0,token.lastIndexOf('.'));
        if(!MessageDigest.isEqual(signature(payload).getBytes(StandardCharsets.US_ASCII),credential.group(4).getBytes(StandardCharsets.US_ASCII))) throw new MediaProblem(403);
        long now=clock.instant().getEpochSecond(), expires=Long.parseLong(credential.group(1));
        if(expires<=now || expires>now+120 || !match.group(1).equals(credential.group(2)) || !match.group(2).equals(credential.group(3))) throw new MediaProblem(403);
        return path.substring("/media/".length());
    }
    private String signature(String payload) {
        try {
            var mac=Mac.getInstance("HmacSHA256");
            mac.init(new SecretKeySpec(signing.getBytes(StandardCharsets.UTF_8),"HmacSHA256"));
            String domain=payload.startsWith("v2.")?"viewer-playback\n":"admin-preview\n";
            return Base64.getUrlEncoder().withoutPadding().encodeToString(mac.doFinal((domain+payload).getBytes(StandardCharsets.UTF_8)));
        } catch(java.security.GeneralSecurityException unavailable) { throw new MediaProblem(503); }
    }
}

record DeliveryGrant(String token,Instant expiresAt) { }
record ViewerCapability(String key,UUID session) { }
