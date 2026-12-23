/** Phần dùng chung giữa màn Trợ lý AI và tấm Quét hóa đơn. */
import { Camera, ClipboardPaste, ImageUp, ShieldCheck, Sparkles, WalletMinimal } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Checkbox } from "@/components/liquid-glass/controls/Checkbox";
import { AiCancelled, AiError } from "@/ai/client";
import { IMAGE_TYPES, imageProblem, type Rotation } from "@/ai/image";
import { confidenceLabels, confidenceLevel, matchByName } from "@/ai/match";
import { repo } from "@/db/repo";
import { toLocalIso } from "@/domain/dates";
import type { Account, Category, Settings } from "@/domain/schema";
import type { AiDraft } from "../../shared/ai-contract.mjs";
import { messageOf } from "@/lib/platform";
import { notifyError, notifyInfo } from "@/ui/notify";
import { Button, EmptyState, Notice } from "@/ui/parts";
import { openAccountForm } from "./Accounts";

export function Consent() {
  const [agreed, setAgreed] = useState(false);
  return (
    <div className="panel flex flex-col gap-5 p-6 min-[720px]:max-w-[560px]">
      <span aria-hidden className="tile !size-14 !rounded-[20px] [&>svg]:!size-7">
        <Sparkles />
      </span>
      <div className="flex flex-col gap-2">
        <h2 className="text-[20px] font-bold">Chụp hóa đơn hoặc gõ một câu, có ngay bản nháp</h2>
        <p className="text-muted">AI đọc câu bạn gõ hoặc ảnh hóa đơn rồi điền sẵn giao dịch. Bạn luôn là người bấm lưu.</p>
      </div>
      <ul className="flex flex-col gap-3 text-[14px]">
        {[
          "Câu bạn gõ hoặc ảnh bạn chọn được gửi tới Google Gemini, kèm tên ví và tên danh mục.",
          "Khi hỏi về chi tiêu, chỉ gửi các tổng đã cộng gộp. Không gửi từng giao dịch.",
          "Túi Nhỏ không lưu nội dung này trên máy chủ. Tắt AI lúc nào cũng được trong Cài đặt.",
        ].map((line) => (
          <li key={line} className="flex gap-3">
            <ShieldCheck aria-hidden className="mt-0.5 size-[18px] shrink-0 text-accent" />
            {line}
          </li>
        ))}
      </ul>
      <Checkbox size="md" color="#5364d8" label="Tôi đồng ý gửi những nội dung trên khi dùng AI" checked={agreed} onChange={setAgreed} />
      <Button disabled={!agreed} onClick={() => repo.updateSettings({ aiEnabled: true, aiConsent: true }).catch(notifyError)}>
        Bật Trợ lý AI
      </Button>
    </div>
  );
}

/** Một yêu cầu AI đang chạy: có nút hủy, tự hủy khi rời màn hình. */
export function useAiTask(onError: (error: unknown) => void = notifyError) {
  const controller = useRef<AbortController | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => () => controller.current?.abort(), []);
  return {
    busy,
    cancel: () => controller.current?.abort(),
    async run(task: (signal: AbortSignal) => Promise<void>) {
      controller.current?.abort();
      const mine = (controller.current = new AbortController());
      setBusy(true);
      try {
        await task(mine.signal);
      } catch (error) {
        if (!(error instanceof AiCancelled)) onError(error);
      } finally {
        if (controller.current === mine) setBusy(false);
      }
    },
  };
}

export const NeedAccount = () => (
  <EmptyState icon={WalletMinimal} title="Tạo ví trước đã" action={<Button onClick={() => openAccountForm()}>Tạo tài khoản</Button>}>
    AI cần biết ghi khoản này vào ví nào.
  </EmptyState>
);

export type Problem = { message: string; detail: string };
export const problemOf = (error: unknown, fallback?: string): Problem => ({ message: messageOf(error, fallback), detail: error instanceof AiError ? error.detail : "" });

/** Lỗi AI nằm yên trên màn, đủ lâu để đọc và chụp lại, khác với thông báo tự tắt. */
export const AiProblem = ({ problem }: { problem: Problem }) => (
  <Notice tone="danger">
    <p>{problem.message}</p>
    {problem.detail && <p className="mt-2 text-[12.5px] break-words whitespace-pre-line select-text">{problem.detail}</p>}
  </Notice>
);

export type Picture = { file: File; url: string; rotation: Rotation };

/** Nhận ảnh từ camera, tệp, bộ nhớ tạm hoặc kéo thả. `active`: đang ở trên cùng nên được nghe Ctrl+V. */
export function usePicture(active: boolean, onPicture?: (picture: Picture) => void) {
  const [picture, setPicture] = useState<Picture | null>(null);
  const camera = useRef<HTMLInputElement>(null);
  const picker = useRef<HTMLInputElement>(null);
  const url = picture?.url;
  useEffect(() => (url ? () => URL.revokeObjectURL(url) : undefined), [url]);

  const show = (file: File | null | undefined) => {
    if (!file) return;
    const problem = imageProblem(file);
    if (problem) return notifyError(problem);
    const next: Picture = { file, url: URL.createObjectURL(file), rotation: 0 };
    setPicture(next);
    onPicture?.(next);
  };
  const latest = useRef(show);
  useEffect(() => void (latest.current = show));

  useEffect(() => {
    if (!active) return;
    const onPaste = (e: ClipboardEvent) => {
      const file = [...(e.clipboardData?.files ?? [])].find((f) => f.type.startsWith("image/"));
      if (!file) return;
      e.preventDefault();
      latest.current(file);
    };
    document.addEventListener("paste", onPaste);
    return () => document.removeEventListener("paste", onPaste);
  }, [active]);

  async function paste() {
    try {
      for (const item of await navigator.clipboard.read()) {
        const type = item.types.find((t) => IMAGE_TYPES.includes(t));
        if (type) return show(new File([await item.getType(type)], "clipboard", { type }));
      }
      notifyInfo("Chưa có ảnh nào trong bộ nhớ tạm", { description: "Sao chép một ảnh rồi thử lại." });
    } catch {
      notifyError("Không đọc được bộ nhớ tạm. Hãy cho phép quyền dán, hoặc chọn ảnh từ máy.");
    }
  }
  const pick = () => picker.current?.click();
  const inputs = (
    <>
      <input ref={camera} type="file" accept="image/*" capture="environment" hidden onChange={(e) => (show(e.target.files?.[0]), (e.target.value = ""))} />
      <input ref={picker} type="file" accept={IMAGE_TYPES.join(",")} hidden onChange={(e) => (show(e.target.files?.[0]), (e.target.value = ""))} />
    </>
  );
  const sources = (
    <div className="grid grid-cols-3 gap-2">
      <SmallAction icon={<Camera />} onClick={() => camera.current?.click()}>
        Chụp ảnh
      </SmallAction>
      <SmallAction icon={<ImageUp />} onClick={pick}>
        Chọn ảnh
      </SmallAction>
      <SmallAction icon={<ClipboardPaste />} onClick={paste}>
        Dán ảnh
      </SmallAction>
    </div>
  );
  return { picture, setPicture, show, pick, inputs, sources };
}

/** Ảnh vừa trọn khung cao 15rem, kể cả khi đã xoay ngang: khi đó hộp ảnh được đổi chiều trước khi xoay. */
export const PicturePreview = ({ picture, alt }: { picture: Picture; alt: string }) => (
  <span className="relative block h-60 w-full overflow-hidden rounded-[18px] bg-raised">
    <img
      src={picture.url}
      alt={alt}
      className="absolute top-1/2 left-1/2 max-w-none object-contain transition-transform duration-300"
      style={{ transform: `translate(-50%, -50%) rotate(${picture.rotation}deg)`, ...(picture.rotation % 180 ? { width: "15rem", height: "min(24rem, 100vw - 5rem)" } : { width: "100%", height: "100%" }) }}
    />
  </span>
);

/** Khớp bản nháp AI với ví và danh mục đang có, kèm lời nhắc về độ tin cậy. */
export function fillFromDraft(draft: AiDraft, { activeAccounts, categories, settings }: { activeAccounts: Account[]; categories: Category[]; settings: Settings }) {
  const matched = matchByName(draft.suggestedAccount, activeAccounts);
  const account = matched ?? activeAccounts.find((a) => a.id === settings.lastAccountId) ?? activeAccounts[0];
  const category = matchByName(draft.suggestedCategory, categories.filter((c) => c.type === draft.type && !c.archived));
  const level = confidenceLevel(draft.confidence);
  return {
    account,
    category,
    level,
    values: {
      type: draft.type,
      amountMinor: draft.amountMinor,
      title: draft.title,
      accountId: account?.id,
      categoryId: category?.id,
      merchant: draft.merchant?.trim() || undefined,
      note: draft.note?.trim() || undefined,
      occurredAt: toLocalIso(draft.occurredAt),
    },
    advice: [
      `${confidenceLabels[level]} (${Math.round(draft.confidence * 100)}%).`,
      level !== "high" && "Hãy xem lại số tiền trước khi lưu.",
      !matched && `${draft.suggestedAccount ? `Không thấy ví nào tên "${draft.suggestedAccount}"` : "Chưa rõ trả bằng ví nào"}, tạm chọn ${account?.name}.`,
    ]
      .filter(Boolean)
      .join(" "),
  };
}

export const SmallAction = ({ icon, children, onClick }: { icon: ReactNode; children: ReactNode; onClick: () => void }) => (
  <button type="button" onClick={onClick} className="press flex min-h-16 flex-col items-center justify-center gap-1.5 rounded-[16px] bg-raised px-1 text-[13px] font-medium [&>svg]:size-5 [&>svg]:text-accent">
    {icon}
    {children}
  </button>
);

export function Working({ label, onCancel }: { label: string; onCancel: () => void }) {
  return (
    <div className="flex items-center gap-3">
      <p role="status" className="flex flex-1 items-center gap-3 font-medium">
        <span aria-hidden className="size-5 animate-spin rounded-full border-2 border-line border-t-accent" />
        {label}
      </p>
      <Button kind="soft" onClick={onCancel}>
        Hủy
      </Button>
    </div>
  );
}

export function ZoomedImage({ url, rotation }: { url: string; rotation: Rotation }) {
  const [big, setBig] = useState(false);
  return (
    <div className="min-h-0 flex-1 overflow-auto overscroll-contain px-4 pb-[calc(16px+env(safe-area-inset-bottom))]">
      <button type="button" aria-label={big ? "Thu nhỏ" : "Phóng to gấp đôi"} onClick={() => setBig(!big)} className={`mx-auto grid place-items-center ${big ? "w-[200%]" : "w-full"}`}>
        <img src={url} alt="Ảnh hóa đơn" className="w-full" style={{ transform: `rotate(${rotation}deg)` }} />
      </button>
    </div>
  );
}
