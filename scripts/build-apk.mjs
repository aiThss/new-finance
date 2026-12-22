/** Kiểm tra → build web → đồng bộ Capacitor → build và soát APK đã ký → releases/v<phiên bản>/tui-nho.apk */
import { createHash } from "node:crypto";
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import path from "node:path";
import { apkPath, fail, pkg, read, root, run, signingDir } from "./run.mjs";

const windows = process.platform === "win32";
const { version, androidVersionCode } = pkg();

if (!existsSync(path.join(signingDir, "signing.properties")) && !process.env.TUINHO_SIGNING) fail("Chưa có khóa ký. Chạy một lần: node scripts/keystore.mjs");

const sdk = [process.env.ANDROID_HOME, process.env.ANDROID_SDK_ROOT, path.join(process.env.LOCALAPPDATA ?? "", "Android", "Sdk"), path.join(homedir(), "Library/Android/sdk"), path.join(homedir(), "Android/Sdk")].find((p) => p && existsSync(path.join(p, "build-tools")));
if (!sdk) fail("Không thấy Android SDK. Đặt biến ANDROID_HOME.");

// Gradle 8.14 chạy được với JDK 21 đến 24; JDK kèm Android Studio mới có thể đã cao hơn.
const jdks = path.join(homedir(), ".gradle", "jdks");
const major = (home) => /JAVA_VERSION="(\d+)/.exec(existsSync(path.join(home, "release")) ? readFileSync(path.join(home, "release"), "utf8") : "")?.[1];
const java = [process.env.JAVA_HOME, ...(existsSync(jdks) ? readdirSync(jdks).map((d) => path.join(jdks, d)) : [])].find((home) => home && major(home) >= 21 && major(home) <= 24);
if (!java) fail("Cần JDK 21. Đặt biến JAVA_HOME trỏ tới JDK 21.");
const env = { ...process.env, JAVA_HOME: java, ANDROID_HOME: sdk };

run("node", ["scripts/check.mjs"]);
run("npm", ["run", "build"]);
run("npx", ["cap", "sync", "android"]);
run(path.join(root, "android", windows ? "gradlew.bat" : "gradlew").replace(root, "."), ["-p", "android", "--no-daemon", "--console=plain", "-q", "assembleRelease"], { env });

const built = path.join(root, "android/app/build/outputs/apk/release/app-release.apk");
const tools = path.join(sdk, "build-tools", readdirSync(path.join(sdk, "build-tools")).sort((a, b) => a.localeCompare(b, "en", { numeric: true })).at(-1));

// Soát lại đúng thứ sẽ phát hành, không tin vào cấu hình.
const badging = read(path.join(tools, windows ? "aapt2.exe" : "aapt2"), ["dump", "badging", built]);
const expected = `package: name='com.aithss.tuinho' versionCode='${androidVersionCode}' versionName='${version}'`;
if (!badging.startsWith(expected)) fail(`APK sai thông tin.\nCần:  ${expected}\nNhận: ${badging.split("\n")[0]}`);
if (/application-debuggable/.test(badging)) fail("APK đang bật chế độ gỡ lỗi.");
const signature = read(path.join(java, "bin", "java"), ["-jar", path.join(tools, "lib", "apksigner.jar"), "verify", "--print-certs", built]);

const target = apkPath(version);
mkdirSync(path.dirname(target), { recursive: true });
copyFileSync(built, target);
const bytes = readFileSync(target);
const sha256 = createHash("sha256").update(bytes).digest("hex");
writeFileSync(`${target}.sha256`, `${sha256}  tui-nho.apk\n`);
console.log(`\n${path.relative(root, target)}  v${version} (${androidVersionCode}), ${(bytes.length / 1048576).toFixed(1)} MB\nsha256 ${sha256}\n${signature.split("\n").find((l) => /SHA-256 digest/.test(l)) ?? ""}`);
