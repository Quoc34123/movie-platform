package com.movieplatform.identity.internal;

import com.movieplatform.identity.AccountDeletionParticipant;
import com.movieplatform.identity.AccountDeletionRequested;
import com.movieplatform.identity.ProfileDeleted;
import com.movieplatform.jobs.JobQueue;
import com.movieplatform.jobs.JobRequest;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;
import java.util.UUID;

@Service
class IdentityDeletion {
    private final JdbcTemplate jdbc;
    private final IdentityPasswords passwords;
    private final ApplicationEventPublisher events;
    private final JobQueue jobs;
    private final ObjectProvider<AccountDeletionParticipant> participants;
    private final TransactionTemplate tx;

    IdentityDeletion(JdbcTemplate jdbc,IdentityPasswords passwords,ApplicationEventPublisher events,JobQueue jobs,
                     ObjectProvider<AccountDeletionParticipant> participants,PlatformTransactionManager manager) {
        this.jdbc=jdbc; this.passwords=passwords; this.events=events; this.jobs=jobs;
        this.participants=participants; this.tx=new TransactionTemplate(manager);
    }

    void request(UUID account,UUID session,String password,String confirmation) {
        if (!"DELETE".equals(confirmation)) throw new AuthFailure(400);
        var hashes=jdbc.queryForList("SELECT password_hash FROM identity_accounts WHERE id=?",String.class,account);
        if (hashes.isEmpty() || !passwords.matches(password,hashes.getFirst())) throw new AuthFailure(400);
        String compared=hashes.getFirst(); // Expensive BCrypt comparison stays outside the account lock.
        tx.executeWithoutResult(s->{
            var locked=jdbc.queryForList("SELECT password_hash,role FROM identity_accounts WHERE id=? FOR UPDATE",account);
            if (locked.isEmpty()) throw new AuthFailure(401);
            var rows=locked.getFirst();
            if (!compared.equals(rows.get("password_hash"))) throw new AuthFailure(400);
            if (!"VIEWER".equals(rows.get("role"))) throw new AuthFailure(403);
            if (!Boolean.TRUE.equals(jdbc.queryForObject("SELECT EXISTS(SELECT 1 FROM identity_sessions WHERE id=? AND account_id=? AND revoked_at IS NULL AND expires_at>clock_timestamp())",Boolean.class,session,account))) throw new AuthFailure(401);
            events.publishEvent(new AccountDeletionRequested(account));
            for (UUID profile:jdbc.queryForList("SELECT id FROM identity_profiles WHERE account_id=? ORDER BY slot",UUID.class,account)) {
                events.publishEvent(new ProfileDeleted(profile));
            }
            jdbc.update("INSERT INTO identity_account_deletions(account_id) VALUES (?)",account);
            jobs.enqueue(new JobRequest("identity.delete-account","{\"accountId\":\""+account+"\"}","identity.delete-account:"+account));
            // Identity-owned cascades remove profiles, audit, sessions, refresh and email material.
            jdbc.update("DELETE FROM identity_accounts WHERE id=?",account);
        });
    }

    void complete(UUID account) {
        if (!Boolean.TRUE.equals(jdbc.queryForObject("SELECT EXISTS(SELECT 1 FROM identity_account_deletions WHERE account_id=? AND completed_at IS NULL)",Boolean.class,account))) return;
        // Intentionally outside tx: a provider outage cannot undo local revocation or retain locks.
        participants.orderedStream().forEach(participant->participant.erase(account));
        jdbc.update("UPDATE identity_account_deletions SET completed_at=COALESCE(completed_at,clock_timestamp()) WHERE account_id=?",account);
    }
}
