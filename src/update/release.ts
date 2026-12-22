/** Tìm bản APK mới trên GitHub Releases, có đường dự phòng qua raw.githubusercontent.com. */
export const APK_NAME = "tui-nho.apk";

export type Release = { version: string; url: string; sha256?: string };

const PATTERN = /^v?(\d{1,6})\.(\d{1,6})\.(\d{1,6})$/;
export function parseVersion(tag: unknown): string | null {
  const m = typeof tag === "string" ? PATTERN.exec(tag.trim()) : null;
  return m ? m.slice(1).map(Number).join(".") : null;
}
export function isNewer(candidate: string, current: string): boolean {
  const [a, b] = [candidate, current].map((v) => v.split(".").map(Number));
  for (let i = 0; i < 3; i++) if (a[i] !== b[i]) return a[i] > b[i];
  return false;
}
export const releaseFor = (repo: string, version: string, sha256?: string): Release => ({
  version,
  url: `https://github.com/${repo}/releases/download/v${version}/${APK_NAME}`,
  ...(sha256 && { sha256 }),
});

export class UpdateCheckError extends Error {}

/** Trả bản phát hành mới nhất, hoặc null nếu kho chưa có bản nào. Không tự so với bản đang cài. */
export async function latestRelease(repo: string, fetcher: typeof fetch = fetch): Promise<Release | null> {
  const get = async (url: string) => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 12_000);
    try {
      return await fetcher(url, { signal: controller.signal, cache: "no-store" });
    } catch {
      throw new UpdateCheckError("Không kết nối được để kiểm tra. Thử lại khi có mạng.");
    } finally {
      clearTimeout(timer);
    }
  };

  const response = await get(`https://api.github.com/repos/${repo}/releases/latest`);
  if (response.status === 404) return null;
  if (response.ok) {
    const data = (await response.json()) as { tag_name?: string; assets?: { name?: string; digest?: string | null }[] };
    const version = parseVersion(data.tag_name);
    const asset = data.assets?.find((a) => a.name === APK_NAME);
    // Bản phát hành chưa kèm APK thì chưa tính là có bản mới.
    if (!version || !asset) return null;
    return releaseFor(repo, version, /^sha256:([0-9a-f]{64})$/i.exec(asset.digest ?? "")?.[1].toLowerCase());
  }
  if (response.status !== 403 && response.status !== 429) throw new UpdateCheckError("GitHub chưa trả lời được. Thử lại sau.");

  // Hết lượt gọi API (tính theo IP): đọc số phiên bản từ package.json của nhánh main.
  const fallback = await get(`https://raw.githubusercontent.com/${repo}/main/package.json`);
  if (fallback.status === 404) return null;
  if (!fallback.ok) throw new UpdateCheckError("GitHub chưa trả lời được. Thử lại sau.");
  const version = parseVersion(((await fallback.json()) as { version?: string }).version);
  return version ? releaseFor(repo, version) : null;
}
