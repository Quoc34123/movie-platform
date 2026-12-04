package com.movieplatform.identity.internal;

import jakarta.mail.internet.InternetAddress;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.annotation.Lazy;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.mail.javamail.JavaMailSender;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;
import java.net.URI;
import java.time.Instant;
import java.util.UUID;

@Lazy
@Service
class IdentityEmailDelivery {
    private final JdbcTemplate jdbc;
    private final EmailCipher cipher;
    private final JavaMailSender sender;
    private final TransactionTemplate transactions;
    private final String baseUrl;
    private final String from;
    IdentityEmailDelivery(JdbcTemplate jdbc,EmailCipher cipher,JavaMailSender sender,PlatformTransactionManager manager,
                          @Value("${movie.identity.public-url}") String baseUrl,@Value("${movie.identity.email-from}") String from) {
        this.jdbc=jdbc; this.cipher=cipher; this.sender=sender; transactions=new TransactionTemplate(manager);
        var uri=URI.create(baseUrl);
        if(!java.util.Set.of("http","https").contains(uri.getScheme()) || uri.getHost()==null || uri.getRawUserInfo()!=null || uri.getRawQuery()!=null || uri.getRawFragment()!=null)
            throw new IllegalStateException("Set MOVIE_PUBLIC_URL to a trusted HTTP(S) origin");
        try { var address=new InternetAddress(from,true); address.validate(); if(from.contains("\r")||from.contains("\n")) throw new IllegalArgumentException(); }
        catch(Exception invalid) { throw new IllegalStateException("Invalid MOVIE_EMAIL_FROM"); }
        this.baseUrl=baseUrl.replaceAll("/+$",""); this.from=from;
    }
    void deliver(UUID id) {
        transactions.executeWithoutResult(tx -> {
            var owners=jdbc.queryForList("SELECT account_id FROM identity_email_tokens WHERE id=?",UUID.class,id);
            if(owners.isEmpty()) return;
            var accounts=jdbc.queryForList("SELECT email FROM identity_accounts WHERE id=? FOR UPDATE",String.class,owners.getFirst());
            if(accounts.isEmpty()) return;
            var rows=jdbc.query("SELECT t.purpose,t.used_at,t.expires_at,d.encrypted_token,d.completed_at FROM identity_email_tokens t JOIN identity_email_deliveries d ON d.token_id=t.id WHERE t.id=? FOR UPDATE OF t,d",
                    (rs,row)->new Pending(rs.getString("purpose"),rs.getTimestamp("used_at")!=null,rs.getTimestamp("expires_at").toInstant(),rs.getString("encrypted_token"),rs.getTimestamp("completed_at")!=null),id);
            if(rows.isEmpty()||rows.getFirst().completed()) return;
            var pending=rows.getFirst();
            if(!pending.used() && pending.expires().isAfter(Instant.now())) {
                try {
                    String raw=cipher.open(id,pending.encrypted());
                    var message=sender.createMimeMessage();
                    message.setFrom(new InternetAddress(from)); message.setRecipients(jakarta.mail.Message.RecipientType.TO,accounts.getFirst());
                    boolean verify=pending.purpose().equals("VERIFY");
                    message.setSubject(verify?"Verify your email":"Reset your password","UTF-8");
                    message.setText((verify?"Verify your email":"Reset your password")+" using this single-use link:\n"+baseUrl+(verify?"/verify":"/reset")+"#token="+raw+"\nIf you did not request this, ignore this email.","UTF-8");
                    // MimeMessage normally regenerates Message-ID during JavaMailSender.saveChanges.
                    var stable=new jakarta.mail.internet.MimeMessage(message) {
                        @Override protected void updateMessageID() throws jakarta.mail.MessagingException { setHeader("Message-ID","<"+id+"@movie-platform>"); }
                    };
                    sender.send(stable);
                } catch(jakarta.mail.MessagingException failure) { throw new IllegalStateException("Email preparation failed"); }
            }
            jdbc.update("UPDATE identity_email_deliveries SET encrypted_token=NULL,completed_at=CURRENT_TIMESTAMP WHERE token_id=?",id);
        });
    }
    private record Pending(String purpose,boolean used,Instant expires,String encrypted,boolean completed) {
        @Override public String toString() { return "Pending[redacted]"; }
    }
}
