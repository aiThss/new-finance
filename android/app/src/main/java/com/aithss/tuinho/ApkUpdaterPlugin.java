package com.aithss.tuinho;

import android.app.DownloadManager;
import android.content.ClipData;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.database.Cursor;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;
import androidx.core.content.FileProvider;
import androidx.core.content.pm.PackageInfoCompat;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.File;
import java.io.FileInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.security.MessageDigest;
import java.util.Arrays;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * Tải APK bằng DownloadManager (tự nối lại khi rớt mạng, chạy tiếp khi đóng app), kiểm tra, rồi mở màn hình cài của Android.
 * Chỉ nhận đúng tệp trong kho phát hành đã ghi lúc build. Không đụng tới dữ liệu thu chi.
 */
@CapacitorPlugin(name = "ApkUpdater")
public class ApkUpdaterPlugin extends Plugin {
    private static final String VERSION = "version";
    private static final String SHA256 = "sha256";
    private static final String DOWNLOAD = "downloadId";
    private static final String VERIFIED = "verified";
    private static final String ASKED = "askedPermission";

    private final ExecutorService worker = Executors.newSingleThreadExecutor();

    private static class UpdateException extends Exception {
        UpdateException(String message) {
            super(message);
        }
    }

    private interface Job {
        JSObject run() throws Exception;
    }

    /** Mọi việc chạy tuần tự trên một luồng, nên không có hai lần tải hay cài chồng nhau. */
    private void work(PluginCall call, String fallback, Job job) {
        worker.execute(() -> {
            try {
                call.resolve(job.run());
            } catch (UpdateException e) {
                call.reject(e.getMessage());
            } catch (Exception e) {
                call.reject(fallback);
            }
        });
    }

    private SharedPreferences prefs() {
        return getContext().getSharedPreferences("apk-update", Context.MODE_PRIVATE);
    }

    private DownloadManager manager() {
        return (DownloadManager) getContext().getSystemService(Context.DOWNLOAD_SERVICE);
    }

    private File apk() {
        return new File(getContext().getExternalFilesDir(null), "updates/tui-nho.apk");
    }

    private void clear() {
        long id = prefs().getLong(DOWNLOAD, -1);
        if (id != -1) manager().remove(id);
        apk().delete();
        prefs().edit().clear().commit();
    }

    private static boolean newer(String candidate, String current) {
        String[] a = candidate.split("\\."), b = current.split("\\.");
        for (int i = 0; i < 3; i++) {
            int order = Integer.compare(Integer.parseInt(a[i]), Integer.parseInt(b[i]));
            if (order != 0) return order > 0;
        }
        return false;
    }

    private boolean canInstall() {
        return Build.VERSION.SDK_INT < 26 || getContext().getPackageManager().canRequestPackageInstalls();
    }

    @PluginMethod
    public void getStatus(PluginCall call) {
        work(call, "Không đọc được trạng thái tải. Thử lại.", this::status);
    }

    private JSObject state(String state) {
        return new JSObject().put("state", state).put(VERSION, prefs().getString(VERSION, null));
    }

    private JSObject failed(String reason) {
        JSObject result = state("failed").put("reason", reason);
        clear();
        return result;
    }

    private JSObject status() {
        String version = prefs().getString(VERSION, null);
        if (version == null) return new JSObject().put("state", "idle");
        if (!newer(version, BuildConfig.VERSION_NAME)) {
            JSObject result = state("installed");
            clear();
            return result;
        }
        try (Cursor c = manager().query(new DownloadManager.Query().setFilterById(prefs().getLong(DOWNLOAD, -1)))) {
            if (c == null || !c.moveToFirst()) return failed("Tệp cập nhật không còn. Tải lại nhé.");
            int code = c.getInt(c.getColumnIndexOrThrow(DownloadManager.COLUMN_STATUS));
            if (code == DownloadManager.STATUS_FAILED) return failed("Tải chưa xong. Kiểm tra mạng rồi tải lại.");
            if (code == DownloadManager.STATUS_SUCCESSFUL) {
                try {
                    verify();
                } catch (UpdateException e) {
                    return failed(e.getMessage());
                } catch (Exception e) {
                    return failed("Tệp tải về bị hỏng. Tải lại nhé.");
                }
                return state(prefs().getBoolean(ASKED, false) && !canInstall() ? "needs_permission" : "downloaded");
            }
            JSObject result = state(code == DownloadManager.STATUS_PAUSED ? "paused" : "downloading");
            long total = c.getLong(c.getColumnIndexOrThrow(DownloadManager.COLUMN_TOTAL_SIZE_BYTES));
            long done = c.getLong(c.getColumnIndexOrThrow(DownloadManager.COLUMN_BYTES_DOWNLOADED_SO_FAR));
            if (total > 0) result.put("percent", Math.min(100.0, (done * 100.0) / total));
            return result;
        }
    }

    @PluginMethod
    public void start(PluginCall call) {
        work(call, "Không bắt đầu tải được. Thử lại.", () -> {
            String version = call.getString(VERSION, "");
            String sha256 = call.getString(SHA256, "");
            String expected = "https://github.com/" + BuildConfig.UPDATE_REPO + "/releases/download/v" + version + "/tui-nho.apk";
            if (
                !version.matches("\\d{1,6}\\.\\d{1,6}\\.\\d{1,6}") ||
                !expected.equals(call.getString("url")) ||
                !(sha256.isEmpty() || sha256.matches("[0-9a-f]{64}")) ||
                !newer(version, BuildConfig.VERSION_NAME)
            ) throw new UpdateException("Bản cập nhật không hợp lệ.");

            clear();
            File target = apk();
            if (!target.getParentFile().isDirectory() && !target.getParentFile().mkdirs()) throw new IOException();
            long id = manager()
                .enqueue(
                    new DownloadManager.Request(Uri.parse(expected))
                        .setTitle("Túi Nhỏ " + version)
                        .setDescription("Đang tải bản cập nhật")
                        .setMimeType("application/vnd.android.package-archive")
                        .setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE)
                        .setDestinationUri(Uri.fromFile(target))
                );
            prefs().edit().putString(VERSION, version).putString(SHA256, sha256).putLong(DOWNLOAD, id).commit();
            return status();
        });
    }

    /** Đúng mã băm, đúng ứng dụng, đúng phiên bản và cùng chữ ký với bản đang cài. */
    @SuppressWarnings("deprecation")
    private void verify() throws Exception {
        File file = apk();
        String stamp = file.length() + ":" + file.lastModified();
        if (file.isFile() && stamp.equals(prefs().getString(VERIFIED, null))) return;
        if (file.length() == 0) throw new UpdateException("Tệp cập nhật không còn. Tải lại nhé.");

        String sha256 = prefs().getString(SHA256, "");
        if (!sha256.isEmpty() && !sha256.equals(hash(file))) throw new UpdateException("Tệp tải về không khớp bản phát hành. Tải lại nhé.");

        PackageManager packages = getContext().getPackageManager();
        String name = getContext().getPackageName();
        PackageInfo archive = packages.getPackageArchiveInfo(file.getAbsolutePath(), PackageManager.GET_SIGNATURES);
        PackageInfo current = packages.getPackageInfo(name, PackageManager.GET_SIGNATURES);
        boolean same = archive != null &&
            name.equals(archive.packageName) &&
            prefs().getString(VERSION, "").equals(archive.versionName) &&
            PackageInfoCompat.getLongVersionCode(archive) > PackageInfoCompat.getLongVersionCode(current) &&
            archive.signatures != null &&
            archive.signatures.length > 0 &&
            Arrays.equals(archive.signatures, current.signatures);
        if (!same) throw new UpdateException("Tệp tải về không phải bản cập nhật của Túi Nhỏ.");
        prefs().edit().putString(VERIFIED, stamp).commit();
    }

    private static String hash(File file) throws Exception {
        MessageDigest digest = MessageDigest.getInstance("SHA-256");
        try (InputStream in = new FileInputStream(file)) {
            byte[] buffer = new byte[65536];
            for (int n; (n = in.read(buffer)) != -1; ) digest.update(buffer, 0, n);
        }
        StringBuilder text = new StringBuilder(64);
        for (byte b : digest.digest()) text.append(String.format("%02x", b));
        return text.toString();
    }

    @PluginMethod
    public void install(PluginCall call) {
        work(call, "Không mở được màn hình cài đặt. Thử lại.", () -> {
            JSObject current = status();
            String state = current.getString("state");
            if (!"downloaded".equals(state) && !"needs_permission".equals(state)) return current;
            if (!canInstall()) {
                prefs().edit().putBoolean(ASKED, true).commit();
                getActivity().startActivity(
                    new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:" + getContext().getPackageName()))
                );
                return state("needs_permission");
            }
            Uri uri = FileProvider.getUriForFile(getContext(), getContext().getPackageName() + ".fileprovider", apk());
            Intent intent = new Intent(Intent.ACTION_VIEW).setDataAndType(uri, "application/vnd.android.package-archive");
            intent.setClipData(ClipData.newRawUri("tui-nho.apk", uri));
            intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
            getActivity().startActivity(intent);
            return state("installing");
        });
    }

    @Override
    protected void handleOnDestroy() {
        worker.shutdown();
    }
}
