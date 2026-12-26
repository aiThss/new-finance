# Túi Nhỏ

Sổ thu chi cá nhân tiếng Việt cho web và Android. Không cần đăng nhập; mọi dữ liệu nằm trên máy người dùng (IndexedDB). AI là phần tùy chọn, mặc định tắt.

## Chạy trên máy

```
npm install
npm run dev        # http://localhost:5173
npm run check      # kiểu dữ liệu, eslint, test ứng dụng, test máy chủ, phiên bản (chạy song song)
npm run build      # bản web/PWA vào dist/
```

## Mã nguồn

| Thư mục | Nội dung |
|---|---|
| `src/domain` | Nghiệp vụ thuần: tiền, ngày, giao dịch, chốt sổ, ngân sách, định kỳ, báo cáo, sao lưu. Không phụ thuộc giao diện. |
| `src/db` | Dexie: lược đồ và các thao tác ghi nguyên khối. |
| `src/screens`, `src/ui` | Màn hình và thành phần dùng chung. |
| `src/ai`, `shared`, `server` | Gọi AI, hợp đồng dữ liệu chung, máy chủ proxy. |
| `src/update`, `android/.../ApkUpdaterPlugin.java` | Kiểm tra, tải và cài bản mới. |
| `src/components/liquid-glass` | Bộ kính Liquid Glass gốc. Không sửa trực tiếp. |

## Trợ lý AI

Nút **Quét hóa đơn** nằm cạnh nút + ở mọi màn và ở đầu form ghi giao dịch: chọn ảnh là AI đọc ngay rồi điền sẵn form, người dùng xem lại và tự bấm lưu.

Nút **AI** nổi trên mọi màn, chạm để mở Trợ lý AI, kéo để dời chỗ.

Có hai cách, chọn một:

- **Key cá nhân**: người dùng nhập key Gemini trong Cài đặt. Trên Android key được mã hóa bằng Android Keystore và không trả về JavaScript; trên web key chỉ nằm trong RAM.
- **Máy chủ riêng**: chép `.env.example` thành `.env`, điền `GEMINI_API_KEY`, chạy `npm start`. Hỗ trợ `GEMINI_API_BASE_URL` + `GEMINI_PROXY_SECRET` (vd: proxy SG `https://gemini-proxy.aiths.cloud`, tự lùi sang Google trực tiếp nếu proxy lỗi 502/504/403), đổi thứ tự model bằng `GEMINI_MODEL` / `GEMINI_FALLBACK_MODEL`, và kiểm tra sức khỏe các tầng model qua `POST /api/ai/health`. Để APK gọi được, build với `VITE_API_BASE_URL=https://máy-chủ-của-bạn` và giữ `https://localhost` trong `ALLOWED_ORIGINS`.

Cả hai cách đều gọi chuẩn `v1beta/models/{model}:generateContent` theo chuỗi 5 model đã kiểm chứng live: `gemini-helium` → `gemini-4-hydrogen` → `gemini-3.6-flash` → `gemini-3.5-flash-lite` → `gemini-3.1-flash-lite`, kèm `thinkingConfig` riêng theo dòng (và tự thử lại không kèm `thinkingConfig` nếu Google báo lỗi 400). App tự chuyển model khi hết lượt (429), model không dùng được (404), Google lỗi hoặc quá tải (5xx), trả lời dở dang, hoặc quá 20 giây; cả chuỗi tối đa 60 giây. Lỗi của key hay của yêu cầu (400, 401, 402, 403) thì dừng ngay. Danh sách model nằm ở `MODELS` trong `shared/ai-contract.mjs`.

Khi AI lỗi, app hiện nguyên nhân, cách xử lý và từng model đã thử kèm mã lỗi của Google (đã lọc key). Bảng nguyên nhân nằm ở `shared/ai-errors.mjs` và xem được trong Cài đặt; máy chủ riêng còn ghi mỗi lần thử hỏng ra log.

**Trợ lý AI → Nhiều khoản**: một ảnh có nhiều giao dịch cộng lời kể, AI tạo cả loạt bản nháp để soát rồi lưu một lần. Cách chỉnh lời nhắc và thử: `docs/ai-batch.md`.

Không đặt bí mật vào biến `VITE_`: chúng nằm trong bản build.

## Build APK

Cần JDK 21 và Android SDK 36.

```
npm run keystore   # chỉ một lần: tạo khóa ký ở ~/.tuinho-signing
npm run apk        # kiểm tra, build, ký, soát lại → releases/v<phiên bản>/tui-nho.apk
```

**Sao lưu thư mục `~/.tuinho-signing`.** Android chỉ nhận bản cập nhật ký bằng đúng khóa này; mất khóa thì người dùng phải gỡ app và cài lại, tức là mất dữ liệu nếu chưa xuất sao lưu.

## Phát hành bản mới

`package.json` là nơi duy nhất ghi `version`, `androidVersionCode` và `repository`.

**Tự động trên GitHub Actions (không cần máy Windows/Android SDK):** workflow `.github/workflows/release-android.yml` dùng khóa ký lưu trong GitHub Secrets (`ANDROID_KEYSTORE_BASE64`, `ANDROID_KEY_ALIAS`, `ANDROID_STORE_PASSWORD`, `ANDROID_KEY_PASSWORD`) để kiểm tra, build, ký, soát `aapt2`/`apksigner` và đăng GitHub Release kèm `tui-nho.apk` + `.sha256`:

- **Bấm 1 nút từ GitHub Actions (điện thoại/web):** mở tab **Actions → Release Android APK → Run workflow**, chọn `bump` (`patch` / `minor` / `major`). Workflow tự tăng phiên bản, build APK, đẩy tag, tạo Release rồi mới đẩy `main`.
- **Hoặc đẩy bản nâng phiên bản từ máy bất kỳ:** chạy `npm run version:bump patch`, commit rồi `git push origin main` (hoặc đẩy tag `vX.Y.Z`) — workflow tự build và đăng Release cho phiên bản mới.

**Phát hành thủ công trên máy cục bộ:**

```
npm run version:bump patch      # hoặc minor, major
git commit -am "Phát hành 1.0.1" && git tag v1.0.1
npm run apk
npm run release                 # đẩy tag, tạo GitHub Release kèm APK, rồi đẩy main
```

Ứng dụng đọc bản mới nhất từ GitHub Releases. Nếu GitHub trả 403/429, nó đọc `version` trong `raw.githubusercontent.com/<kho>/main/package.json`. Vì vậy `main` được đẩy **sau** khi APK đã có trên Releases; đừng đẩy tay phiên bản mới lên `main` trước. Kho phải để công khai.

Trước khi cài, app kiểm tra mã SHA-256, tên gói, số phiên bản và chữ ký của tệp tải về.
