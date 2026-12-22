import { Camera, ClipboardPaste, ImageUp, KeyRound, Maximize2, RotateCw, ScanLine, Send, ShieldCheck, Sparkles, Trash2, WalletMinimal, WifiOff } from "lucide-react";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { GlassTabs } from "@/components/liquid-glass";
import { Checkbox } from "@/components/liquid-glass/controls/Checkbox";
import { AiCancelled, askInsights, canUseAi, parseReceipt, parseTransaction } from "@/ai/client";
import { entryContext, insightsSummary } from "@/ai/context";
import { IMAGE_TYPES, imageProblem, prepareImage, type Rotation } from "@/ai/image";
import { useSavedKeys } from "@/ai/keys";
import { confidenceLabels, confidenceLevel, matchByName } from "@/ai/match";
import { repo } from "@/db/repo";
import { dayOf, formatDay, formatMonth, timeOf, toLocalIso } from "@/domain/dates";
import { transactionTypeLabels } from "@/domain/schema";
import { haptic } from "@/lib/platform";
import type { AiDraft } from "../../shared/ai-contract.mjs";
import { useData } from "@/ui/data";
import { CategoryTile } from "@/ui/icons";
import { notify, notifyError, notifyInfo } from "@/ui/notify";
import { useOnline } from "@/ui/online";
import { openSheet } from "@/ui/overlays";
import { Button, EmptyState, Field, Money, Notice, Screen, Section, TextField } from "@/ui/parts";
import { navigate } from "@/ui/router";
import { openAccountForm } from "./Accounts";
import { openTransactionForm, trashWithUndo } from "./TransactionForm";

const ENTRY_SAMPLES = ["Trưa nay ăn phở 55k trả MoMo", "Hôm qua đổ xăng 80k tiền mặt", "Nhận lương 18 triệu vào Vietcombank", "Cà phê với bạn 1tr2 tối thứ bảy"];
const QUESTION_SAMPLES = ["Tháng này tôi chi nhiều nhất vào đâu?", "So với tháng trước tôi tiêu thế nào?", "Ngân sách nào sắp hết?"];

export function Assistant() {
  const { ready, settings } = useData();
  const online = useOnline();
  useSavedKeys();
  const [mode, setMode] = useState<"entry" | "insights">("entry");
  if (!ready) return <Screen title="Trợ lý AI" back="/them">{null}</Screen>;
  if (!settings.aiEnabled || !settings.aiConsent) {
    return (
      <Screen title="Trợ lý AI" back="/them">
        <Consent />
      </Screen>
    );
  }
  return (
    <Screen title="Trợ lý AI" back="/them">
      {!online && (
        <Notice tone="warn" icon={WifiOff}>
          Bạn đang ngoại tuyến nên chưa dùng được AI. Ghi chép thủ công vẫn chạy bình thường.
        </Notice>
      )}
      {!canUseAi() && (
        <Notice
          tone="warn"
          icon={KeyRound}
          action={
            <button type="button" className="press -my-2 min-h-11 shrink-0 px-1 font-semibold underline underline-offset-4" onClick={() => navigate("/cai-dat")}>
              Thêm key
            </button>
          }
        >
          Cần key Gemini của bạn để bắt đầu.
        </Notice>
      )}
      <GlassTabs
        aria-label="Chế độ"
        size="lg"
        className="flex w-full *:flex-1 min-[720px]:w-100"
        value={mode}
        onValueChange={setMode}
        options={[
          { value: "entry", label: "Ghi nhanh" },
          { value: "insights", label: "Hỏi về chi tiêu" },
        ]}
      />
      {/* Giữ cả hai chế độ để đổi qua lại không mất nội dung đang gõ. */}
      <div hidden={mode !== "entry"}>
        <Entry online={online} active={mode === "entry"} />
      </div>
      <div hidden={mode !== "insights"}>
        <Insights online={online} />
      </div>
    </Screen>
  );
}

function Consent() {
  const [agreed, setAgreed] = useState(false);
  return (
    <div className="panel flex flex-col gap-5 p-6 min-[720px]:max-w-[560px]">
      <span aria-hidden className="tile !size-14 !rounded-[20px] [&>svg]:!size-7">
        <Sparkles />
      </span>
      <div className="flex flex-col gap-2">
        <h2 className="text-[20px] font-bold">Gõ một câu, có ngay bản nháp</h2>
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
      <Checkbox size="md" color="#0b8f6f" label="Tôi đồng ý gửi những nội dung trên khi dùng AI" checked={agreed} onChange={setAgreed} />
      <Button disabled={!agreed} onClick={() => repo.updateSettings({ aiEnabled: true, aiConsent: true }).catch(notifyError)}>
        Bật Trợ lý AI
      </Button>
    </div>
  );
}

/** Một yêu cầu AI đang chạy: có nút hủy, tự hủy khi rời màn hình. */
function useAiTask() {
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
        if (!(error instanceof AiCancelled)) notifyError(error);
      } finally {
        if (controller.current === mine) setBusy(false);
      }
    },
  };
}

/* -------------------------------- Ghi nhanh -------------------------------- */

type Picture = { file: File; url: string; rotation: Rotation };

function Entry({ online, active }: { online: boolean; active: boolean }) {
  const { accounts, activeAccounts, categories } = useData();
  const [text, setText] = useState("");
  const [hint, setHint] = useState("");
  const [picture, setPicture] = useState<Picture | null>(null);
  const [draft, setDraft] = useState<AiDraft | null>(null);
  const [over, setOver] = useState(false);
  const task = useAiTask();
  const camera = useRef<HTMLInputElement>(null);
  const picker = useRef<HTMLInputElement>(null);

  const show = (file: File | null | undefined) => {
    if (!file) return;
    const problem = imageProblem(file);
    if (problem) return notifyError(problem);
    setPicture({ file, url: URL.createObjectURL(file), rotation: 0 });
    setDraft(null);
  };
  const url = picture?.url;
  useEffect(() => (url ? () => URL.revokeObjectURL(url) : undefined), [url]);

  // Ctrl+V ở bất kỳ đâu trên màn này đều nhận ảnh.
  useEffect(() => {
    if (!active) return;
    const onPaste = (e: ClipboardEvent) => {
      const file = [...(e.clipboardData?.files ?? [])].find((f) => f.type.startsWith("image/"));
      if (!file) return;
      e.preventDefault();
      show(file);
    };
    document.addEventListener("paste", onPaste);
    return () => document.removeEventListener("paste", onPaste);
  }, [active]);

  async function pasteImage() {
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
  const reset = () => {
    setPicture(null);
    setDraft(null);
    setHint("");
    setText("");
  };
  const analyse = () =>
    task.run(async (signal) => {
      const context = entryContext(accounts, categories);
      const result = picture
        ? await parseReceipt({ ...(await prepareImage(picture.file, picture.rotation)), ...(hint.trim() && { hint: hint.trim() }), context }, signal)
        : await parseTransaction({ text: text.trim(), context }, signal);
      haptic("success");
      setDraft(result);
    });

  if (!activeAccounts.length) {
    return (
      <EmptyState icon={WalletMinimal} title="Tạo ví trước đã" action={<Button onClick={() => openAccountForm()}>Tạo tài khoản</Button>}>
        AI cần biết ghi khoản này vào ví nào.
      </EmptyState>
    );
  }
  if (draft) return <DraftCard draft={draft} onDone={reset} onRetry={() => (setDraft(null), setPicture(null))} />;

  const ready = picture ? true : Boolean(text.trim());
  return (
    <div
      className="flex flex-col gap-5"
      onDragOver={(e) => (e.preventDefault(), setOver(true))}
      onDragLeave={(e) => !e.currentTarget.contains(e.relatedTarget as Node) && setOver(false)}
      onDrop={(e) => (e.preventDefault(), setOver(false), show(e.dataTransfer.files[0]))}
    >
      <input ref={camera} type="file" accept="image/*" capture="environment" hidden onChange={(e) => (show(e.target.files?.[0]), (e.target.value = ""))} />
      <input ref={picker} type="file" accept={IMAGE_TYPES.join(",")} hidden onChange={(e) => (show(e.target.files?.[0]), (e.target.value = ""))} />

      {picture ? (
        <>
          <div className="panel flex flex-col gap-3 p-4">
            <button type="button" aria-label="Phóng to ảnh" onClick={() => openSheet("Ảnh hóa đơn", <ZoomedImage url={picture.url} rotation={picture.rotation} />)} className="relative grid h-72 place-items-center overflow-hidden rounded-[16px] bg-raised">
              <img src={picture.url} alt="Ảnh sẽ gửi để đọc" className="max-h-full max-w-full object-contain transition-transform duration-300" style={{ transform: `rotate(${picture.rotation}deg)`, ...(picture.rotation % 180 && { maxWidth: "18rem", maxHeight: "min(100vw - 72px, 40rem)", scale: "0.8" }) }} />
              <span aria-hidden className="absolute right-3 bottom-3 grid size-9 place-items-center rounded-full bg-surface text-ink">
                <Maximize2 className="size-4" />
              </span>
            </button>
            <div className="grid grid-cols-3 gap-2">
              <SmallAction icon={<RotateCw />} onClick={() => setPicture({ ...picture, rotation: ((picture.rotation + 90) % 360) as Rotation })}>
                Xoay
              </SmallAction>
              <SmallAction icon={<ImageUp />} onClick={() => picker.current?.click()}>
                Đổi ảnh
              </SmallAction>
              <SmallAction icon={<Trash2 />} onClick={() => setPicture(null)}>
                Bỏ ảnh
              </SmallAction>
            </div>
          </div>
          <TextField label="Nói thêm cho AI" optional value={hint} onChange={setHint} maxLength={500} placeholder="Ví dụ: chia đôi hóa đơn này" />
        </>
      ) : (
        <>
          <Field label="Kể lại khoản vừa tiêu">
            {(a11y) => <textarea {...a11y} className="control min-h-28 resize-y" rows={3} maxLength={2000} value={text} placeholder={ENTRY_SAMPLES[0]} onChange={(e) => setText(e.target.value)} />}
          </Field>
          <div className="snap-row -mt-2" role="group" aria-label="Câu mẫu">
            {ENTRY_SAMPLES.map((s) => (
              <Chip key={s} onClick={() => setText(s)}>
                {s}
              </Chip>
            ))}
          </div>
          <div className={`flex flex-col gap-3 rounded-[22px] border-2 border-dashed p-4 transition-colors ${over ? "border-accent bg-accent-soft" : "border-edge/60"}`}>
            <p className="text-[14px] text-muted">
              Hoặc đọc từ ảnh hóa đơn, màn hình chuyển khoản.
              <span className="hidden pointer-fine:inline"> Kéo thả ảnh vào đây cũng được.</span>
            </p>
            <div className="grid grid-cols-3 gap-2">
              <SmallAction icon={<Camera />} onClick={() => camera.current?.click()}>
                Chụp ảnh
              </SmallAction>
              <SmallAction icon={<ImageUp />} onClick={() => picker.current?.click()}>
                Chọn ảnh
              </SmallAction>
              <SmallAction icon={<ClipboardPaste />} onClick={pasteImage}>
                Dán ảnh
              </SmallAction>
            </div>
          </div>
        </>
      )}
      {task.busy ? (
        <Working label={picture ? "Đang đọc ảnh" : "Đang đọc câu của bạn"} onCancel={task.cancel} />
      ) : (
        <Button icon={picture ? <ScanLine /> : <Sparkles />} disabled={!ready || !online || !canUseAi()} onClick={analyse}>
          Tạo bản nháp
        </Button>
      )}
    </div>
  );
}

const Chip = ({ children, onClick }: { children: ReactNode; onClick: () => void }) => (
  <button type="button" onClick={onClick} className="press min-h-11 shrink-0 rounded-full border border-line bg-surface px-4 text-[14px]">
    {children}
  </button>
);
const SmallAction = ({ icon, children, onClick }: { icon: ReactNode; children: ReactNode; onClick: () => void }) => (
  <button type="button" onClick={onClick} className="press flex min-h-16 flex-col items-center justify-center gap-1.5 rounded-[16px] bg-raised px-1 text-[13px] font-medium [&>svg]:size-5 [&>svg]:text-accent">
    {icon}
    {children}
  </button>
);

function Working({ label, onCancel }: { label: string; onCancel: () => void }) {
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

function ZoomedImage({ url, rotation }: { url: string; rotation: Rotation }) {
  const [big, setBig] = useState(false);
  return (
    <div className="min-h-0 flex-1 overflow-auto overscroll-contain px-4 pb-[calc(16px+env(safe-area-inset-bottom))]">
      <button type="button" aria-label={big ? "Thu nhỏ" : "Phóng to gấp đôi"} onClick={() => setBig(!big)} className={`mx-auto grid place-items-center ${big ? "w-[200%]" : "w-full"}`}>
        <img src={url} alt="Ảnh hóa đơn" className="w-full" style={{ transform: `rotate(${rotation}deg)` }} />
      </button>
    </div>
  );
}

function DraftCard({ draft, onDone, onRetry }: { draft: AiDraft; onDone: () => void; onRetry: () => void }) {
  const { activeAccounts, categories, settings } = useData();
  const [busy, setBusy] = useState(false);
  const matched = matchByName(draft.suggestedAccount, activeAccounts);
  const account = matched ?? activeAccounts.find((a) => a.id === settings.lastAccountId) ?? activeAccounts[0];
  const category = matchByName(draft.suggestedCategory, categories.filter((c) => c.type === draft.type && !c.archived));
  const level = confidenceLevel(draft.confidence);
  const occurredAt = toLocalIso(draft.occurredAt);
  const values = {
    type: draft.type,
    amountMinor: draft.amountMinor,
    title: draft.title,
    accountId: account?.id,
    categoryId: category?.id,
    merchant: draft.merchant?.trim() || undefined,
    note: draft.note?.trim() || undefined,
    occurredAt,
  };
  async function saveNow() {
    setBusy(true);
    try {
      const saved = await repo.saveTransaction({ ...values, accountId: account!.id });
      haptic("success");
      notify("Đã ghi giao dịch", { description: `${saved.title}, vào ${account!.name}`, action: { label: "Hoàn tác", run: () => trashWithUndo(saved).catch(() => {}) } });
      onDone();
    } catch (error) {
      notifyError(error);
      setBusy(false);
    }
  }
  return (
    <section aria-label="Bản nháp" className="flex flex-col gap-4 min-[720px]:max-w-[560px]">
      <div className="panel flex flex-col gap-4 p-5">
        <div className="flex items-center gap-3">
          <CategoryTile category={category} />
          <div className="min-w-0 flex-1">
            <p className="truncate text-[17px] font-semibold">{draft.title}</p>
            <p className="text-[14px] text-muted">Bản nháp, chưa lưu vào sổ</p>
          </div>
        </div>
        <Money value={draft.type === "expense" ? -draft.amountMinor : draft.amountMinor} sign tone={draft.type} className="text-[30px] leading-tight font-bold" />
        <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2.5 border-t border-line pt-4 text-[14px]">
          {(
            [
              ["Loại", transactionTypeLabels[draft.type]],
              ["Tài khoản", account?.name],
              ["Danh mục", category?.name ?? "Chưa chọn"],
              ["Thời gian", `${timeOf(occurredAt)}, ${formatDay(dayOf(occurredAt))}`],
              ["Nơi giao dịch", values.merchant],
              ["Ghi chú", values.note],
            ] as const
          ).map(
            ([label, value]) =>
              value && (
                <div key={label} className="contents">
                  <dt className="text-muted">{label}</dt>
                  <dd className="min-w-0 text-right font-medium break-words">{value}</dd>
                </div>
              ),
          )}
        </dl>
        <Notice tone={level === "high" ? "info" : "warn"}>
          <span className="font-semibold">
            {confidenceLabels[level]} ({Math.round(draft.confidence * 100)}%).
          </span>
          {level !== "high" && " Hãy xem lại số tiền trước khi lưu."}
          {!matched && ` ${draft.suggestedAccount ? `Không thấy ví nào tên "${draft.suggestedAccount}"` : "Chưa rõ trả bằng ví nào"}, tạm chọn ${account?.name}.`}
        </Notice>
      </div>
      <Button onClick={() => openTransactionForm({ preset: values, onSaved: onDone })}>Kiểm tra & chỉnh sửa trước khi lưu</Button>
      <div className="grid grid-cols-2 gap-2.5">
        <Button kind="soft" className="!px-3" disabled={busy} onClick={saveNow}>
          Lưu ngay
        </Button>
        <Button kind="soft" className="!px-3" onClick={onRetry}>
          Quét/nhập lại
        </Button>
      </div>
    </section>
  );
}

/* --------------------------------- Hỏi đáp --------------------------------- */

function Insights({ online }: { online: boolean }) {
  const { today, transactions, categories, budgets } = useData();
  const [question, setQuestion] = useState("");
  const [answer, setAnswer] = useState<{ question: string; text: string } | null>(null);
  const task = useAiTask();
  const summary = useMemo(() => insightsSummary({ transactions, categories, budgets }, today.slice(0, 7)), [transactions, categories, budgets, today]);
  const ask = () =>
    task.run(async (signal) => {
      const asked = question.trim();
      setAnswer({ question: asked, text: await askInsights({ question: asked, summary }, signal) });
      setQuestion("");
    });
  return (
    <div className="flex flex-col gap-5">
      {answer && (
        <Section title={answer.question}>
          <p className="panel p-5 leading-relaxed whitespace-pre-wrap" aria-live="polite">
            {answer.text}
          </p>
        </Section>
      )}
      <Field label={`Hỏi về ${formatMonth(summary.month).toLocaleLowerCase("vi")}`}>
        {(a11y) => <textarea {...a11y} className="control min-h-24 resize-y" rows={3} maxLength={1000} value={question} placeholder={QUESTION_SAMPLES[0]} onChange={(e) => setQuestion(e.target.value)} />}
      </Field>
      <div className="snap-row -mt-2" role="group" aria-label="Câu hỏi mẫu">
        {QUESTION_SAMPLES.map((s) => (
          <Chip key={s} onClick={() => setQuestion(s)}>
            {s}
          </Chip>
        ))}
      </div>
      <details className="panel group px-5 py-1">
        <summary className="flex min-h-12 list-none items-center justify-between gap-3 font-medium [&::-webkit-details-marker]:hidden">
          Xem dữ liệu sẽ gửi
          <span className="text-[14px] font-normal text-muted">Chỉ các tổng, không có giao dịch</span>
        </summary>
        <dl className="flex flex-col gap-2 border-t border-line py-4 text-[14px]">
          <Line label="Thu tháng này" value={summary.current.income} />
          <Line label="Chi tháng này" value={summary.current.expense} />
          <Line label="Ròng tháng này" value={summary.current.net} />
          <Line label="Thu tháng trước" value={summary.previous.income} />
          <Line label="Chi tháng trước" value={summary.previous.expense} />
          <Line label="Ròng tháng trước" value={summary.previous.net} />
          {summary.categories.map((c, i) => (
            <Line key={`c${i}`} label={`Danh mục ${c.name}`} value={c.amount} />
          ))}
          {summary.budgets.map((b, i) => (
            <div key={`b${i}`} className="contents">
              <Line label={`Ngân sách ${b.name}, đã chi`} value={b.spent} />
              <Line label={`Ngân sách ${b.name}, còn lại`} value={b.remaining} />
            </div>
          ))}
        </dl>
      </details>
      {task.busy ? (
        <Working label="Đang xem số liệu" onCancel={task.cancel} />
      ) : (
        <Button icon={<Send />} disabled={!question.trim() || !online || !canUseAi()} onClick={ask}>
          Gửi câu hỏi
        </Button>
      )}
    </div>
  );
}
const Line = ({ label, value }: { label: string; value: number }) => (
  <div className="flex justify-between gap-4">
    <dt className="min-w-0 truncate text-muted">{label}</dt>
    <dd>
      <Money value={value} className="font-medium" />
    </dd>
  </div>
);
