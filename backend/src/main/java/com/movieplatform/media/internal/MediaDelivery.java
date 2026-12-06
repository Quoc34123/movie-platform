package com.movieplatform.media.internal;

import com.movieplatform.media.MediaLibrary;
import jakarta.servlet.http.Cookie;
import org.springframework.stereotype.Service;
import java.util.Arrays;
import java.util.UUID;

@Service
class MediaDelivery {
    private final MediaLibrary library;
    private final MediaDeliveryGrants grants;
    MediaDelivery(MediaLibrary library,MediaDeliveryGrants grants) { this.library=library; this.grants=grants; }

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
        if(credentials.length!=1) throw new MediaProblem(403);
        String key=grants.verify(path,credentials[0].getValue());
        String[] parts=key.split("/");
        var asset=library.findPlayable(UUID.fromString(parts[1])).orElseThrow(()->new MediaProblem(403));
        if(!asset.manifestKey().equals("hls/"+parts[1]+"/"+parts[2]+"/master.m3u8")) throw new MediaProblem(403);
        return key;
    }
}

record PreviewGrant(String manifestUrl,DeliveryGrant grant) { }
