import { registerPlugin } from "@capacitor/core";
import { useSyncExternalStore } from "react";
import { isAndroid } from "@/lib/platform";

/**
 * Key Gemini cá nhân và mã truy cập máy chủ.
 * APK: Keystore mã hóa, key không bao giờ quay lại JavaScript. Web: chỉ giữ trong RAM, tải lại trang là mất.
 */
export type SecretName = "geminiKey" | "accessToken";

interface SecureAiPlugin {
  status(): Promise<Record<SecretName, boolean>>;
  save(options: { name: SecretName; value: string }): Promise<void>;
  remove(options: { name: SecretName }): Promise<void>;
  accessToken(): Promise<{ value: string | null }>;
  request(options: { id: string; path: "interactions" | "models"; model?: string; body?: string }): Promise<{ status: number; body: string }>;
  cancel(options: { id: string }): Promise<void>;
}
export const secureAi = registerPlugin<SecureAiPlugin>("SecureAi");

const ram: Record<SecretName, string> = { geminiKey: "", accessToken: "" };
export const webKey = () => ram.geminiKey;
export const accessToken = async () => (isAndroid ? ((await secureAi.accessToken()).value ?? "") : ram.accessToken);

type Saved = Record<SecretName, boolean> & { ready: boolean };
let saved: Saved = { geminiKey: false, accessToken: false, ready: !isAndroid };
const listeners = new Set<() => void>();
const set = (next: Partial<Saved>) => {
  saved = { ...saved, ...next };
  listeners.forEach((l) => l());
};
export const savedKeys = () => saved;
export const useSavedKeys = () =>
  useSyncExternalStore(
    (l) => (listeners.add(l), () => void listeners.delete(l)),
    savedKeys,
  );
if (isAndroid) secureAi.status().then((status) => set({ ...status, ready: true }), () => set({ ready: true }));

/** Trả lý do nếu chuỗi nhập không thể là key. */
export function secretProblem(value: string): string | null {
  if (value.length < 8) return "Chuỗi này quá ngắn. Dán lại đầy đủ.";
  return value.length > 512 || !/^[\x21-\x7e]+$/.test(value) ? "Chuỗi có khoảng trắng hoặc ký tự lạ. Dán lại." : null;
}
export async function saveSecret(name: SecretName, value: string) {
  if (isAndroid) await secureAi.save({ name, value });
  else ram[name] = value;
  set({ [name]: true });
}
export async function removeSecret(name: SecretName) {
  if (isAndroid) await secureAi.remove({ name });
  else ram[name] = "";
  set({ [name]: false });
}
