package com.movieplatform.media.internal;

import org.junit.jupiter.api.Test;
import java.time.*;
import java.util.UUID;
import static org.assertj.core.api.Assertions.*;

class MediaDeliveryGrantsTests {
    static final String SIGNING="public-fixture-delivery-signing-key-0001";
    static final String EDGE="public-fixture-delivery-edge-key-0000001";
    final Instant now=Instant.parse("2026-12-06T03:00:00Z");
    final UUID asset=UUID.randomUUID(), attempt=UUID.randomUUID();
    final String prefix="/media/hls/"+asset+"/"+attempt+"/";
    MediaDeliveryGrants grants(Instant time) { return new MediaDeliveryGrants(SIGNING,EDGE,Clock.fixed(time,ZoneOffset.UTC)); }

    @Test void scopedCapabilityAcceptsOnlyGeneratedObjectsAndExpiresAtBoundary() {
        var grant=grants(now).issue(asset,attempt);
        assertThat(grant.expiresAt()).isEqualTo(now.plusSeconds(120));
        for(String file:new String[]{"master.m3u8","180/index.m3u8","1080/segment00001.ts"})
            assertThat(grants(now.plusSeconds(119)).verify(prefix+file,grant.token())).isEqualTo((prefix+file).substring(7));
        problem(403,()->grants(now.plusSeconds(120)).verify(prefix+"master.m3u8",grant.token()));
        problem(403,()->grants(now.minusSeconds(1)).verify(prefix+"master.m3u8",grant.token()));
    }
    @Test void forgedCrossAssetAndCrossAttemptCapabilitiesAreRejected() {
        String token=grants(now).issue(asset,attempt).token();
        problem(403,()->grants(now).verify(prefix+"master.m3u8",token.substring(0,token.length()-2)+"XX"));
        problem(403,()->grants(now).verify(prefix.replace(asset.toString(),UUID.randomUUID().toString())+"master.m3u8",token));
        problem(403,()->grants(now).verify(prefix.replace(attempt.toString(),UUID.randomUUID().toString())+"master.m3u8",token));
        problem(403,()->grants(now).verify(prefix+"master.m3u8",token.replace("v1.","viewer.")));
        problem(403,()->grants(now).verify(prefix+"master.m3u8",null));
        problem(403,()->grants(now).verify(prefix+"master.m3u8","x".repeat(4096)));
    }
    @Test void viewerCapabilitiesBindSessionAndCannotBeUsedAsAdminPreview() {
        UUID session=UUID.randomUUID();
        var grant=grants(now).issueViewer(asset,attempt,session,now.plusSeconds(120));
        var verified=grants(now.plusSeconds(119)).verifyViewer(prefix+"master.m3u8",grant.token());
        assertThat(verified.session()).isEqualTo(session);
        assertThat(verified.key()).isEqualTo((prefix+"master.m3u8").substring(7));
        problem(403,()->grants(now).verify(prefix+"master.m3u8",grant.token()));
        problem(403,()->grants(now).verifyViewer(prefix+"master.m3u8",grants(now).issue(asset,attempt).token()));
        problem(403,()->grants(now).verifyViewer(prefix+"master.m3u8",grant.token().replace(session.toString(),UUID.randomUUID().toString())));
        problem(403,()->grants(now.plusSeconds(120)).verifyViewer(prefix+"master.m3u8",grant.token()));
        problem(503,()->grants(now).issueViewer(asset,attempt,session,now.minusSeconds(1)));
    }
    @Test void pathAliasesQueriesAndOriginalsNeverBecomeStorageKeys() {
        String token=grants(now).issue(asset,attempt).token();
        for(String path:new String[]{prefix+"../master.m3u8",prefix+"%6daster.m3u8",prefix+"master.m3u8?x=1",prefix+"/master.m3u8",
                prefix+"original.mp4",prefix+"720/segment000001.ts",prefix+"000720/index.m3u8","/media/originals/"+asset+".mp4",prefix.toUpperCase()+"master.m3u8"})
            problem(403,()->grants(now).verify(path,token));
    }
    @Test void missingWeakAndNonIndependentKeysFailClosedAndWrongEdgeKeyIsDenied() {
        for(String key:new String[]{"","short","bad;".repeat(12)}) {
            var disabled=new MediaDeliveryGrants(key,EDGE,Clock.systemUTC());
            problem(503,()->disabled.issue(asset,attempt));
            problem(503,()->disabled.checkEdge(EDGE));
        }
        problem(503,()->new MediaDeliveryGrants(SIGNING,SIGNING,Clock.systemUTC()).issue(asset,attempt));
        problem(403,()->grants(now).checkEdge(null));
        problem(403,()->grants(now).checkEdge(EDGE+"x"));
        grants(now).checkEdge(EDGE);
        String token=grants(now).issue(asset,attempt).token();
        problem(403,()->new MediaDeliveryGrants(SIGNING+"rotated",EDGE,Clock.fixed(now,ZoneOffset.UTC)).verify(prefix+"master.m3u8",token));
    }
    private void problem(int status,Runnable action) {
        assertThatThrownBy(action::run).isInstanceOfSatisfying(MediaProblem.class,p->assertThat(p.status()).isEqualTo(status));
    }
}
