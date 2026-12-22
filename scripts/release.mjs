/**
 * Phát hành công khai lên GitHub: đẩy tag v<phiên bản> và APK. Máy đã cài sẽ thấy bản này khi kiểm tra cập nhật.
 * Chạy sau khi đã commit, gắn tag và build: npm run apk
 */
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { apkPath, fail, pkg, read, run } from "./run.mjs";

const { version, repository } = pkg();
const tag = `v${version}`;
const apk = apkPath(version);

if (read("git", ["status", "--porcelain"])) fail("Còn thay đổi chưa commit.");
if (!read("git", ["tag", "--points-at", "HEAD"]).split("\n").includes(tag)) fail(`Commit hiện tại chưa có tag ${tag}. Chạy: git tag ${tag}`);
if (!existsSync(apk)) fail("Chưa có APK của phiên bản này. Chạy: npm run apk");
const sha256 = createHash("sha256").update(readFileSync(apk)).digest("hex");
if (!readFileSync(`${apk}.sha256`, "utf8").startsWith(sha256)) fail("APK không khớp tệp .sha256. Build lại: npm run apk");

const remote = read("git", ["remote", "get-url", "origin"]);
if (!remote.replace(/\.git$/, "").endsWith(repository)) fail(`origin là ${remote}, nhưng package.json ghi ${repository}.`);

// Đẩy main sau cùng: đường dự phòng đọc phiên bản ở package.json của main, nên APK phải có sẵn trước đó.
if (!read("git", ["ls-remote", "--heads", "origin", "main"])) run("git", ["push", "-u", "origin", "HEAD:main"]);
run("git", ["push", "origin", tag]);
run("gh", ["release", "create", tag, apk, `${apk}.sha256`, "--repo", repository, "--title", `Túi Nhỏ ${version}`, "--generate-notes", "--verify-tag"]);
run("git", ["push", "origin", "HEAD:main"]);
