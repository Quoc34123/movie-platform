package com.movieplatform.media.internal;

import com.movieplatform.media.MediaLibrary;
import com.movieplatform.media.*;
import org.springframework.beans.factory.ObjectProvider;
import jakarta.servlet.http.Cookie;
import org.springframework.stereotype.Service;
import java.util.Arrays;
import java.util.UUID;

@Service
class MediaDelivery implements MediaPlaybackDelivery {
    private final MediaLibrary library;
    private final MediaDeliveryGrants grants;
    private final ObjectProvider<MediaAccessPolicy> policies;
    MediaDelivery(MediaLibrary library,MediaDeliveryGrants grants,ObjectProvider<MediaAccessPolicy> policies) { this.library=library; this.grants=grants; this.policies=policies; }

    @Override public java.util.Optional<MediaPlaybackGrant> issueViewer(UUID id,UUID session,java.time.Instant expiry) {
        try {
            var asset=library.findPlayable(id);
            if(asset.isEmpty()) return java.util.Optional.empty();
            String[] parts=asset.get().manifestKey().split("/");
            if(parts.length!=4 || !parts[0].equals("hls") || !parts[1].equals(id.toString()) || !parts[2].matches(MediaDeliveryGrants.UUID_PATTERN) || !parts[3].equals("master.m3u8")) throw new MediaProblem(503);
            var grant=grants.issueViewer(id,UUID.fromString(parts[2]),session,expiry);
            return java.util.Optional.of(new MediaPlaybackGrant("/media/"+asset.get().manifestKey(),grant.token(),grant.expiresAt()));
        } catch(RuntimeException unavailable) { throw new MediaDeliveryUnavailable(); }
    }

    PreviewGrant preview(UUID id) {
        var asset=library.findPlayable(id).orElseThrow(()->new MediaProblem(404));
        String[] parts=asset.manifestKey().split("/");
        if(parts.length!=4 || !parts[0].equals("hls") || !parts[1].equals(id.toString())
                || !parts[2].matches(MediaDeliveryGrants.UUID_PATTERN) || !parts[3].equals("master.m3u8")) throw new MediaProblem(503);
        var grant=grants.issue(id,UUID.fromString(parts[2]));
        return new PreviewGrant("/media/"+asset.manifestKey(),grant);
    }
    String authorize(String edge,String path,Cookie[] cookies) {
        grants.checkEdge(edge);
        var credentials=cookies==null?new Cookie[0]:Arrays.stream(cookies).filter(c->"movie-media".equals(c.getName())).toArray(Cookie[]::new);
        var viewers=cookies==null?new Cookie[0]:Arrays.stream(cookies).filter(c->"movie-viewer".equals(c.getName())).toArray(Cookie[]::new);
        if(credentials.length>1 || viewers.length>1) throw new MediaProblem(403);
        String key;
        if(credentials.length==1) key=grants.verify(path,credentials[0].getValue());
        else if(viewers.length==1) {
            var viewer=grants.verifyViewer(path,viewers[0].getValue());
            try {
                var policy=policies.getIfAvailable();
                if(policy==null || !policy.permits(viewer.session(),UUID.fromString(viewer.key().split("/")[1]))) throw new MediaProblem(403);
            } catch(MediaProblem denial) { throw denial; }
            catch(RuntimeException unavailable) { throw new MediaProblem(503); }
            key=viewer.key();
        } else throw new MediaProblem(403);
        String[] parts=key.split("/");
        var asset=library.findPlayable(UUID.fromString(parts[1])).orElseThrow(()->new MediaProblem(403));
        if(!asset.manifestKey().equals("hls/"+parts[1]+"/"+parts[2]+"/master.m3u8")) throw new MediaProblem(403);
        return key;
    }
}

record PreviewGrant(String manifestUrl,DeliveryGrant grant) { }
