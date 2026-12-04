package com.movieplatform.identity.internal;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.annotation.Lazy;
import org.springframework.stereotype.Component;
import javax.crypto.Cipher;
import javax.crypto.spec.GCMParameterSpec;
import javax.crypto.spec.SecretKeySpec;
import java.nio.ByteBuffer;
import java.nio.charset.StandardCharsets;
import java.security.GeneralSecurityException;
import java.security.SecureRandom;
import java.util.Base64;
import java.util.UUID;

@Lazy
@Component
class EmailCipher {
    private final SecretKeySpec key;
    EmailCipher(@Value("${movie.identity.email-key:}") String configured) {
        byte[] bytes;
        try { bytes=Base64.getDecoder().decode(configured); }
        catch (IllegalArgumentException invalid) { throw configuration(); }
        if (bytes.length!=32) throw configuration();
        key=new SecretKeySpec(bytes,"AES");
    }
    String seal(UUID id,String raw) {
        try {
            byte[] nonce=new byte[12]; new SecureRandom().nextBytes(nonce);
            var cipher=Cipher.getInstance("AES/GCM/NoPadding");
            cipher.init(Cipher.ENCRYPT_MODE,key,new GCMParameterSpec(128,nonce));
            cipher.updateAAD(id.toString().getBytes(StandardCharsets.US_ASCII));
            byte[] data=cipher.doFinal(raw.getBytes(StandardCharsets.US_ASCII));
            return Base64.getEncoder().encodeToString(ByteBuffer.allocate(nonce.length+data.length).put(nonce).put(data).array());
        } catch (GeneralSecurityException failure) { throw new IllegalStateException("Email encryption failed"); }
    }
    String open(UUID id,String encrypted) {
        try {
            var buffer=ByteBuffer.wrap(Base64.getDecoder().decode(encrypted));
            byte[] nonce=new byte[12]; buffer.get(nonce); byte[] data=new byte[buffer.remaining()]; buffer.get(data);
            var cipher=Cipher.getInstance("AES/GCM/NoPadding");
            cipher.init(Cipher.DECRYPT_MODE,key,new GCMParameterSpec(128,nonce));
            cipher.updateAAD(id.toString().getBytes(StandardCharsets.US_ASCII));
            return new String(cipher.doFinal(data),StandardCharsets.US_ASCII);
        } catch (GeneralSecurityException | IllegalArgumentException | java.nio.BufferUnderflowException failure) {
            throw new IllegalStateException("Email decryption failed");
        }
    }
    private static IllegalStateException configuration() { return new IllegalStateException("Set MOVIE_EMAIL_TOKEN_KEY to a base64-encoded 32-byte key"); }
}
