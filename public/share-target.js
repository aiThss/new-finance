/* Chạy trong service worker: nhận ảnh từ bảng chia sẻ của điện thoại, cất tạm trên máy rồi mở app. Khớp với src/share/incoming.ts. */
self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method === "POST" && new URL(request.url).pathname === "/share") event.respondWith(receiveShare(request));
});

async function receiveShare(request) {
  let ok = false;
  try {
    const image = (await request.formData()).get("image");
    if (image instanceof File && image.size > 0) {
      const cache = await caches.open("tui-nho-share");
      await cache.put("/shared-image", new Response(image, { headers: { "content-type": image.type } }));
      ok = true;
    }
  } catch {
    // App sẽ báo lỗi khi mở ra.
  }
  return Response.redirect(ok ? "/?share=1" : "/?share=0", 303);
}
