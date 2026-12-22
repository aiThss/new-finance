import { describe, expect, it, vi } from "vitest";
import { nextUpdate, type Phase, type UpdateView } from "./machine";
import { isNewer, latestRelease, parseVersion, releaseFor } from "./release";

const repo = "ai/tui";
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const release = releaseFor(repo, "1.2.0");

describe("số phiên bản", () => {
  it("chỉ nhận x.y.z, có hoặc không có v", () => {
    expect(parseVersion("v1.02.3")).toBe("1.2.3");
    expect(parseVersion("1.2.3")).toBe("1.2.3");
    for (const bad of ["1.2", "v1.2.3-beta", "1.2.3.4", "abc", undefined, 3]) expect(parseVersion(bad)).toBeNull();
  });
  it("so theo số, không theo chữ", () => {
    expect(isNewer("1.10.0", "1.9.9")).toBe(true);
    expect(isNewer("1.0.0", "1.0.0")).toBe(false);
    expect(isNewer("1.0.9", "1.1.0")).toBe(false);
  });
});

describe("kiểm tra bản mới", () => {
  it("lấy từ Releases kèm mã băm của APK", async () => {
    const hash = "A".repeat(64);
    const fetcher = vi.fn(async () => json({ tag_name: "v1.2.0", assets: [{ name: "khac.zip" }, { name: "tui-nho.apk", digest: `sha256:${hash}` }] }));
    expect(await latestRelease(repo, fetcher as never)).toEqual({ ...release, sha256: hash.toLowerCase() });
    expect(fetcher).toHaveBeenCalledTimes(1);
  });
  it("bản phát hành thiếu APK hoặc kho chưa có bản nào thì coi như chưa có", async () => {
    expect(await latestRelease(repo, (async () => json({ tag_name: "v1.2.0", assets: [] })) as never)).toBeNull();
    expect(await latestRelease(repo, (async () => json({}, 404)) as never)).toBeNull();
  });
  it.each([403, 429])("mã %i thì đọc package.json qua githubusercontent", async (status) => {
    const urls: string[] = [];
    const fetcher = async (url: string) => (urls.push(url), url.includes("api.github.com") ? json({}, status) : json({ version: "1.2.0" }));
    expect(await latestRelease(repo, fetcher as never)).toEqual(release);
    expect(urls[1]).toBe("https://raw.githubusercontent.com/ai/tui/main/package.json");
  });
  it("lỗi khác thì báo bằng tiếng Việt", async () => {
    await expect(latestRelease(repo, (async () => json({}, 500)) as never)).rejects.toThrow("GitHub chưa trả lời");
    await expect(
      latestRelease(repo, (async () => {
        throw new TypeError("failed");
      }) as never),
    ).rejects.toThrow("Không kết nối được");
  });
});

describe("trạng thái cập nhật", () => {
  const at = (phase: Phase): UpdateView => ({ phase, release });
  it("đi hết đường từ có bản mới tới đã cài", () => {
    let view: UpdateView = { phase: "idle" };
    const seen: Phase[] = [];
    const push = (e: Parameters<typeof nextUpdate>[1]) => seen.push((view = nextUpdate(view, e)).phase);
    push({ type: "found", release });
    push({ type: "start" });
    push({ type: "native", status: { state: "downloading", percent: 40 } });
    expect(view.percent).toBe(40);
    push({ type: "native", status: { state: "paused" } });
    push({ type: "native", status: { state: "downloaded" } });
    push({ type: "native", status: { state: "needs_permission" } });
    push({ type: "native", status: { state: "downloaded" } });
    push({ type: "native", status: { state: "installing" } });
    push({ type: "native", status: { state: "installed" } });
    expect(seen).toEqual(["available", "starting", "downloading", "paused", "downloaded", "needs_permission", "downloaded", "installing", "installed"]);
  });
  it("lỗi giữ lại bản phát hành để tải lại", () => {
    const failed = nextUpdate(at("starting"), { type: "failed", reason: "Mất mạng" });
    expect(failed).toEqual({ phase: "failed", release, reason: "Mất mạng" });
    expect(nextUpdate(failed, { type: "start" }).phase).toBe("starting");
  });
  it("lần kiểm tra mới không chen ngang lúc đang tải hoặc cài", () => {
    for (const phase of ["starting", "downloading", "paused", "installing", "needs_permission"] as const) expect(nextUpdate(at(phase), { type: "found", release: null }).phase).toBe(phase);
  });
  it("đã tải xong mà có bản mới hơn nữa thì mời tải bản đó", () => {
    expect(nextUpdate(at("downloaded"), { type: "found", release }).phase).toBe("downloaded");
    expect(nextUpdate(at("downloaded"), { type: "found", release: releaseFor(repo, "1.3.0") })).toEqual({ phase: "available", release: releaseFor(repo, "1.3.0") });
  });
  it("bấm tải khi không có gì để tải thì đứng yên", () => {
    expect(nextUpdate({ phase: "idle" }, { type: "start" })).toEqual({ phase: "idle" });
    expect(nextUpdate(at("downloading"), { type: "start" }).phase).toBe("downloading");
  });
});
