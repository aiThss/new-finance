# HANDOFF — Túi Nhỏ (`new finance`)

## Yêu cầu người dùng gần nhất (nguyên văn)
- [x] "đẩy keystore lên github secret và tạo work flow để sau này tôi remote k có máy window cũng tự build khi nâng version được"
- [x] "Đọc new-finance và thêm tính năng trả nợ nữa nhé, hiện có mỗi lịch định kì nhưng nợ thì biến động do ví spaylater chốt số sau 24 mỗi tháng. Với cải tiến giao diện lựa chọn option, hiện đang dùng default web/adroid app chứ chưa custom riêng"
- [x] "bạn đã có kinh nghiệm trong việc add các model api key gemini, add giúp tôi vào prj này với, tham khảo từ check-in-love"
- [x] "deploy cho tôi luôn đi"
- [x] "thêm thông báo mỗi khi có bản mới vào app và luôn hiện khi mở app đi, hiện tại phải vào setting check update"
- [x] "gp + deploy"

## Trạng thái hiện tại (2026-12-26)
- **Tự động build & phát hành Android APK trên GitHub Actions (`.github/workflows/release-android.yml`)**:
  - Đã đẩy khóa ký từ `~/.tuinho-signing/` lên GitHub Repository Secrets (`ANDROID_KEYSTORE_BASE64`, `ANDROID_KEY_ALIAS`, `ANDROID_STORE_PASSWORD`, `ANDROID_KEY_PASSWORD`).
  - Workflow tự chạy trên `ubuntu-latest` (Node 24 + JDK 21 + Android SDK + `npm run apk` kèm `aapt2` & `apksigner verify`) theo 3 cách: (1) đẩy thay đổi `package.json` lên `main` với version mới chưa có Release, (2) đẩy tag `vX.Y.Z`, (3) chạy tay `workflow_dispatch` (chọn `bump: none|patch|minor|major`, `force_rebuild`, `dry_run` — tự bump, build, đẩy tag & tạo GitHub Release trước khi đẩy `main`).
- **Tính năng Trả nợ hỗ trợ nợ biến động theo kỳ sao kê (SPayLater, ví trả sau, thẻ tín dụng) & nợ cố định**:
  - Schema & Domain (`src/domain/schema.ts`, `src/domain/debts.ts`): thêm `Debt` với 2 loại `billing` (chốt số hàng tháng theo `statementDay`, hạn trả theo `dueDay`, tự xác định hạn cùng tháng hay tháng sau, lưu lịch sử từng kỳ `statements`) và `loan` (nợ cố định/vay cá nhân, hỗ trợ vay thêm & trả nhiều đợt). Số tiền đã trả và dư nợ còn lại được suy dẫn trực tiếp từ lịch sử giao dịch thực tế (`debtId`, `debtCycle`), nên sửa hoặc xóa/khôi phục giao dịch trong Thùng rác sẽ tự cập nhật lại dư nợ.
  - Database & Backup (`src/db/db.ts`, `src/db/repo.ts`, `src/domain/backup.ts`): nâng Dexie lên `version(2)` thêm bảng `debts` và index `debtId` trên `transactions`; hỗ trợ trả nợ ghi Chi tiêu (`expense`) hoặc Chuyển tiền (`transfer`) khi liên kết ví tín dụng để tránh tính chi 2 lần; tương thích ngược tệp sao lưu cũ chưa có `debts`.
  - Giao diện (`src/screens/Debts.tsx`, `src/screens/Home.tsx`, `src/screens/More.tsx`, `src/screens/Settings.tsx`, `src/screens/TransactionForm.tsx`): thêm màn `/tra-no`, preset nhanh `SPayLater (chốt 24 · hạn 10)`, nhắc chốt số sau ngày chốt trên Trang chủ & mục Thêm, hỗ trợ chốt 0₫ nếu không phát sinh, trả một phần/tất toán, xem lịch sử từng kỳ sao kê & lịch sử giao dịch trả nợ.
- **Custom Option Picker thay thế `<select>` mặc định của Web & Android (`src/ui/SelectField.tsx`, `src/ui/overlays.tsx`)**:
  - Thay toàn bộ thẻ `<select>` native bằng `SelectField` tùy chỉnh (Mobile trượt từ dưới lên vừa tầm ngón cái kèm kéo để đóng, Desktop dạng hộp chọn điều hướng đủ bàn phím, tự hiện ô tìm kiếm tiếng Việt không dấu khi >= 8 mục, hiển thị icon danh mục/tài khoản và số dư ví, tích hợp nút Back Android qua `pushOverlayDismiss`).
  - Thêm `DayOfMonthField` dạng lưới lịch 7 cột (1–31) cho ngày chốt số và ngày hạn trả.
  - Đã nâng cấp toàn bộ các màn hình đang dùng `SelectField`: `Recurring.tsx`, `Transactions.tsx`, `Budgets.tsx`, `Reports.tsx`, `Debts.tsx`.
- **Nhận ảnh từ bảng chia sẻ Android & PWA Share Target (v1.2.7)**:
  - Android: thêm `ACTION_SEND` (`image/*`) trong `AndroidManifest.xml`, đăng ký `ShareTargetPlugin.java` trong `MainActivity.java` (copy ảnh từ `content://` vào cache tạm `shared/`, chặn authority nội bộ & ảnh quá 15MB, tự dọn sau khi web đọc) và nối sự kiện trong `src/native.ts`.
  - PWA: khai báo `share_target` (`POST /share`) trong `vite.config.ts`, thêm `public/share-target.js` nhận file vào Cache Storage `tui-nho-share` rồi chuyển hướng `/?share=1`, và đọc ở `src/main.tsx` qua `receivePwaShare()` (`src/share/incoming.ts` + unit test `src/share/incoming.test.ts`).
  - UI: `src/App.tsx` tự mở sheet `Quét hóa đơn` (`src/screens/Scan.tsx`) khi có ảnh chia sẻ (nếu chưa có ví thì giữ ảnh chờ sau khi tạo ví xong).
- **Tự động kiểm tra & luôn hiện thông báo bản mới khi mở app** (`src/update/updater.ts`, `src/update/pwa.ts`, `src/update/UpdateCard.tsx`, `src/App.tsx`, `src/ui/overlays.tsx`):
  - Bỏ cache 6 giờ chặn kiểm tra lúc mở app: `startUpdater()` luôn gọi mạng (`force: true`) ngay khi mở app Android (đồng thời hiển thị ngay bản đã biết trong `localStorage` nếu có, và tự check lại khi có mạng `online` hoặc quay lại app từ nền sau mỗi `60s`).
  - Thêm hộp thoại **`UpdatePrompt`** (dùng `GlassDialog`, mount trong `document.body` portal của `App.tsx`, hỗ trợ nút Back Android qua `registerOverlayDismiss` và đợi khi đang mở form nhập liệu) tự bật mỗi khi phát hiện bản mới và **luôn bật lại mỗi lần mở/quay lại app** (`promptNonce`) cho đến khi cập nhật xong.
  - Hỗ trợ cả **Android APK** (xem tiến độ tải ngay trong hộp thoại + toast khi tải xong ở nền + nút `Tải & cập nhật` / `Cài đặt ngay`) lẫn **Web/PWA** (tự `registration.update()` khi mở/quay lại tab + hộp thoại `Tải lại ngay`).
- Đã chuyển toàn bộ tầng gọi Gemini (shared contract, Express server, web client, Android `SecureAiPlugin.java`) từ `/v1beta/interactions` (thiếu `Api-Revision` và không khớp proxy) sang chuẩn **`/v1beta/models/{model}:generateContent`** tham khảo trực tiếp từ `D:\memory\check-in-love\apps\api\src\services\gemini-boi.ts`.
- **Chuỗi model mặc định** (`shared/ai-contract.mjs` -> `MODELS`):
  1. `gemini-4-hydrogen` (`thinkingLevel: "low"`, bỏ `temperature`/`topP`, `maxOutputTokens: 8192`)
  2. `gemini-3.6-flash` (`thinkingLevel: "minimal"`, thay `gemini-3.8-flash` hay timeout ở `check-in-love`)
  3. `gemini-3.5-flash-lite` (`thinkingLevel: "minimal"`)
  4. `gemini-3.1-flash-lite` (`thinkingLevel: "minimal"`)
  - Ngoài ra `buildGenerationConfig` hỗ trợ sẵn `gemini-helium`, `gemini-3.*`, `gemini-2.5-*` nếu người dùng cấu hình qua `GEMINI_MODEL` / `GEMINI_FALLBACK_MODEL`.
- **Tính năng đối chiếu từ `check-in-love`**:
  - Lọc bỏ `part.thought` khi đọc `candidates[0].content.parts`, tự bóc vỏ markdown ```` ```json ```` nếu có.
  - Tự thử lại 1 lần **không kèm `thinkingConfig`** khi Google trả HTTP 400 liên quan `thinking` (`isThinkingConfigError`) cho cả máy chủ và key cá nhân.
  - Máy chủ (`server/app.mjs`) hỗ trợ **`GEMINI_API_BASE_URL`** (vd: `https://gemini-proxy.aiths.cloud`) + **`GEMINI_PROXY_SECRET`** (header `x-proxy-secret`, chỉ gửi tới proxy tùy chỉnh, không bao giờ gửi tới Google trực tiếp) + tự lùi sang `https://generativelanguage.googleapis.com` khi proxy gặp 502/504/403/lỗi mạng.
  - Máy chủ hỗ trợ cả `GEMINI_MODEL` (danh sách phẩy) lẫn `GEMINI_FALLBACK_MODEL` và thêm endpoint chẩn đoán **`POST /api/ai/health`** (kiểm tra từng tầng model + gọi `GET /v1beta/models?pageSize=100`, không lộ key).
  - Android `SecureAiPlugin.java` nâng cấp gọi `https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent` có whitelist ký tự tên model (`[a-zA-Z0-9._-]{1,80}`, chặn `..`), giữ nguyên mã hóa Android Keystore và xóa key khỏi error stream.

## Một ảnh, nhiều giao dịch (đã hoàn thiện khung + train prompt & kiểm chứng live 8/8 ca)
- Đọc `docs/ai-batch.md`. Lời nhắc đã hoàn thiện ở `shared/ai-batch-prompt.mjs` (hỗ trợ khớp đích danh theo số tiền/tên, khớp theo nhóm thu/chi dù xen kẽ trong ảnh, bỏ qua số dư/tổng/giao dịch thất bại, xử lý xung đột dấu `+/-`, chống prompt injection).
- Đã kiểm chứng thực tế 8/8 ca trên Gemini thật (`gemini-helium` ~7.4–8.4s, `gemini-4-hydrogen`, `gemini-3.5-flash-lite`), đồng thời bổ sung `gemini-helium` lên đầu chuỗi `MODELS` (5 tầng) và nâng `TOTAL_MS` lên `60_000` ms.
- Thử nhanh với ảnh thật: `npm run ai:batch -- <ảnh> "lời kể"`.

## Lệnh build & kiểm tra
```powershell
Set-Location 'd:\memory\new finance'
npm run check   # typecheck + eslint + vitest + node:test server + version check
npm run build   # build PWA/web vào dist/
```

## Lưu ý / Gotchas
- Trên Windows, luôn chạy `npm run test` / `npm run check` với working directory là `d:\memory\new finance` (không chạy `npm --prefix` từ thư mục khác vì Vitest v5 bị lỗi resolve runner).
- Không đặt bí mật (`GEMINI_API_KEY`, `GEMINI_PROXY_SECRET`) vào biến `VITE_*` hay commit file `.env`.
- Khi deploy Dokploy, điền `GEMINI_API_KEY` (và tùy chọn `GEMINI_API_BASE_URL=https://gemini-proxy.aiths.cloud`, `GEMINI_PROXY_SECRET=...`) vào `.env` hoặc biến môi trường Dokploy.
- Nếu cần phát hành APK mới (vì `SecureAiPlugin.java` đã đổi sang `:generateContent`), chạy `npm run version:bump patch` -> `npm run apk` -> `npm run release`.
