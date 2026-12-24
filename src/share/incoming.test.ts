import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const notifyError = vi.fn();
vi.mock("@/ui/notify", () => ({ notifyError }));
const { receivePwaShare, receiveSharedImage, SHARE_FAILED, takeSharedImage } = await import("./incoming");

const photo = (name: string) => new File([name], name, { type: "image/png" });

describe("ảnh chia sẻ vào app", () => {
  it("chờ đến khi được lấy, và chỉ lấy được một lần", () => {
    const a = photo("a");
    receiveSharedImage(a);
    expect(takeSharedImage()).toBe(a);
    expect(takeSharedImage()).toBeNull();
  });
  it("ảnh mới thay ảnh cũ chưa dùng", () => {
    const b = photo("b");
    receiveSharedImage(photo("a"));
    receiveSharedImage(b);
    expect(takeSharedImage()).toBe(b);
    expect(takeSharedImage()).toBeNull();
  });
});

describe("mở PWA từ bảng chia sẻ", () => {
  const replaceState = vi.fn();
  let store: Map<string, Response>;
  const open = (search: string) => vi.stubGlobal("location", { search, pathname: "/", hash: "#/bao-cao" });
  beforeEach(() => {
    store = new Map();
    vi.stubGlobal("history", { replaceState });
    vi.stubGlobal("caches", {
      open: async () => ({ match: async (key: string) => store.get(key), put: async (key: string, value: Response) => void store.set(key, value) }),
      delete: async () => (store.clear(), true),
    });
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.clearAllMocks();
    takeSharedImage();
  });

  it("lấy đúng ảnh, xóa bản tạm và dọn địa chỉ", async () => {
    open("?share=1");
    store.set("/shared-image", new Response("hóa đơn", { headers: { "content-type": "image/webp" } }));
    await receivePwaShare();
    const file = takeSharedImage()!;
    expect(file.type).toBe("image/webp");
    expect(await file.text()).toBe("hóa đơn");
    expect(store.size).toBe(0);
    expect(replaceState).toHaveBeenCalledWith(null, "", "/#/bao-cao");
  });
  it("không có ảnh thì báo lỗi", async () => {
    open("?share=0");
    await receivePwaShare();
    expect(notifyError).toHaveBeenCalledWith(SHARE_FAILED);
    expect(takeSharedImage()).toBeNull();
  });
  it("mở app bình thường thì không làm gì", async () => {
    open("?add=expense");
    await receivePwaShare();
    expect(replaceState).not.toHaveBeenCalled();
    expect(notifyError).not.toHaveBeenCalled();
  });
  it("service worker cất ảnh rồi chuyển về app", async () => {
    let onFetch!: (event: unknown) => void;
    const redirect = vi.fn((url: string, status: number) => ({ url, status }));
    const run = new Function("self", "Response", readFileSync("public/share-target.js", "utf8"));
    run({ addEventListener: (_: string, fn: typeof onFetch) => (onFetch = fn) }, Object.assign(function (body: BodyInit, init: ResponseInit) { return new Response(body, init); }, { redirect }));

    const send = async (method: string, path: string, body?: FormData) => {
      const respondWith = vi.fn();
      onFetch({ request: { method, url: `https://app.test${path}`, formData: async () => body }, respondWith });
      return respondWith.mock.calls[0]?.[0] as Promise<{ url: string; status: number }> | undefined;
    };
    const form = new FormData();
    form.set("image", photo("bill.png"));
    expect(await send("POST", "/share", form)).toEqual({ url: "/?share=1", status: 303 });
    expect(store.get("/shared-image")?.headers.get("content-type")).toBe("image/png");
    expect(await send("POST", "/share", new FormData())).toEqual({ url: "/?share=0", status: 303 });
    expect(await send("GET", "/share")).toBeUndefined();
    expect(await send("POST", "/api/ai")).toBeUndefined();
  });
});
