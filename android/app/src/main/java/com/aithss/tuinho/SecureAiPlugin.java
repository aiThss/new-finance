package com.aithss.tuinho;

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
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.security.KeyStore;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;
import javax.net.ssl.HttpsURLConnection;

/**
 * Giữ bí mật của người dùng bằng khóa AES trong Android Keystore.
 * Key Gemini không bao giờ trả về JavaScript: phần này tự gắn key và chỉ gọi đúng hai địa chỉ cố định của Google.
 */
@CapacitorPlugin(name = "SecureAi")
public class SecureAiPlugin extends Plugin {
    private static final String ALIAS = "tui-nho-secrets-v1";
    private static final String GEMINI = "geminiKey";
    private static final String TOKEN = "accessToken";
    private static final String ROOT = "https://generativelanguage.googleapis.com/v1beta/";
    private static final int MAX_REQUEST = 6_000_000;
    private static final int MAX_RESPONSE = 1_000_000;

    private final ExecutorService worker = Executors.newCachedThreadPool();
    private final Map<String, HttpsURLConnection> running = new ConcurrentHashMap<>();

    private static boolean known(String name) {
        return name.equals(GEMINI) || name.equals(TOKEN);
    }

    private SharedPreferences prefs() {
        return getContext().getSharedPreferences("secure-ai", Context.MODE_PRIVATE);
    }

    private static synchronized SecretKey encryptionKey() throws Exception {
        KeyStore store = KeyStore.getInstance("AndroidKeyStore");
        store.load(null);
        if (!store.containsAlias(ALIAS)) {
            KeyGenerator generator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore");
            generator.init(
                new KeyGenParameterSpec.Builder(ALIAS, KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT)
                    .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                    .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                    .build()
            );
            generator.generateKey();
        }
        return (SecretKey) store.getKey(ALIAS, null);
    }

    /** null nếu chưa lưu, hoặc bản mã không còn giải được (ví dụ dữ liệu chép từ máy khác). */
    private String read(String name) {
        String saved = prefs().getString(name, null);
        if (saved == null) return null;
        try {
            String[] parts = saved.split(":", 2);
            Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
            cipher.init(Cipher.DECRYPT_MODE, encryptionKey(), new GCMParameterSpec(128, Base64.decode(parts[0], Base64.NO_WRAP)));
            return new String(cipher.doFinal(Base64.decode(parts[1], Base64.NO_WRAP)), StandardCharsets.UTF_8);
        } catch (Exception e) {
            return null;
        }
    }

    @PluginMethod
    public void status(PluginCall call) {
        worker.execute(() -> call.resolve(new JSObject().put(GEMINI, read(GEMINI) != null).put(TOKEN, read(TOKEN) != null)));
    }

    @PluginMethod
    public void save(PluginCall call) {
        String name = call.getString("name", "");
        String value = call.getString("value", "");
        if (!known(name) || !value.matches("[\\x21-\\x7E]{8,512}")) {
            call.reject("Chuỗi có khoảng trắng hoặc ký tự lạ. Dán lại.");
            return;
        }
        worker.execute(() -> {
            try {
                Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
                cipher.init(Cipher.ENCRYPT_MODE, encryptionKey());
                String data = Base64.encodeToString(cipher.doFinal(value.getBytes(StandardCharsets.UTF_8)), Base64.NO_WRAP);
                String iv = Base64.encodeToString(cipher.getIV(), Base64.NO_WRAP);
                if (!prefs().edit().putString(name, iv + ":" + data).commit()) throw new IOException();
                call.resolve();
            } catch (Exception e) {
                call.reject("Không lưu được trên thiết bị này. Thử lại.");
            }
        });
    }

    @PluginMethod
    public void remove(PluginCall call) {
        String name = call.getString("name", "");
        worker.execute(() -> {
            if (known(name) && prefs().edit().remove(name).commit()) call.resolve();
            else call.reject("Không xóa được. Thử lại.");
        });
    }

    /** Mã truy cập máy chủ riêng: JavaScript cần nó để gắn vào tiêu đề yêu cầu. */
    @PluginMethod
    public void accessToken(PluginCall call) {
        worker.execute(() -> {
            String token = read(TOKEN);
            call.resolve(new JSObject().put("value", token == null ? JSObject.NULL : token));
        });
    }

    @PluginMethod
    public void request(PluginCall call) {
        String id = call.getString("id", "");
        String path = call.getString("path", "");
        String body = call.getString("body");
        String model = call.getString("model", "");
        boolean generate = path.equals("interactions") && body != null && body.length() <= MAX_REQUEST;
        boolean check = path.equals("models") && model.matches("[a-z0-9.\\-]{1,60}");
        if (id.isEmpty() || !(generate || check)) {
            call.reject("Yêu cầu không hợp lệ.");
            return;
        }
        worker.execute(() -> {
            HttpsURLConnection connection = null;
            try {
                String key = read(GEMINI);
                if (key == null) {
                    call.resolve(new JSObject().put("status", 401).put("body", ""));
                    return;
                }
                connection = (HttpsURLConnection) new URL(ROOT + (generate ? "interactions" : "models/" + model)).openConnection();
                running.put(id, connection);
                connection.setInstanceFollowRedirects(false);
                connection.setConnectTimeout(10_000);
                connection.setReadTimeout(28_000);
                connection.setRequestProperty("x-goog-api-key", key);
                if (generate) {
                    byte[] bytes = body.getBytes(StandardCharsets.UTF_8);
                    connection.setRequestMethod("POST");
                    connection.setRequestProperty("Content-Type", "application/json");
                    connection.setDoOutput(true);
                    connection.setFixedLengthStreamingMode(bytes.length);
                    try (OutputStream out = connection.getOutputStream()) {
                        out.write(bytes);
                    }
                }
                int status = connection.getResponseCode();
                // Nội dung lỗi gốc của Google có thể lặp lại yêu cầu, nên chỉ trả mã trạng thái.
                call.resolve(new JSObject().put("status", status).put("body", status == 200 ? readBody(connection) : ""));
            } catch (Exception e) {
                call.reject("Không kết nối được tới AI. Kiểm tra mạng rồi thử lại.");
            } finally {
                running.remove(id);
                if (connection != null) connection.disconnect();
            }
        });
    }

    private static String readBody(HttpsURLConnection connection) throws IOException {
        try (InputStream in = connection.getInputStream(); ByteArrayOutputStream out = new ByteArrayOutputStream()) {
            byte[] buffer = new byte[8192];
            for (int n; (n = in.read(buffer)) != -1; ) {
                if (out.size() + n > MAX_RESPONSE) throw new IOException();
                out.write(buffer, 0, n);
            }
            return out.toString("UTF-8");
        }
    }

    @PluginMethod
    public void cancel(PluginCall call) {
        HttpsURLConnection connection = running.remove(call.getString("id", ""));
        // disconnect() có thể chờ mạng, nên không chạy trên luồng gọi.
        if (connection != null) worker.execute(connection::disconnect);
        call.resolve();
    }

    @Override
    protected void handleOnDestroy() {
        worker.shutdownNow();
    }
}
