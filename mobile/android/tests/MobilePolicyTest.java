package au.u1ai.companion;

import java.io.FileInputStream;
import java.security.MessageDigest;
import java.security.cert.CertificateException;
import java.security.cert.CertificateFactory;
import java.security.cert.X509Certificate;
import java.util.HexFormat;

public final class MobilePolicyTest {
    static void reject(Runnable action) {
        try { action.run(); throw new AssertionError("accepted invalid input"); }
        catch (IllegalArgumentException expected) {}
    }
    static void eq(Object a,Object b) { if (!a.equals(b)) throw new AssertionError(a+" != "+b); }
    public static void main(String[] args) throws Exception {
        eq(MobilePolicy.origin("https://192.168.1.20:4322/"), "https://192.168.1.20:4322");
        for (String bad : new String[]{"http://192.168.1.20:4322","https://example.com:4322","https://127.0.0.1:4322","https://8.8.8.8:4322","https://172.32.0.1:4322","https://192.168.1.20:4322/path","https://evil@192.168.1.20:4322","https://192.168.1.20:4322/#code","https://192.168.1.20","https://192.168.1.020:4322","https://[::1]:4322","https://192.168.1.20:4322?x=y"}) reject(() -> MobilePolicy.origin(bad));
        eq(MobilePolicy.code("1234 5678"), "12345678"); reject(() -> MobilePolicy.code("1234a5678"));
        eq(MobilePolicy.cookie("u1-phone="+"A".repeat(43)+"; Secure; HttpOnly"), "u1-phone="+"A".repeat(43));
        reject(() -> MobilePolicy.cookie("u1-phone=fake; Secure"));
        reject(() -> MobilePolicy.fingerprint("aa:bb"));
        X509Certificate cert;
        try (FileInputStream in=new FileInputStream(args[0])) {
            cert=(X509Certificate)CertificateFactory.getInstance("X.509").generateCertificate(in);
        }
        String fp=HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(cert.getEncoded()));
        MobilePolicy.exactCertificate(fp).checkServerTrusted(new X509Certificate[]{cert},"RSA");
        try {
            MobilePolicy.exactCertificate("0".repeat(64)).checkServerTrusted(new X509Certificate[]{cert},"RSA");
            throw new AssertionError("accepted wrong certificate");
        } catch (CertificateException expected) {}
        try {
            MobilePolicy.exactCertificate(fp).checkServerTrusted(new X509Certificate[0],"RSA");
            throw new AssertionError("accepted no certificate");
        } catch (CertificateException expected) {}
        System.out.println("Native mobile URL, code, cookie and pinned-certificate tests passed");
    }
}
