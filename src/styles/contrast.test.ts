import { readFileSync } from "node:fs";
import { expect, it } from "vitest";

const css = readFileSync(new URL("./app.css", import.meta.url), "utf8");
const block = (selector: string) => {
  const start = css.indexOf(`\n${selector} {`);
  return Object.fromEntries([...css.slice(start, css.indexOf("\n}", start)).matchAll(/--([\w-]+): (#[0-9a-f]{6});/g)].map((m) => [m[1], m[2]]));
};
const light = block(":root");
const themes = { sáng: light, tối: { ...light, ...block(".dark") } };

const luminance = (hex: string) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a: string, b: string) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};

const text: [string, string[]][] = [
  ["ink", ["bg", "surface", "raised"]],
  ["muted", ["bg", "surface", "raised"]],
  ["accent", ["bg", "surface", "raised"]],
  ["income", ["bg", "surface", "raised"]],
  ["expense", ["bg", "surface", "raised"]],
  ["transfer", ["bg", "surface", "raised"]],
  ["warn", ["bg", "surface", "warn-soft"]],
  ["danger", ["bg", "surface", "danger-soft"]],
  ["on-fill", ["fill"]],
  ["on-accent-soft", ["accent-soft"]],
  ["on-thread", ["thread"]],
  ["hero-ink", ["hero"]],
  ["hero-dim", ["hero"]],
];
const shapes: [string, string[]][] = [
  ["edge", ["surface", "bg"]],
  ["thread", ["hero"]],
  ["series-income", ["surface"]],
  ["series-expense", ["surface"]],
  ["series-balance", ["surface"]],
];

for (const [name, theme] of Object.entries(themes)) {
  for (const [list, min] of [[text, 4.5], [shapes, 3]] as const) {
    for (const [fg, backgrounds] of list) {
      for (const bg of backgrounds) {
        it(`${name}: ${fg} trên ${bg} ≥ ${min}`, () => expect(contrast(theme[fg], theme[bg])).toBeGreaterThanOrEqual(min));
      }
    }
  }
}
