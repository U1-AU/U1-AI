package au.u1ai.companion;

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
import org.json.JSONObject;

/** Only one paired origin + certificate + cookie; encrypted as one authenticated record. */
final class CredentialStore {
    private static final String ALIAS = "u1-companion-pairing-v1";
    private final SharedPreferences prefs;
    CredentialStore(Context context) { prefs = context.getSharedPreferences("u1-pairing", Context.MODE_PRIVATE); }

    private SecretKey key(boolean create) throws Exception {
        KeyStore keys = KeyStore.getInstance("AndroidKeyStore");
        keys.load(null);
        if (keys.containsAlias(ALIAS)) return (SecretKey) keys.getKey(ALIAS, null);
        if (!create) throw new IllegalStateException("Pairing key unavailable.");
        KeyGenerator generator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore");
        generator.init(new KeyGenParameterSpec.Builder(ALIAS, KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT)
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                .setKeySize(256).build());
        return generator.generateKey();
    }
    void save(PhoneClient client) throws Exception {
        JSONObject data = new JSONObject().put("origin", client.origin).put("pin", client.fingerprint).put("cookie", client.cookie);
        Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
        cipher.init(Cipher.ENCRYPT_MODE, key(true));
        JSONObject sealed = new JSONObject()
                .put("iv", Base64.encodeToString(cipher.getIV(), Base64.NO_WRAP))
                .put("ciphertext", Base64.encodeToString(cipher.doFinal(data.toString().getBytes(StandardCharsets.UTF_8)), Base64.NO_WRAP));
        if (!prefs.edit().putString("paired", sealed.toString()).commit()) throw new IllegalStateException("Could not save pairing.");
    }
    PhoneClient read() throws Exception {
        String value = prefs.getString("paired", null);
        if (value == null) return null;
        JSONObject sealed = new JSONObject(value);
        byte[] iv = Base64.decode(sealed.getString("iv"), Base64.NO_WRAP);
        if (iv.length != 12) throw new IllegalStateException("Invalid encrypted pairing.");
        Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
        cipher.init(Cipher.DECRYPT_MODE, key(false), new GCMParameterSpec(128, iv));
        JSONObject data = new JSONObject(new String(cipher.doFinal(Base64.decode(sealed.getString("ciphertext"), Base64.NO_WRAP)), StandardCharsets.UTF_8));
        return new PhoneClient(data.getString("origin"), data.getString("pin"), data.getString("cookie"));
    }
    void clear() throws Exception {
        if (!prefs.edit().remove("paired").commit()) throw new IllegalStateException("Could not remove stored pairing.");
        KeyStore keys = KeyStore.getInstance("AndroidKeyStore");
        keys.load(null);
        keys.deleteEntry(ALIAS);
    }
}
