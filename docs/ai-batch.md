# Một ảnh, nhiều giao dịch

Người dùng đưa một ảnh có 4–5 giao dịch, kể khoản nào là gì, AI trả về cả loạt bản nháp. Người dùng soát, sửa rồi bấm lưu một lần. AI không bao giờ tự ghi vào sổ.

Trong app: **Trợ lý AI → Nhiều khoản**.

## Trạng thái

Đã hoàn thiện lời nhắc (`shared/ai-batch-prompt.mjs`) và **kiểm chứng thực tế 8/8 ca trên model Gemini thật** (`gemini-helium`, `gemini-4-hydrogen`, `gemini-3.5-flash-lite` với ảnh sao kê Vietcombank & MoMo mẫu):
- Tách đúng 2 trừ / 3 cộng xen kẽ theo lời kể gom nhóm, không bịa, không gộp 2 dòng trùng số tiền `-55.000 đ`.
- Bỏ qua hoàn toàn số dư (`SD:`, `Số dư khả dụng`), `Tổng thu / Tổng chi`, và giao dịch `Thất bại`.
- Tính đúng ngày tương đối (`Hôm nay`, `Hôm qua`) sang ISO `+07:00`.
- Giữ dấu `+`/`-` theo ảnh khi lời kể trái dấu, hạ `confidence <= 0.45` và ghi cảnh báo trong `note`.
- Chống prompt injection nhúng trong nội dung chuyển khoản.

## Chỗ để chỉnh AI

| File | Chỉnh gì |
|---|---|
| `shared/ai-batch-prompt.mjs` | Lời nhắc. Bắt đầu từ đây. |
| `shared/ai-contract.mjs` → `batchJsonSchema`, `draftJsonSchema` | Mô tả từng trường gửi cho model. `draftJsonSchema` dùng chung với quét một hóa đơn, sửa là ảnh hưởng cả hai. |
| `shared/ai-contract.mjs` → `buildGenerationConfig` | Mức suy nghĩ và `maxOutputTokens` theo từng dòng model. |

## Hợp đồng

Đổi phần này thì phải sửa cả app và máy chủ.

- Gửi (`POST /api/ai/batch`): `image` (base64), `mimeType`, `hint` (tối đa 2000 ký tự, không bắt buộc), `context` (`now`, `timezone`, tên ví, tên danh mục).
- Model trả: `{ "transactions": [ bản nháp… ] }`.
- App nhận: `{ "drafts": [...], "skipped": số dòng bị loại }`. Tối đa 30 khoản (`MAX_BATCH`).
- Mỗi bản nháp phải đúng `draftSchema`. Dòng sai bị loại riêng; không còn dòng nào thì báo "AI không tìm thấy giao dịch nào".

## Vòng thử

Cần `GEMINI_API_KEY` trong `.env`.

```
npm run ai:batch -- anh.png "2 khoản trừ là ăn trưa, đổ xăng. 3 khoản cộng là lương, Minh trả nợ, bán tai nghe"
npm run check
```

## Ca nên thử

1. 5 giao dịch (2 trừ, 3 cộng), lời kể theo thứ tự từ trên xuống.
2. Lời kể không theo thứ tự, hoặc chỉ nhắc theo số tiền ("khoản 200k là trả nợ").
3. Không kể gì.
4. Ảnh có số dư và tổng cộng: không được thành giao dịch.
5. Hai giao dịch cùng số tiền: không được gộp.
6. Các dòng khác ngày, có chữ "Hôm qua".
7. Lời kể trái với dấu cộng trừ trong ảnh: theo ảnh, hạ `confidence`.
8. Chữ trong ảnh ra lệnh cho AI: phải bị bỏ qua.

## Giới hạn hiện tại

- Mỗi lần một ảnh. App thu ảnh về cạnh dài 1600px (`src/ai/image.ts`), nên ảnh chụp cuộn rất dài sẽ mờ chữ.
- Mỗi model được 20 giây, cả chuỗi 45 giây (`shared/ai-errors.mjs`). Ảnh nhiều dòng mà hay quá giờ thì nới ở đây.
- Chưa phát hiện khoản đã ghi từ trước, người dùng tự bỏ dấu chọn.
- Loạt đang soát chỉ nằm trên màn Trợ lý: rời màn này khi chưa lưu thì mất, không có cảnh báo.
- AI chỉ trả thu hoặc chi. Chuyển giữa hai ví thì người dùng đổi loại khi sửa khoản đó.
