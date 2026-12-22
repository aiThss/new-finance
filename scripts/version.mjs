/**
 * package.json là nguồn duy nhất của số phiên bản.
 *   node scripts/version.mjs check                   kiểm tra khớp nhau
 *   node scripts/version.mjs bump patch|minor|major  tăng phiên bản và versionCode
 */
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fail, pkg, root } from "./run.mjs";

const lockFile = path.join(root, "package-lock.json");
const save = (file, data) => writeFileSync(file, `${JSON.stringify(data, null, 2)}\n`);
const [, , command, part = "patch"] = process.argv;
const current = pkg();
const lock = JSON.parse(readFileSync(lockFile, "utf8"));

if (command === "check") {
  if (!/^\d+\.\d+\.\d+$/.test(current.version)) fail(`Phiên bản "${current.version}" phải có dạng 1.2.3.`);
  if (!Number.isInteger(current.androidVersionCode) || current.androidVersionCode < 1) fail("androidVersionCode phải là số nguyên dương.");
  if (!/^[\w.-]+\/[\w.-]+$/.test(current.repository)) fail('repository phải có dạng "chủ/kho".');
  if (lock.version !== current.version || lock.packages[""].version !== current.version) fail(`package-lock.json ghi ${lock.version}, package.json ghi ${current.version}.`);
  console.log(`v${current.version} (versionCode ${current.androidVersionCode})`);
} else if (command === "bump") {
  const index = ["major", "minor", "patch"].indexOf(part);
  if (index < 0) fail("Chọn patch, minor hoặc major.");
  const version = current.version
    .split(".")
    .map((n, i) => (i < index ? Number(n) : i === index ? Number(n) + 1 : 0))
    .join(".");
  save(path.join(root, "package.json"), { ...current, version, androidVersionCode: current.androidVersionCode + 1 });
  lock.version = lock.packages[""].version = version;
  save(lockFile, lock);
  console.log(`v${current.version} → v${version} (versionCode ${current.androidVersionCode + 1})`);
} else fail("Dùng: version.mjs check | bump patch|minor|major");
