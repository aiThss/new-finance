/** Chạy mọi bước kiểm tra cùng lúc; chỉ in chi tiết của bước hỏng. */
import { collect } from "./run.mjs";

const steps = { "Kiểu dữ liệu": "typecheck", "Quy tắc mã": "lint", "Test ứng dụng": "test", "Test máy chủ": "test:server", "Phiên bản": "version:check" };
const results = await Promise.all(Object.entries(steps).map(async ([label, script]) => ({ label, ...(await collect("npm", ["run", "--silent", script])) })));

for (const r of results) console.log(`${r.ok ? "✔" : "✘"} ${r.label} (${(r.ms / 1000).toFixed(1)} giây)`);
const broken = results.filter((r) => !r.ok);
for (const r of broken) console.error(`\n── ${r.label} ──\n${r.output}`);
process.exit(broken.length ? 1 : 0);
