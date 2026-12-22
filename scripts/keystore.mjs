/**
 * Tạo khóa ký riêng cho Túi Nhỏ, một lần duy nhất, ở ngoài kho mã nguồn.
 * Android chỉ nhận bản cập nhật ký bằng đúng khóa này: hãy sao lưu cả thư mục.
 */
import { randomBytes } from "node:crypto";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fail, run, signingDir } from "./run.mjs";

const properties = path.join(signingDir, "signing.properties");
const store = path.join(signingDir, "tui-nho.p12");
if (existsSync(properties) || existsSync(store)) fail(`Đã có khóa ở ${signingDir}. Không ghi đè.`);

const password = randomBytes(24).toString("base64url");
mkdirSync(signingDir, { recursive: true, mode: 0o700 });
const keytool = process.env.JAVA_HOME ? path.join(process.env.JAVA_HOME, "bin", "keytool") : "keytool";
// Mật khẩu đi qua biến môi trường để không lộ trong danh sách tiến trình.
run(
  keytool,
  ["-genkeypair", "-keystore", store, "-storetype", "PKCS12", "-alias", "tui-nho", "-keyalg", "RSA", "-keysize", "4096", "-validity", "36500", "-dname", "CN=Tui Nho", "-storepass:env", "TUINHO_PASS", "-keypass:env", "TUINHO_PASS"],
  { env: { ...process.env, TUINHO_PASS: password } },
);
writeFileSync(properties, `storeFile=tui-nho.p12\nkeyAlias=tui-nho\nstorePassword=${password}\nkeyPassword=${password}\n`, { mode: 0o600 });
console.log(`Đã tạo khóa ký ở ${signingDir}. Sao lưu cả thư mục này ở nơi an toàn.`);
