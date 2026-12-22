/** Tiện ích chung cho các script: đường dẫn, đọc package.json, chạy lệnh. */
import { spawn, spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import path from "node:path";

export const root = path.resolve(import.meta.dirname, "..");
export const pkg = () => JSON.parse(readFileSync(path.join(root, "package.json"), "utf8"));
export const signingDir = path.join(homedir(), ".tuinho-signing");
export const apkPath = (version) => path.join(root, "releases", `v${version}`, "tui-nho.apk");

const windows = process.platform === "win32";
/** npm và .bat trên Windows phải chạy qua shell; đối số ở đây đều do script viết sẵn, không có khoảng trắng. */
const prepare = (command, args, extra) =>
  windows && /^(npm|npx|.*\.bat)$/.test(command) ? [[command, ...args].join(" "), [], { cwd: root, shell: true, ...extra }] : [command, args, { cwd: root, ...extra }];

export function run(command, args, extra = {}) {
  const result = spawnSync(...prepare(command, args, { stdio: "inherit", ...extra }));
  if (result.error) throw result.error;
  if (result.status !== 0) {
    console.error(`\nLỗi khi chạy: ${path.basename(command)} ${args.join(" ")}`);
    process.exit(result.status ?? 1);
  }
  return result.stdout?.toString().trim() ?? "";
}
export const read = (command, args, extra) => run(command, args, { stdio: ["ignore", "pipe", "inherit"], ...extra });

/** Chạy và gom đầu ra, để nhiều lệnh song song không trộn chữ vào nhau. */
export function collect(command, args) {
  return new Promise((resolve) => {
    const started = Date.now();
    const child = spawn(...prepare(command, args, { stdio: ["ignore", "pipe", "pipe"] }));
    let output = "";
    child.stdout.on("data", (d) => (output += d));
    child.stderr.on("data", (d) => (output += d));
    child.on("error", (e) => resolve({ ok: false, output: String(e), ms: Date.now() - started }));
    child.on("close", (code) => resolve({ ok: code === 0, output, ms: Date.now() - started }));
  });
}
export const fail = (message) => {
  console.error(message);
  process.exit(1);
};
