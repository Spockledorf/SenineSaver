package io.github.spockledorf.seninesaver;

import android.content.Context;
import android.content.SharedPreferences;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.util.Base64;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.nio.charset.StandardCharsets;
import java.security.KeyStore;
import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;

/**
 * Keeps the GitHub token and the sync key encrypted with an AES key that lives in the Android
 * Keystore and can't leave it. Anything that goes wrong is reported to the page; nothing is ever
 * stored unencrypted instead.
 */
@CapacitorPlugin(name = "Secrets")
public class SecretsPlugin extends Plugin {

    private static final String ALIAS = "senine_saver_secrets";
    private static final String TRANSFORM = "AES/GCM/NoPadding";
    private static final String PREFS = "secrets";

    @PluginMethod
    public void set(PluginCall call) {
        String key = call.getString("key"), value = call.getString("value");
        if (key == null || value == null) { call.reject("key and value are required"); return; }
        try {
            Cipher c = Cipher.getInstance(TRANSFORM);
            c.init(Cipher.ENCRYPT_MODE, secretKey());
            c.updateAAD(key.getBytes(StandardCharsets.UTF_8));
            byte[] ct = c.doFinal(value.getBytes(StandardCharsets.UTF_8));
            String packed = Base64.encodeToString(c.getIV(), Base64.NO_WRAP) + ":" + Base64.encodeToString(ct, Base64.NO_WRAP);
            if (!prefs().edit().putString(key, packed).commit()) { call.reject("Couldn't save to secure storage", "WRITE"); return; }
            call.resolve();
        } catch (Exception e) { call.reject("Couldn't use this phone's secure storage", "KEYSTORE", e); }
    }

    /** Returns {value}, or an empty object when nothing is stored under that key. */
    @PluginMethod
    public void get(PluginCall call) {
        String key = call.getString("key");
        if (key == null) { call.reject("key is required"); return; }
        JSObject ret = new JSObject();
        String packed = prefs().getString(key, null);
        if (packed == null) { call.resolve(ret); return; }
        try {
            String[] parts = packed.split(":");
            Cipher c = Cipher.getInstance(TRANSFORM);
            c.init(Cipher.DECRYPT_MODE, secretKey(), new GCMParameterSpec(128, Base64.decode(parts[0], Base64.NO_WRAP)));
            c.updateAAD(key.getBytes(StandardCharsets.UTF_8));
            ret.put("value", new String(c.doFinal(Base64.decode(parts[1], Base64.NO_WRAP)), StandardCharsets.UTF_8));
            call.resolve(ret);
        } catch (Exception e) { call.reject("Couldn't open this phone's secure storage", "KEYSTORE", e); }
    }

    @PluginMethod
    public void remove(PluginCall call) {
        String key = call.getString("key");
        if (key == null) { call.reject("key is required"); return; }
        if (prefs().edit().remove(key).commit()) call.resolve();
        else call.reject("Couldn't change secure storage", "WRITE");
    }

    private SharedPreferences prefs() {
        return getContext().getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

    private static synchronized SecretKey secretKey() throws Exception {
        KeyStore ks = KeyStore.getInstance("AndroidKeyStore");
        ks.load(null);
        SecretKey key = (SecretKey) ks.getKey(ALIAS, null);
        if (key != null) return key;
        KeyGenerator kg = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore");
        kg.init(new KeyGenParameterSpec.Builder(ALIAS, KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT)
            .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
            .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
            .setKeySize(256)
            .build());
        return kg.generateKey();
    }
}
