/** Vẽ bộ icon web và Android từ một hình gốc. Chạy lại khi đổi biểu tượng: node scripts/icons.mjs */
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import sharp from "sharp";

// Miếng túi vải đắp, đường chỉ khâu vàng nghệ, một đồng xu đang thò ra ở miệng túi.
const bag = `
  <circle cx="256" cy="186" r="74" fill="#f2b233"/>
  <circle cx="256" cy="186" r="50" fill="none" stroke="#a86a00" stroke-width="11"/>
  <path d="M126 200h260a14 14 0 0 1 14 14v98c0 62-52 104-144 104s-144-42-144-104v-98a14 14 0 0 1 14-14z" fill="#f7f5fd"/>
  <path pathLength="227" d="M136 258h240" fill="none" stroke="#2f3c9c" stroke-width="9" stroke-linecap="round" stroke-dasharray="22 19"/>
  <path pathLength="350" d="M136 292v20c0 46 40 80 120 80s120-34 120-80v-20" fill="none" stroke="#2f3c9c" stroke-width="9" stroke-linecap="round" stroke-dasharray="22 19"/>`;
const ground = "#2f3c9c";
const svg = (inner, attrs = "") => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" ${attrs}>${inner}</svg>`;
const rounded = svg(`<rect width="512" height="512" rx="118" fill="${ground}"/>${bag}`);
const full = svg(`<rect width="512" height="512" fill="${ground}"/>${bag}`);
const scaled = (s) => `<g transform="translate(256 256) scale(${s}) translate(-256 -264)">${bag}</g>`;
const maskable = svg(`<rect width="512" height="512" fill="${ground}"/>${scaled(0.86)}`);
const foreground = svg(scaled(0.68));

const png = (source, size, file) => sharp(Buffer.from(source), { density: 300 }).resize(size, size).png().toFile(file);

mkdirSync("public", { recursive: true });
writeFileSync("public/icon.svg", rounded);
await Promise.all([png(rounded, 192, "public/icon-192.png"), png(rounded, 512, "public/icon-512.png"), png(maskable, 512, "public/icon-maskable.png"), png(full, 180, "public/apple-touch-icon.png")]);

const res = "android/app/src/main/res";
if (existsSync(res)) {
  const circle = svg(`<circle cx="256" cy="256" r="256" fill="${ground}"/>${scaled(0.86)}`);
  const sizes = { mdpi: 1, hdpi: 1.5, xhdpi: 2, xxhdpi: 3, xxxhdpi: 4 };
  await Promise.all(
    Object.entries(sizes).flatMap(([name, k]) => [
      png(rounded, 48 * k, `${res}/mipmap-${name}/ic_launcher.png`),
      png(circle, 48 * k, `${res}/mipmap-${name}/ic_launcher_round.png`),
      png(foreground, 108 * k, `${res}/mipmap-${name}/ic_launcher_foreground.png`),
    ]),
  );
}
