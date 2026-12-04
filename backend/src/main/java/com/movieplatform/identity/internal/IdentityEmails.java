package com.movieplatform.identity.internal;

import com.movieplatform.identity.IdentityRuleViolation;
import com.movieplatform.jobs.JobQueue;
import com.movieplatform.jobs.JobRequest;
import org.springframework.context.annotation.Lazy;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionTemplate;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.security.SecureRandom;
import java.sql.Timestamp;
import java.time.Instant;
import java.util.*;

@Lazy
@Service
class IdentityEmails {
    private static final SecureRandom RANDOM=new SecureRandom();
    private final JdbcTemplate jdbc;
    private final IdentityInput input;
    private final IdentityPasswords passwords;
    private final EmailCipher cipher;
    private final JobQueue jobs;
    private final TransactionTemplate transactions;
    IdentityEmails(JdbcTemplate jdbc,IdentityInput input,IdentityPasswords passwords,EmailCipher cipher,JobQueue jobs,PlatformTransactionManager manager) {
        this.jdbc=jdbc; this.input=input; this.passwords=passwords; this.cipher=cipher; this.jobs=jobs;
        transactions=new TransactionTemplate(manager);
    }

    @Transactional(propagation=Propagation.MANDATORY)
    public void issue(UUID account,String purpose) {
        if (!Set.of("VERIFY","RESET").contains(purpose)) throw new IllegalArgumentException("Invalid email purpose");
        invalidate(account,purpose);
        byte[] random=new byte[32]; RANDOM.nextBytes(random);
        String raw=Base64.getUrlEncoder().withoutPadding().encodeToString(random);
        UUID id=UUID.randomUUID();
        jdbc.update("INSERT INTO identity_email_tokens (id,account_id,purpose,token_hash,expires_at) VALUES (?,?,?,?,?)",
                id,account,purpose,hash(raw),Timestamp.from(Instant.now().plusSeconds(purpose.equals("VERIFY")?86400:1800)));
        jdbc.update("INSERT INTO identity_email_deliveries (token_id,encrypted_token) VALUES (?,?)",id,cipher.seal(id,raw));
        jobs.enqueue(new JobRequest("identity.email","{\"tokenId\":\""+id+"\"}","identity-email:"+id));
    }

    void request(String email,String purpose) {
        String normalized=input.email(email);
        transactions.executeWithoutResult(tx -> {
            var rows=jdbc.query("SELECT id,email_verified FROM identity_accounts WHERE email=? FOR UPDATE",
                    (rs,row)->new Account(rs.getObject("id",UUID.class),rs.getBoolean("email_verified")),normalized);
            if (!rows.isEmpty() && (!purpose.equals("VERIFY") || !rows.getFirst().verified())) issue(rows.getFirst().id(),purpose);
        });
    }

    void confirm(String raw) { consume(raw,"VERIFY",null); }
    void reset(String raw,String password) {
        String encoded=passwords.encode(password);
        consume(raw,"RESET",encoded);
    }

    private void consume(String raw,String purpose,String passwordHash) {
        if (raw==null || !raw.matches("[A-Za-z0-9_-]{43}")) throw new AuthFailure(400);
        Boolean done=transactions.execute(tx -> {
            var owners=jdbc.queryForList("SELECT account_id FROM identity_email_tokens WHERE token_hash=? AND purpose=?",UUID.class,hash(raw),purpose);
            if(owners.isEmpty()) return false;
            UUID account=owners.getFirst();
            if(jdbc.queryForList("SELECT id FROM identity_accounts WHERE id=? FOR UPDATE",UUID.class,account).isEmpty()) return false;
            int used=jdbc.update("UPDATE identity_email_tokens SET used_at=CURRENT_TIMESTAMP WHERE token_hash=? AND purpose=? AND used_at IS NULL AND expires_at>CURRENT_TIMESTAMP",hash(raw),purpose);
            if(used!=1) return false;
            if(purpose.equals("VERIFY")) {
                jdbc.update("UPDATE identity_accounts SET email_verified=TRUE WHERE id=?",account);
                invalidate(account,"VERIFY");
            } else {
                jdbc.update("UPDATE identity_accounts SET password_hash=? WHERE id=?",passwordHash,account);
                jdbc.update("UPDATE identity_sessions SET revoked_at=COALESCE(revoked_at,CURRENT_TIMESTAMP) WHERE account_id=?",account);
                invalidate(account,"VERIFY"); invalidate(account,"RESET");
            }
            return true;
        });
        if(!Boolean.TRUE.equals(done)) throw new AuthFailure(400);
    }

    private void invalidate(UUID account,String purpose) {
        jdbc.update("UPDATE identity_email_tokens SET used_at=COALESCE(used_at,CURRENT_TIMESTAMP) WHERE account_id=? AND purpose=?",account,purpose);
        jdbc.update("UPDATE identity_email_deliveries SET encrypted_token=NULL,completed_at=CURRENT_TIMESTAMP WHERE token_id IN (SELECT id FROM identity_email_tokens WHERE account_id=? AND purpose=?) AND completed_at IS NULL",account,purpose);
    }
    private static String hash(String raw) {
        try { return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(raw.getBytes(StandardCharsets.US_ASCII))); }
        catch(NoSuchAlgorithmException impossible) { throw new IllegalStateException("SHA-256 unavailable"); }
    }
    private record Account(UUID id,boolean verified) {}
}
