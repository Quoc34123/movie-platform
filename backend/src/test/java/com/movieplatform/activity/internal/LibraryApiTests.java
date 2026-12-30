package com.movieplatform.activity.internal;

import org.junit.jupiter.api.Test;
import java.util.UUID;
import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

/** Uses the existing real database/login fixture and security chain. */
class LibraryApiTests extends MyListApiTests {
    @org.springframework.beans.factory.annotation.Autowired QualifiedViews qualifiedViews;
    String history(UUID id) { return "/api/v1/profiles/"+id+"/watch-history"; }
    String continuing() { return "/api/v1/profiles/"+profile+"/continue-watching"; }
    void checkpoint(UUID id, boolean completed) {
        jdbc.update("""
            INSERT INTO activity_watch_progress(profile_id,movie_id,asset_id,manifest_key,session_id,write_epoch,position_seconds,duration_seconds,completed)
            VALUES (?,?,?,'test/master.m3u8',?,?,?,100,?)
            """,profile,id,UUID.randomUUID(),UUID.randomUUID(),UUID.randomUUID(),completed?99:30,completed);
    }
    @Test void historyIncludesFinishedAndHiddenButContinueDoesNot() throws Exception {
        checkpoint(movie,false);
        UUID finished=UUID.randomUUID();
        jdbc.update("INSERT INTO catalog_movies(id,title,published) VALUES (?,'Finished film',true)",finished);
        checkpoint(finished,true);
        mvc.perform(get(history(profile)).header("Authorization","Bearer "+bearer)).andExpect(status().isOk())
            .andExpect(header().string("Cache-Control","no-store")).andExpect(jsonPath("$.items.length()").value(2));
        mvc.perform(delete(continuing()+"/"+movie).with(csrf()).header("Authorization","Bearer "+bearer)).andExpect(status().isNoContent());
        mvc.perform(get(continuing()).header("Authorization","Bearer "+bearer)).andExpect(jsonPath("$.items").isEmpty());
        mvc.perform(get(history(profile)).header("Authorization","Bearer "+bearer)).andExpect(jsonPath("$.items.length()").value(2));
        assertThat(jdbc.queryForObject("SELECT position_seconds FROM activity_watch_progress WHERE profile_id=? AND movie_id=?",Double.class,profile,movie)).isEqualTo(30);
    }
    @Test void deletesAreIdempotentAndScopedAndCsrfProtected() throws Exception {
        checkpoint(movie,false);
        mvc.perform(get(history(profile))).andExpect(status().isUnauthorized());
        mvc.perform(delete(history(profile)).header("Authorization","Bearer "+bearer)).andExpect(status().isForbidden());
        mvc.perform(delete(continuing()+"/"+movie).header("Authorization","Bearer "+bearer)).andExpect(status().isForbidden());
        for(int i=0;i<2;i++) mvc.perform(delete(history(profile)+"/"+movie).with(csrf()).header("Authorization","Bearer "+bearer)).andExpect(status().isNoContent());
        checkpoint(movie,false);
        mvc.perform(delete(history(foreign)).with(csrf()).header("Authorization","Bearer "+bearer)).andExpect(status().isNoContent());
        mvc.perform(get(history(profile)).header("Authorization","Bearer "+bearer)).andExpect(jsonPath("$.items.length()").value(1));
        mvc.perform(delete(history(profile)).with(csrf()).header("Authorization","Bearer "+bearer)).andExpect(status().isNoContent());
        mvc.perform(get(continuing()).header("Authorization","Bearer "+bearer)).andExpect(jsonPath("$.items").isEmpty());
        mvc.perform(get(history(UUID.randomUUID())).header("Authorization","Bearer "+bearer)).andExpect(status().isNotFound());
        mvc.perform(delete(history(UUID.randomUUID())).with(csrf()).header("Authorization","Bearer "+bearer)).andExpect(status().isNotFound());
    }
    @Test void historyUsesStableCursorsAndRejectsInvalidPagination() throws Exception {
        checkpoint(movie,false);
        UUID second=UUID.randomUUID();
        jdbc.update("INSERT INTO catalog_movies(id,title,published) VALUES (?,'Second film',true)",second);
        checkpoint(second,true);
        var response=mvc.perform(get(history(profile)+"?limit=1").header("Authorization","Bearer "+bearer)).andExpect(status().isOk()).andReturn().getResponse();
        String cursor=json.readTree(response.getContentAsString()).get("nextCursor").asText();
        mvc.perform(get(history(profile)).param("before",cursor).header("Authorization","Bearer "+bearer)).andExpect(jsonPath("$.items.length()").value(1));
        mvc.perform(get(history(profile)+"?limit=51").header("Authorization","Bearer "+bearer)).andExpect(status().isBadRequest());
        mvc.perform(get(history(profile)+"?before=invalid").header("Authorization","Bearer "+bearer)).andExpect(status().isBadRequest());
    }
    @Test void foreignProfilesCannotReadHideOrDeleteAnotherAccountsActivity() throws Exception {
        checkpoint(movie,false);
        UUID stranger=UUID.randomUUID();
        jdbc.update("INSERT INTO identity_accounts(id,email,password_hash,role) VALUES (?,?,'unused','VIEWER')",stranger,stranger+"@example.test");
        jdbc.update("UPDATE identity_profiles SET account_id=? WHERE id=?",stranger,profile);
        mvc.perform(get(history(profile)).header("Authorization","Bearer "+bearer)).andExpect(status().isNotFound());
        for(String path:java.util.List.of(history(profile),history(profile)+"/"+movie,continuing()+"/"+movie))
            mvc.perform(delete(path).with(csrf()).header("Authorization","Bearer "+bearer)).andExpect(status().isNotFound());
        assertThat(jdbc.queryForObject("SELECT count(*) FROM activity_watch_progress WHERE profile_id=?",Integer.class,profile)).isEqualTo(1);
    }
    @Test void aValidCheckpointRestoresHiddenContinueButAnOldWriterCannotRecreateDeletedHistory() {
        checkpoint(movie,false);
        var access=org.mockito.Mockito.mock(com.movieplatform.playback.PlaybackProgressAccess.class);
        UUID asset=jdbc.queryForObject("SELECT asset_id FROM activity_watch_progress WHERE profile_id=?",UUID.class,profile);
        org.mockito.Mockito.when(access.authorize(org.mockito.ArgumentMatchers.any(),org.mockito.ArgumentMatchers.any(),org.mockito.ArgumentMatchers.any(),org.mockito.ArgumentMatchers.any(),org.mockito.ArgumentMatchers.any()))
            .thenReturn(new com.movieplatform.playback.PlaybackProgressAccess.ProgressSource(asset,"test/master.m3u8"));
        var store=new WatchProgressStore(jdbc,profiles,ids->java.util.List.of(new com.movieplatform.catalog.PublishedMovie(movie,"Sintel",2010)),access,qualifiedViews);
        new org.springframework.transaction.support.TransactionTemplate(transactions).executeWithoutResult(tx->{
            var row=store.read(owner,profile,movie);
            var input=new ProgressInput(row.sessionId(),row.writeEpoch(),java.math.BigDecimal.ONE,40.0,100.0);
            store.hide(owner,profile,movie);
            store.save(owner,UUID.randomUUID(),profile,movie,input);
            assertThat(store.page(owner,profile,20,null).items()).hasSize(1);
            store.clearHistory(owner,profile);
            org.assertj.core.api.Assertions.assertThatThrownBy(()->store.save(owner,UUID.randomUUID(),profile,movie,input)).isInstanceOf(WatchProgressProblem.class)
                .satisfies(failure->assertThat(((WatchProgressProblem)failure).status).isEqualTo(409));
        });
    }
}
