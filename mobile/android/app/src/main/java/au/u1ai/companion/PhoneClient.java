package au.u1ai.companion;

import java.io.*;
import java.net.*;
import java.nio.charset.StandardCharsets;
import java.security.SecureRandom;
import javax.net.ssl.*;
import org.json.JSONObject;

/** Uses only the same four narrow phone routes as the desktop's phone listener. */
final class PhoneClient {
    final String origin, fingerprint;
    private final SSLSocketFactory tls;
    String cookie;

    PhoneClient(String address, String fingerprint, String cookie) throws Exception {
        this.origin = MobilePolicy.origin(address);
        this.fingerprint = MobilePolicy.fingerprint(fingerprint);
        this.cookie = cookie == null ? null : MobilePolicy.cookie(cookie);
        SSLContext context = SSLContext.getInstance("TLS");
        context.init(null, new TrustManager[]{MobilePolicy.exactCertificate(this.fingerprint)}, new SecureRandom());
        tls = context.getSocketFactory();
    }

    void pair(String code) throws Exception {
        JSONObject response = request("/phone/pair", new JSONObject().put("code", MobilePolicy.code(code)), true);
        if (!response.optBoolean("ok") || cookie == null) throw new IOException("Pairing failed.");
    }
    JSONObject view(String chat) throws Exception {
        return request("/phone/view" + (chat == null ? "" : "?chat=" + URLEncoder.encode(chat, "UTF-8")), null, false);
    }
    String ask(String pairingId, String chat, String text) throws Exception {
        JSONObject body = new JSONObject().put("pairingId", pairingId).put("text", text);
        if (chat != null) body.put("chat", chat);
        return request("/phone/ask", body, false).getString("chat");
    }
    void stop(String chat) throws Exception { request("/phone/stop", new JSONObject().put("chat", chat), false); }
    void leave() throws Exception { request("/phone/leave", new JSONObject(), false); }

    private JSONObject request(String path, JSONObject body, boolean pairing) throws Exception {
        if (!pairing && cookie == null) throw new Refused(401, "Pair your phone first.");
        HttpsURLConnection conn = (HttpsURLConnection) new URL(origin + path).openConnection(Proxy.NO_PROXY);
        conn.setSSLSocketFactory(tls);
        // Leave the platform's hostname verifier untouched. A matching fingerprint alone is not a hostname override.
        conn.setInstanceFollowRedirects(false);
        conn.setConnectTimeout(12000);
        conn.setReadTimeout(20000);
        conn.setUseCaches(false);
        conn.setRequestProperty("Accept", "application/json");
        conn.setRequestProperty("User-Agent", "U1 AI Companion Android");
        if (!pairing) conn.setRequestProperty("Cookie", cookie);
        try {
            if (body != null) {
                conn.setRequestMethod("POST");
                conn.setRequestProperty("Origin", origin);
                conn.setRequestProperty("Content-Type", "application/json");
                conn.setDoOutput(true);
                byte[] bytes = body.toString().getBytes(StandardCharsets.UTF_8);
                conn.setFixedLengthStreamingMode(bytes.length);
                try (OutputStream out = conn.getOutputStream()) { out.write(bytes); }
            }
            int status = conn.getResponseCode();
            if (status >= 300 && status < 400) throw new IOException("Redirects are not accepted.");
            if (status < 200 || status >= 300) throw new Refused(status, status == 401 ? "This phone was removed. Pair again." :
                    status == 409 ? "This chat or pairing is no longer current. Refresh and try again." :
                    status == 423 ? "U1 is stopped by Emergency Stop." :
                    "The computer declined the request (" + status + "). Check U1 on the computer.");
            JSONObject data;
            try (InputStream in = conn.getInputStream(); ByteArrayOutputStream out = new ByteArrayOutputStream()) {
                byte[] buffer = new byte[4096];
                int n;
                while ((n = in.read(buffer)) != -1) {
                    if ((long) out.size() + n > 5 * 1024 * 1024) throw new IOException("Response too large.");
                    out.write(buffer, 0, n);
                }
                data = new JSONObject(new String(out.toByteArray(), StandardCharsets.UTF_8));
            }
            if (pairing) {
                String header = conn.getHeaderField("Set-Cookie");
                cookie = MobilePolicy.cookie(header);
            }
            return data;
        } finally { conn.disconnect(); }
    }
    static final class Refused extends IOException {
        final int status;
        Refused(int status, String message) { super(message); this.status = status; }
    }
}
