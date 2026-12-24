package com.aithss.tuinho;

import android.content.ContentResolver;
import android.content.Intent;
import android.graphics.BitmapFactory;
import android.net.Uri;
import androidx.core.content.IntentCompat;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.util.UUID;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/** Nhận một ảnh từ bảng chia sẻ của Android, chép vào bộ nhớ tạm rồi báo cho web mở màn Quét. */
@CapacitorPlugin(name = "ShareTarget")
public class ShareTargetPlugin extends Plugin {
    /** Bằng giới hạn trong src/ai/image.ts. */
    private static final long MAX_BYTES = 15L * 1024 * 1024;

    private final ExecutorService worker = Executors.newSingleThreadExecutor();

    /** Dọn ảnh còn sót từ lần mở trước, khi web chưa kịp đọc xong. */
    @Override
    public void load() {
        worker.execute(() -> {
            File[] old = folder().listFiles();
            if (old != null) for (File file : old) file.delete();
        });
    }

    /** Capacitor gọi cả lúc app vừa khởi động lẫn khi app đang mở, nên không đọc intent trong load(). */
    @Override
    protected void handleOnNewIntent(Intent intent) {
        receive(intent);
    }

    @Override
    protected void handleOnDestroy() {
        worker.shutdown();
    }

    private void receive(Intent intent) {
        if (intent == null || !Intent.ACTION_SEND.equals(intent.getAction())) return;
        // Mở lại từ danh sách app gần đây thì Android gửi lại đúng intent cũ.
        if ((intent.getFlags() & Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY) != 0) return;
        Uri uri = IntentCompat.getParcelableExtra(intent, Intent.EXTRA_STREAM, Uri.class);
        String declaredType = intent.getType();
        worker.execute(() -> {
            JSObject image = new JSObject();
            try {
                copy(uri, declaredType, image);
            } catch (Exception e) {
                image.put("failed", true);
            }
            // Giữ lại đến khi web sẵn sàng nghe, vì app có thể đang khởi động.
            getBridge().execute(() -> notifyListeners("image", image, true));
        });
    }

    private void copy(Uri uri, String declaredType, JSObject image) throws IOException {
        // Chỉ nhận ảnh app khác đã cấp quyền, không để app khác trỏ vào tệp riêng của Túi Nhỏ.
        if (uri == null || !ContentResolver.SCHEME_CONTENT.equals(uri.getScheme())) throw new IOException("scheme");
        String authority = uri.getAuthority();
        if (authority == null || authority.startsWith(getContext().getPackageName())) throw new IOException("authority");

        File folder = folder();
        if (!folder.isDirectory() && !folder.mkdirs()) throw new IOException("folder");
        File file = new File(folder, UUID.randomUUID().toString());
        try (InputStream in = getContext().getContentResolver().openInputStream(uri); OutputStream out = new FileOutputStream(file)) {
            if (in == null) throw new IOException("empty");
            byte[] buffer = new byte[64 * 1024];
            long total = 0;
            for (int read; (read = in.read(buffer)) != -1; ) {
                total += read;
                // Dừng sớm khi quá lớn; phần đã chép vẫn vượt giới hạn nên web báo đúng lý do.
                out.write(buffer, 0, read);
                if (total > MAX_BYTES) break;
            }
        }

        BitmapFactory.Options bounds = new BitmapFactory.Options();
        bounds.inJustDecodeBounds = true;
        BitmapFactory.decodeFile(file.getPath(), bounds);
        image.put("path", file.getPath());
        image.put("type", bounds.outMimeType != null ? bounds.outMimeType : declaredType);
    }

    /** Web đã đọc xong ảnh. */
    @PluginMethod
    public void discard(PluginCall call) {
        String path = call.getString("path", "");
        new File(folder(), new File(path).getName()).delete();
        call.resolve();
    }

    private File folder() {
        return new File(getContext().getCacheDir(), "shared");
    }
}
