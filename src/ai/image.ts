import { MAX_IMAGE_BASE64 } from "../../shared/ai-contract.mjs";

export const MAX_IMAGE_BYTES = 15 * 1024 * 1024;
const KEEP_BYTES = 450 * 1024;
const MAX_EDGE = 1600;
export const IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp"];

export type Rotation = 0 | 90 | 180 | 270;
export type PreparedImage = { image: string; mimeType: "image/jpeg" | "image/png" };

export class ImageError extends Error {}

export function imageProblem(file: Pick<File, "type" | "size">): string | null {
  if (!IMAGE_TYPES.includes(file.type)) return "Chọn ảnh JPEG, PNG hoặc WebP.";
  if (file.size > MAX_IMAGE_BYTES) return "Ảnh vượt quá 15 MB. Chọn ảnh nhỏ hơn.";
  return null;
}

/** Giữ PNG gốc khi đủ nhỏ và không xoay; còn lại vẽ lại với cạnh lớn nhất 1600px. */
export function planImage(input: { type: string; size: number; width: number; height: number; rotation: number }) {
  const { type, size, width, height, rotation } = input;
  const edge = Math.max(width, height);
  if (type === "image/png" && size <= KEEP_BYTES && edge <= MAX_EDGE && rotation === 0) return { keep: true as const };
  const scale = Math.min(1, MAX_EDGE / edge);
  const w = Math.max(1, Math.round(width * scale));
  const h = Math.max(1, Math.round(height * scale));
  return rotation % 180 ? { keep: false as const, width: h, height: w } : { keep: false as const, width: w, height: h };
}

const toBase64 = (blob: Blob): Promise<string> =>
  new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(",")[1] ?? "");
    reader.onerror = () => reject(new ImageError("Không đọc được ảnh."));
    reader.readAsDataURL(blob);
  });

export async function prepareImage(file: File, rotation: Rotation): Promise<PreparedImage> {
  const problem = imageProblem(file);
  if (problem) throw new ImageError(problem);
  const bitmap = await createImageBitmap(file).catch(() => {
    throw new ImageError("Ảnh bị hỏng hoặc không đọc được.");
  });
  try {
    const plan = planImage({ type: file.type, size: file.size, width: bitmap.width, height: bitmap.height, rotation });
    if (plan.keep) return { image: await toBase64(file), mimeType: "image/png" };

    const canvas = document.createElement("canvas");
    canvas.width = plan.width;
    canvas.height = plan.height;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new ImageError("Thiết bị không xử lý được ảnh này.");
    // Nền trắng: vùng trong suốt của PNG/WebP không bị nén thành màu đen.
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, plan.width, plan.height);
    ctx.translate(plan.width / 2, plan.height / 2);
    ctx.rotate((rotation * Math.PI) / 180);
    const [w, h] = rotation % 180 ? [plan.height, plan.width] : [plan.width, plan.height];
    ctx.drawImage(bitmap, -w / 2, -h / 2, w, h);
    for (const quality of [0.86, 0.72]) {
      const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, "image/jpeg", quality));
      const image = blob && (await toBase64(blob));
      if (image && image.length <= MAX_IMAGE_BASE64) return { image, mimeType: "image/jpeg" };
    }
    throw new ImageError("Ảnh vẫn quá lớn sau khi nén. Chụp gần hơn hoặc cắt bớt ảnh.");
  } finally {
    bitmap.close();
  }
}
