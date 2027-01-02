package au.u1ai.companion;

import java.net.URI;
import java.security.MessageDigest;
import java.security.cert.CertificateException;
import java.security.cert.X509Certificate;
import javax.net.ssl.X509TrustManager;

/** Exact desktop certificate, explicit nearby IPv4 address, no automatic trust or URL redirects. */
public final class MobilePolicy {
    private MobilePolicy() {}

    public static String origin(String input) {
        try {
            URI uri = new URI(input.trim());
            String host = uri.getHost();
            if (!"https".equals(uri.getScheme()) || host == null || uri.getUserInfo() != null ||
                    uri.getQuery() != null || uri.getFragment() != null ||
                    !(uri.getRawPath().isEmpty() || "/".equals(uri.getRawPath())) ||
                    uri.getPort() < 1 || uri.getPort() > 65535 || !privateIpv4(host)) {
                throw new IllegalArgumentException();
            }
            return "https://" + host + ":" + uri.getPort();
        } catch (Exception e) {
            throw new IllegalArgumentException("Enter a nearby private IPv4 HTTPS address and port shown on your computer.");
        }
    }

    static boolean privateIpv4(String host) {
        String[] parts = host.split("\\.", -1);
        if (parts.length != 4) return false;
        int[] octets = new int[4];
        for (int i = 0; i < 4; i++) {
            if (!parts[i].matches("0|[1-9][0-9]{0,2}")) return false;
            octets[i] = Integer.parseInt(parts[i]);
            if (octets[i] > 255) return false;
        }
        return octets[0] == 10 || (octets[0] == 192 && octets[1] == 168) ||
                (octets[0] == 172 && octets[1] >= 16 && octets[1] <= 31) ||
                (octets[0] == 169 && octets[1] == 254);
    }

    public static String fingerprint(String input) {
        String normalized = input.replaceAll("[:\\s]", "").toLowerCase(java.util.Locale.ROOT);
        if (!normalized.matches("[0-9a-f]{64}"))
            throw new IllegalArgumentException("Enter the complete SHA-256 fingerprint shown in U1 on your computer.");
        return normalized;
    }

    static byte[] pinBytes(String pin) {
        String text = fingerprint(pin);
        byte[] bytes = new byte[32];
        for (int i = 0; i < 32; i++) bytes[i] = (byte) Integer.parseInt(text.substring(i * 2, i * 2 + 2), 16);
        return bytes;
    }

    public static X509TrustManager exactCertificate(String fingerprint) {
        byte[] expected = pinBytes(fingerprint);
        return new X509TrustManager() {
            @Override public X509Certificate[] getAcceptedIssuers() { return new X509Certificate[0]; }
            @Override public void checkClientTrusted(X509Certificate[] chain, String authType) throws CertificateException {
                throw new CertificateException("Client certificates are not supported.");
            }
            @Override public void checkServerTrusted(X509Certificate[] chain, String authType) throws CertificateException {
                if (chain == null || chain.length == 0) throw new CertificateException("No server certificate.");
                try {
                    chain[0].checkValidity();
                    byte[] actual = MessageDigest.getInstance("SHA-256").digest(chain[0].getEncoded());
                    if (!MessageDigest.isEqual(expected, actual))
                        throw new CertificateException("Desktop certificate does not match.");
                } catch (CertificateException e) { throw e; }
                catch (Exception e) { throw new CertificateException("Could not check desktop certificate.", e); }
            }
        };
    }

    public static String code(String input) {
        String result = input.replaceAll("\\s", "");
        if (!result.matches("[0-9]{8}")) throw new IllegalArgumentException("Enter all eight digits from the computer.");
        return result;
    }

    public static String cookie(String header) {
        if (header == null) throw new IllegalArgumentException("The computer did not return pairing credentials.");
        String[] fields = header.split(";");
        if (!fields[0].trim().matches("u1-phone=[A-Za-z0-9_-]{43}"))
            throw new IllegalArgumentException("Invalid pairing credential.");
        return fields[0].trim();
    }
}
