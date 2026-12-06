package com.movieplatform.media.internal;

import com.movieplatform.TestcontainersConfiguration;
import jakarta.servlet.http.Cookie;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.context.annotation.Import;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.RequestPostProcessor;
import tools.jackson.databind.json.JsonMapper;
import java.util.Map;
import java.util.UUID;
import static org.assertj.core.api.Assertions.*;
import static org.mockito.Mockito.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

@SpringBootTest(properties={"movie.identity.jwt-secret=public-test-fixture-signing-key-not-for-production",
        "movie.identity.cookie-secure=true",
        "movie.media.delivery-signing-key="+MediaDeliveryGrantsTests.SIGNING,"movie.media.edge-secret="+MediaDeliveryGrantsTests.EDGE})
@AutoConfigureMockMvc
@ActiveProfiles("api")
@Import(TestcontainersConfiguration.class)
class MediaDeliveryApiTests {
    @Autowired MockMvc mvc;
    @Autowired JdbcTemplate jdbc;
    @Autowired JsonMapper json;
    @MockitoBean MediaS3ObjectStore storage;
    UUID asset,attempt;
    String prefix,admin,viewer;
    @BeforeEach void fixtures() throws Exception {
        asset=UUID.randomUUID(); attempt=UUID.randomUUID(); prefix="/media/hls/"+asset+"/"+attempt+"/";
        jdbc.update("INSERT INTO media_assets(id,movie_id,created_by,state,expected_bytes,content_type,object_key,playable,manifest_key,verified_etag,uploaded_at) VALUES (?,?,?,'ready',4,'video/mp4',?,true,?,'fixture',CURRENT_TIMESTAMP)",
                asset,UUID.randomUUID(),UUID.randomUUID(),"originals/"+asset+".mp4",prefix.substring(7)+"master.m3u8");
        admin=account("ADMIN"); viewer=account("VIEWER");
        when(storage.read(prefix.substring(7)+"master.m3u8")).thenReturn("#EXTM3U\n".getBytes(java.nio.charset.StandardCharsets.UTF_8));
    }
    @Test void previewRequiresAdminCsrfAndReadyAndUsesSecureScopedCookie() throws Exception {
        String route="/api/v1/admin/media/assets/"+asset+"/preview";
        mvc.perform(post(route).with(csrf())).andExpect(status().isUnauthorized()).andExpect(header().string("Cache-Control","no-store"));
        mvc.perform(post(route).with(csrf()).header("Authorization","Bearer "+viewer)).andExpect(status().isForbidden());
        mvc.perform(post(route).header("Authorization","Bearer "+admin)).andExpect(status().isForbidden());
        var result=mvc.perform(post(route).with(csrf()).header("Authorization","Bearer "+admin))
                .andExpect(status().isOk()).andExpect(header().string("Cache-Control","no-store"))
                .andExpect(jsonPath("$.manifestUrl").value(prefix+"master.m3u8")).andExpect(jsonPath("$.expiresAt").exists())
                .andReturn().getResponse();
        assertThat(result.getHeader("Set-Cookie")).contains("movie-media=","Path="+prefix,"Max-Age=120","Secure","HttpOnly","SameSite=Strict").doesNotContain("Domain=");
        jdbc.update("UPDATE media_assets SET state='failed',playable=false WHERE id=?",asset);
        mvc.perform(post(route).with(csrf()).header("Authorization","Bearer "+admin)).andExpect(status().isNotFound());
    }
    @Test void privateOriginRequiresBothGatewayAndUnambiguousCapabilityAndRechecksReady() throws Exception {
        var grant=new MediaDeliveryGrants(MediaDeliveryGrantsTests.SIGNING,MediaDeliveryGrantsTests.EDGE).issue(asset,attempt);
        var cookie=new Cookie("movie-media",grant.token());
        for(String route:new String[]{"/internal/media/authorize","/internal/media/content"}) {
            mvc.perform(get(route).cookie(cookie).header("X-Media-Path",prefix+"master.m3u8")).andExpect(status().isForbidden());
            mvc.perform(get(route).cookie(cookie).header("Authorization","Bearer "+admin).header("X-Media-Path",prefix+"master.m3u8"))
                    .andExpect(status().isForbidden());
            mvc.perform(get(route).header("X-Media-Edge",MediaDeliveryGrantsTests.EDGE).header("X-Media-Path",prefix+"master.m3u8"))
                    .andExpect(status().isForbidden());
            mvc.perform(get(route).cookie(cookie,new Cookie("movie-media",grant.token())).header("X-Media-Edge",MediaDeliveryGrantsTests.EDGE)
                    .header("X-Media-Path",prefix+"master.m3u8")).andExpect(status().isForbidden());
        }
        verifyNoInteractions(storage);
        mvc.perform(get("/internal/media/authorize").cookie(cookie).header("X-Media-Edge",MediaDeliveryGrantsTests.EDGE).header("X-Media-Path",prefix+"master.m3u8"))
                .andExpect(status().isNoContent()).andExpect(header().string("Cache-Control","no-store"));
        mvc.perform(get("/internal/media/content").cookie(cookie).header("X-Media-Edge",MediaDeliveryGrantsTests.EDGE).header("X-Media-Path",prefix+"master.m3u8"))
                .andExpect(status().isOk()).andExpect(content().contentType("application/vnd.apple.mpegurl"))
                .andExpect(content().string("#EXTM3U\n"));
        jdbc.update("UPDATE media_assets SET state='failed',playable=false WHERE id=?",asset);
        mvc.perform(get("/internal/media/authorize").cookie(cookie).header("X-Media-Edge",MediaDeliveryGrantsTests.EDGE).header("X-Media-Path",prefix+"master.m3u8"))
                .andExpect(status().isForbidden());
    }
    private String account(String role) throws Exception {
        UUID id=UUID.randomUUID(); String email=id+"@example.com";
        jdbc.update("INSERT INTO identity_accounts(id,email,password_hash,role,email_verified) VALUES (?,?,?,?,true)",id,email,
                "{bcrypt}"+new BCryptPasswordEncoder(4).encode("A-long-test-password-42"),role);
        String body=mvc.perform(post("/api/v1/auth/login").with(csrf()).contentType("application/json")
                .content(json.writeValueAsString(Map.of("email",email,"password","A-long-test-password-42"))))
                .andExpect(status().isOk()).andReturn().getResponse().getContentAsString();
        return json.readTree(body).get("accessToken").asText();
    }
    private RequestPostProcessor csrf() throws Exception {
        var result=mvc.perform(get("/api/v1/auth/csrf")).andExpect(status().isOk()).andReturn();
        Cookie cookie=result.getResponse().getCookie("__Host-movie-csrf");
        String token=json.readTree(result.getResponse().getContentAsString()).get("token").asText();
        return request->{request.setCookies(cookie);request.addHeader("X-CSRF-TOKEN",token);return request;};
    }
}
