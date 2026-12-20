package com.accountvault.app;

import android.content.Context;
import android.content.SharedPreferences;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.util.Base64;
import java.nio.charset.StandardCharsets;
import java.security.KeyStore;
import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;

/**
 * The email/password list the autofill service offers. Kept in app-private storage,
 * encrypted with an AES key that lives in the Android Keystore (never leaves the device).
 */
final class CredentialStore {
    private static final String ALIAS = "account_vault_autofill";
    private static final String PREFS = "vault_autofill";

    private CredentialStore() {}

    private static SecretKey key() throws Exception {
        KeyStore ks = KeyStore.getInstance("AndroidKeyStore");
        ks.load(null);
        if (ks.containsAlias(ALIAS)) {
            return ((KeyStore.SecretKeyEntry) ks.getEntry(ALIAS, null)).getSecretKey();
        }
        KeyGenerator gen = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore");
        gen.init(
            new KeyGenParameterSpec.Builder(ALIAS, KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT)
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                .setKeySize(256)
                .build()
        );
        return gen.generateKey();
    }

    static void save(Context ctx, String json) throws Exception {
        put(ctx, "", json);
    }

    static String load(Context ctx) {
        return get(ctx, "");
    }

    /** Logins the user chose to save from Android's "Save to …?" prompt, waiting for the app to store them. */
    static synchronized void addPending(Context ctx, String email, String password, String site) throws Exception {
        org.json.JSONArray list = new org.json.JSONArray(get(ctx, "pending_"));
        org.json.JSONObject o = new org.json.JSONObject();
        o.put("email", email);
        o.put("password", password);
        o.put("site", site);
        list.put(o);
        put(ctx, "pending_", list.toString());
    }

    static synchronized String takePending(Context ctx) throws Exception {
        String json = get(ctx, "pending_");
        put(ctx, "pending_", "[]");
        return json;
    }

    private static void put(Context ctx, String slot, String json) throws Exception {
        Cipher c = Cipher.getInstance("AES/GCM/NoPadding");
        c.init(Cipher.ENCRYPT_MODE, key());
        byte[] ct = c.doFinal(json.getBytes(StandardCharsets.UTF_8));
        ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
            .edit()
            .putString(slot + "iv", Base64.encodeToString(c.getIV(), Base64.NO_WRAP))
            .putString(slot + "ct", Base64.encodeToString(ct, Base64.NO_WRAP))
            .commit();
    }

    private static String get(Context ctx, String slot) {
        try {
            SharedPreferences p = ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
            String iv = p.getString(slot + "iv", null);
            String ct = p.getString(slot + "ct", null);
            if (iv == null || ct == null) return "[]";
            Cipher c = Cipher.getInstance("AES/GCM/NoPadding");
            c.init(Cipher.DECRYPT_MODE, key(), new GCMParameterSpec(128, Base64.decode(iv, Base64.NO_WRAP)));
            return new String(c.doFinal(Base64.decode(ct, Base64.NO_WRAP)), StandardCharsets.UTF_8);
        } catch (Exception e) {
            return "[]";
        }
    }

    static void clear(Context ctx) {
        ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().clear().apply();
    }
}
