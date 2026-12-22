/** Vẽ bộ icon web và Android từ một hình gốc. Chạy lại khi đổi biểu tượng: node scripts/icons.mjs */
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import sharp from "sharp";

// Chiếc túi nhỏ có nắp gập, khuy là đồng xu.
const bag = `
  <path d="M150 214c0-22 18-40 40-40h132c22 0 40 18 40 40l22 118c5 28-17 54-46 54H174c-29 0-51-26-46-54z" fill="#f4fbf8"/>
  <path d="M150 214c0-22 18-40 40-40h132c22 0 40 18 40 40l6 32c-26 34-66 54-112 54s-86-20-112-54z" fill="#bfe9d9"/>
  <path d="M204 176v-12c0-29 23-52 52-52s52 23 52 52v12" fill="none" stroke="#f4fbf8" stroke-width="20" stroke-linecap="round"/>
  <circle cx="256" cy="300" r="33" fill="#ffc861"/>
  <circle cx="256" cy="300" r="20" fill="none" stroke="#a86a00" stroke-width="7"/>`;
const defs = `<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#12805f"/><stop offset="1" stop-color="#0d5470"/></linearGradient></defs>`;
const svg = (inner, attrs = "") => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" ${attrs}>${inner}</svg>`;
const rounded = svg(`${defs}<rect width="512" height="512" rx="118" fill="url(#g)"/>${bag}`);
const full = svg(`${defs}<rect width="512" height="512" fill="url(#g)"/>${bag}`);
const scaled = (s) => `<g transform="translate(256 256) scale(${s}) translate(-256 -250)">${bag}</g>`;
const maskable = svg(`${defs}<rect width="512" height="512" fill="url(#g)"/>${scaled(0.86)}`);
const foreground = svg(scaled(0.68));

const png = (source, size, file) => sharp(Buffer.from(source), { density: 300 }).resize(size, size).png().toFile(file);

mkdirSync("public", { recursive: true });
writeFileSync("public/icon.svg", rounded);
await Promise.all([png(rounded, 192, "public/icon-192.png"), png(rounded, 512, "public/icon-512.png"), png(maskable, 512, "public/icon-maskable.png"), png(full, 180, "public/apple-touch-icon.png")]);

const res = "android/app/src/main/res";
if (existsSync(res)) {
  const circle = svg(`${defs}<circle cx="256" cy="256" r="256" fill="url(#g)"/>${scaled(0.86)}`);
  const sizes = { mdpi: 1, hdpi: 1.5, xhdpi: 2, xxhdpi: 3, xxxhdpi: 4 };
  await Promise.all(
    Object.entries(sizes).flatMap(([name, k]) => [
      png(rounded, 48 * k, `${res}/mipmap-${name}/ic_launcher.png`),
      png(circle, 48 * k, `${res}/mipmap-${name}/ic_launcher_round.png`),
      png(foreground, 108 * k, `${res}/mipmap-${name}/ic_launcher_foreground.png`),
    ]),
  );
}
