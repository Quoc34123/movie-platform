package com.movieplatform.activity.internal;

import com.movieplatform.TestcontainersConfiguration;
import com.movieplatform.identity.IdentityProfiles;
import com.movieplatform.identity.IdentityRuleViolation;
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
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.RequestPostProcessor;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;
import tools.jackson.databind.json.JsonMapper;

import java.util.UUID;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;

import static org.assertj.core.api.Assertions.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

@SpringBootTest(properties={"movie.identity.jwt-secret=public-test-fixture-signing-key-not-for-production","movie.identity.cookie-secure=false"})
@AutoConfigureMockMvc
@ActiveProfiles("api")
@Import(TestcontainersConfiguration.class)
class MyListApiTests {
    @Autowired MockMvc mvc;
    @Autowired JdbcTemplate jdbc;
    @Autowired JsonMapper json;
    @Autowired IdentityProfiles profiles;
    @Autowired PlatformTransactionManager transactions;
    @Autowired MyListStore lists;
    UUID owner, profile, foreign, movie;
    String bearer;

    @BeforeEach void fixture() throws Exception {
        owner=UUID.randomUUID(); profile=UUID.randomUUID(); foreign=UUID.randomUUID(); movie=UUID.randomUUID();
        String email=owner+"@example.test";
        jdbc.update("INSERT INTO identity_accounts(id,email,password_hash,role) VALUES (?,?,?,'VIEWER')",owner,email,"{bcrypt}"+new BCryptPasswordEncoder(4).encode("A-long-test-password-42"));
        jdbc.update("INSERT INTO identity_profiles(id,account_id,slot,name) VALUES (?,?,1,'Main'),(?,?,2,'Other')",profile,owner,foreign,owner);
        jdbc.update("INSERT INTO catalog_movies(id,title,published,release_year) VALUES (?,'Sintel',true,2010)",movie);
        var response=mvc.perform(post("/api/v1/auth/login").with(csrf()).contentType("application/json")
                .content(json.writeValueAsString(java.util.Map.of("email",email,"password","A-long-test-password-42"))))
                .andExpect(status().isOk()).andReturn().getResponse();
        bearer=json.readTree(response.getContentAsString()).get("accessToken").asText();
    }
    String path(UUID id) { return "/api/v1/profiles/"+id+"/my-list"; }
    @Test void listRequiresBearerAndMutationsRequireCsrf() throws Exception {
        mvc.perform(get(path(profile))).andExpect(status().isUnauthorized()).andExpect(header().string("Cache-Control","no-store"));
        mvc.perform(get(path(profile)).header("Authorization","Bearer "+bearer)).andExpect(status().isOk()).andExpect(jsonPath("$.items").isEmpty());
        mvc.perform(put(path(profile)+"/"+movie).header("Authorization","Bearer "+bearer)).andExpect(status().isForbidden());
        mvc.perform(delete(path(profile)+"/"+movie).header("Authorization","Bearer "+bearer)).andExpect(status().isForbidden());
    }
    @Test void savesAreIdempotentAndIsolatedBetweenProfiles() throws Exception {
        save(profile,movie); save(profile,movie);
        mvc.perform(get(path(profile)).header("Authorization","Bearer "+bearer)).andExpect(status().isOk())
                .andExpect(header().string("Cache-Control","no-store")).andExpect(jsonPath("$.items.length()").value(1))
                .andExpect(jsonPath("$.items[0].title").value("Sintel"));
        mvc.perform(get(path(foreign)).header("Authorization","Bearer "+bearer)).andExpect(status().isOk()).andExpect(jsonPath("$.items").isEmpty());
        for(int i=0;i<2;i++) mvc.perform(delete(path(profile)+"/"+movie).with(csrf()).header("Authorization","Bearer "+bearer)).andExpect(status().isNoContent());
        mvc.perform(get(path(profile)).header("Authorization","Bearer "+bearer)).andExpect(jsonPath("$.items").isEmpty());
    }
    @Test void foreignProfilesAndDraftsAreNotExposed() throws Exception {
        UUID stranger=UUID.randomUUID();
        jdbc.update("INSERT INTO identity_accounts(id,email,password_hash,role) VALUES (?,?,'unused','VIEWER')",stranger,stranger+"@example.test");
        jdbc.update("UPDATE identity_profiles SET account_id=? WHERE id=?",stranger,foreign);
        for(UUID id:java.util.List.of(foreign,UUID.randomUUID())) {
            mvc.perform(get(path(id)).header("Authorization","Bearer "+bearer)).andExpect(status().isNotFound());
            mvc.perform(put(path(id)+"/"+movie).with(csrf()).header("Authorization","Bearer "+bearer)).andExpect(status().isNotFound());
            mvc.perform(delete(path(id)+"/"+movie).with(csrf()).header("Authorization","Bearer "+bearer)).andExpect(status().isNotFound());
        }
        jdbc.update("UPDATE catalog_movies SET published=false WHERE id=?",movie);
        mvc.perform(put(path(profile)+"/"+movie).with(csrf()).header("Authorization","Bearer "+bearer)).andExpect(status().isNotFound());
    }
    @Test void hiddenMoviesDoNotLeakAndDeletedCursorAnchorsStillPaginate() throws Exception {
        UUID second=UUID.randomUUID();
        jdbc.update("INSERT INTO catalog_movies(id,title,published) VALUES (?,'Other movie',true)",second);
        save(profile,movie); save(profile,second);
        var first=mvc.perform(get(path(profile)).param("limit","1").header("Authorization","Bearer "+bearer)).andExpect(status().isOk()).andReturn().getResponse();
        String cursor=json.readTree(first.getContentAsString()).get("nextCursor").asText();
        mvc.perform(delete(path(profile)+"/"+second).with(csrf()).header("Authorization","Bearer "+bearer)).andExpect(status().isNoContent());
        mvc.perform(get(path(profile)).param("limit","1").param("before",cursor).header("Authorization","Bearer "+bearer))
                .andExpect(status().isOk()).andExpect(jsonPath("$.items[0].movieId").value(movie.toString()));
        jdbc.update("UPDATE catalog_movies SET published=false WHERE id=?",movie);
        mvc.perform(get(path(profile)).header("Authorization","Bearer "+bearer)).andExpect(status().isOk()).andExpect(jsonPath("$.items").isEmpty());
        mvc.perform(delete(path(profile)+"/"+movie).with(csrf()).header("Authorization","Bearer "+bearer)).andExpect(status().isNoContent());
    }
    @Test void invalidLimitsAndCursorsAreRejected() throws Exception {
        for(String limit:java.util.List.of("0","51")) mvc.perform(get(path(profile)).param("limit",limit).header("Authorization","Bearer "+bearer)).andExpect(status().isBadRequest());
        for(String cursor:java.util.List.of("bad cursor","a".repeat(161))) mvc.perform(get(path(profile)).param("before",cursor).header("Authorization","Bearer "+bearer)).andExpect(status().isBadRequest());
    }
    @Test void profileDeletionCleansActivityAndRollbackRestoresIt() throws Exception {
        save(foreign,movie);
        new TransactionTemplate(transactions).executeWithoutResult(tx->{ profiles.delete(owner,foreign); tx.setRollbackOnly(); });
        assertThat(jdbc.queryForObject("SELECT count(*) FROM activity_my_list WHERE profile_id=?",Integer.class,foreign)).isEqualTo(1);
        mvc.perform(delete("/api/v1/profiles/"+foreign).with(csrf()).header("Authorization","Bearer "+bearer)).andExpect(status().isNoContent());
        assertThat(jdbc.queryForObject("SELECT count(*) FROM activity_my_list WHERE profile_id=?",Integer.class,foreign)).isZero();
        mvc.perform(put(path(foreign)+"/"+movie).with(csrf()).header("Authorization","Bearer "+bearer)).andExpect(status().isNotFound());
    }
    @Test void equalTimestampsAndHiddenRowsKeepKeysetPagesTraversable() throws Exception {
        UUID second=UUID.randomUUID();
        jdbc.update("INSERT INTO catalog_movies(id,title,published) VALUES (?,'Second',true)",second);
        save(profile,movie); save(profile,second);
        jdbc.update("UPDATE activity_my_list SET saved_at='2026-01-01T00:00:00Z' WHERE profile_id=?",profile);
        String first=mvc.perform(get(path(profile)).param("limit","1").header("Authorization","Bearer "+bearer)).andExpect(status().isOk()).andReturn().getResponse().getContentAsString();
        var node=json.readTree(first);
        UUID hidden=UUID.fromString(node.get("items").get(0).get("movieId").asText());
        jdbc.update("UPDATE catalog_movies SET published=false WHERE id=?",hidden);
        mvc.perform(get(path(profile)).param("limit","1").header("Authorization","Bearer "+bearer)).andExpect(status().isOk())
                .andExpect(jsonPath("$.items").isEmpty()).andExpect(jsonPath("$.nextCursor").isString());
        mvc.perform(get(path(profile)).param("limit","1").param("before",node.get("nextCursor").asText()).header("Authorization","Bearer "+bearer))
                .andExpect(status().isOk()).andExpect(jsonPath("$.items.length()").value(1)).andExpect(jsonPath("$.nextCursor").isEmpty());
    }
    @Test void concurrentAddsRespectCapAndDuplicatesRemainIdempotent() throws Exception {
        save(profile,movie);
        jdbc.update("INSERT INTO activity_my_list(profile_id,movie_id) SELECT ?,gen_random_uuid() FROM generate_series(1,498)",profile);
        UUID first=UUID.randomUUID(),second=UUID.randomUUID();
        jdbc.update("INSERT INTO catalog_movies(id,title,published) VALUES (?,'One',true),(?,'Two',true)",first,second);
        var csrfFirst=csrf(); var csrfSecond=csrf();
        try(var pool=Executors.newFixedThreadPool(2)) {
            var a=pool.submit(()->mvc.perform(put(path(profile)+"/"+first).with(csrfFirst).header("Authorization","Bearer "+bearer)).andReturn().getResponse().getStatus());
            var b=pool.submit(()->mvc.perform(put(path(profile)+"/"+second).with(csrfSecond).header("Authorization","Bearer "+bearer)).andReturn().getResponse().getStatus());
            assertThat(java.util.List.of(a.get(10,TimeUnit.SECONDS),b.get(10,TimeUnit.SECONDS))).containsExactlyInAnyOrder(204,409);
        }
        assertThat(jdbc.queryForObject("SELECT count(*) FROM activity_my_list WHERE profile_id=?",Integer.class,profile)).isEqualTo(500);
        save(profile,movie);
    }
    @Test void deletionWaitsForInflightSaveThenRemovesItsActivity() throws Exception {
        var saved=new CountDownLatch(1); var release=new CountDownLatch(1);
        try(var pool=Executors.newFixedThreadPool(2)) {
            var writing=pool.submit(()->new TransactionTemplate(transactions).executeWithoutResult(tx->{
                lists.save(owner,foreign,movie); saved.countDown();
                try { if(!release.await(10,TimeUnit.SECONDS)) throw new IllegalStateException("Save fixture timed out"); }
                catch(InterruptedException interrupted) { Thread.currentThread().interrupt(); throw new IllegalStateException(interrupted); }
            }));
            assertThat(saved.await(10,TimeUnit.SECONDS)).isTrue();
            var deleting=pool.submit(()->profiles.delete(owner,foreign));
            try {
                long until=System.nanoTime()+TimeUnit.SECONDS.toNanos(5);
                boolean blocked=false;
                while(System.nanoTime()<until) {
                    blocked=Boolean.TRUE.equals(jdbc.queryForObject("SELECT EXISTS(SELECT 1 FROM pg_stat_activity WHERE pid<>pg_backend_pid() AND wait_event_type='Lock' AND query LIKE '%identity_accounts%')",Boolean.class));
                    if(blocked) break;
                    Thread.sleep(10);
                }
                assertThat(blocked).as("profile deletion waits on the save's ownership lock").isTrue();
            } finally { release.countDown(); }
            writing.get(10,TimeUnit.SECONDS); deleting.get(10,TimeUnit.SECONDS);
        }
        assertThat(jdbc.queryForObject("SELECT count(*) FROM activity_my_list WHERE profile_id=?",Integer.class,foreign)).isZero();
    }
    @Test void saveWaitingForProfileDeletionCannotRecreateActivity() throws Exception {
        save(foreign,movie);
        var deleted=new CountDownLatch(1); var release=new CountDownLatch(1);
        try(var pool=Executors.newFixedThreadPool(2)) {
            var deleting=pool.submit(()->new TransactionTemplate(transactions).executeWithoutResult(tx->{
                profiles.delete(owner,foreign); deleted.countDown();
                try { if(!release.await(10,TimeUnit.SECONDS)) throw new IllegalStateException("Delete fixture timed out"); }
                catch(InterruptedException interrupted) { Thread.currentThread().interrupt(); throw new IllegalStateException(interrupted); }
            }));
            assertThat(deleted.await(10,TimeUnit.SECONDS)).isTrue();
            var writing=pool.submit(()->lists.save(owner,foreign,movie));
            try {
                long until=System.nanoTime()+TimeUnit.SECONDS.toNanos(5);
                boolean blocked=false;
                while(System.nanoTime()<until) {
                    blocked=Boolean.TRUE.equals(jdbc.queryForObject("SELECT EXISTS(SELECT 1 FROM pg_stat_activity WHERE pid<>pg_backend_pid() AND wait_event_type='Lock' AND query LIKE '%identity_accounts%')",Boolean.class));
                    if(blocked) break;
                    Thread.sleep(10);
                }
                assertThat(blocked).as("save waits for profile deletion to commit").isTrue();
            } finally { release.countDown(); }
            deleting.get(10,TimeUnit.SECONDS);
            assertThatThrownBy(()->writing.get(10,TimeUnit.SECONDS)).cause().isInstanceOf(IdentityRuleViolation.class)
                    .satisfies(failure->assertThat(((IdentityRuleViolation)failure).reason()).isEqualTo(IdentityRuleViolation.Reason.PROFILE_NOT_FOUND));
        }
        assertThat(jdbc.queryForObject("SELECT count(*) FROM activity_my_list WHERE profile_id=?",Integer.class,foreign)).isZero();
    }
    void save(UUID profileId,UUID movieId) throws Exception {
        mvc.perform(put(path(profileId)+"/"+movieId).with(csrf()).header("Authorization","Bearer "+bearer)).andExpect(status().isNoContent()).andExpect(header().string("Cache-Control","no-store"));
    }
    RequestPostProcessor csrf() throws Exception {
        var response=mvc.perform(get("/api/v1/auth/csrf")).andExpect(status().isOk()).andReturn().getResponse();
        Cookie cookie=response.getCookie("movie-csrf");
        String token=json.readTree(response.getContentAsString()).get("token").asText();
        return request->{ request.setCookies(cookie); request.addHeader("X-CSRF-TOKEN",token); return request; };
    }
}
