import { ImageUp, Maximize2, ScanLine, Sparkles } from "lucide-react";
import { useState } from "react";
import { canUseAi, parseBatch } from "@/ai/client";
import { entryContext } from "@/ai/context";
import { prepareImage } from "@/ai/image";
import type { Confidence } from "@/ai/match";
import { repo, type TransactionDraft } from "@/db/repo";
import { dayOf, formatDay, timeOf } from "@/domain/dates";
import { haptic } from "@/lib/platform";
import { useData } from "@/ui/data";
import { notify, notifyError } from "@/ui/notify";
import { openSheet } from "@/ui/overlays";
import { Button, Field, Money, Notice } from "@/ui/parts";
import { AiProblem, fillFromDraft, NeedAccount, PicturePreview, problemOf, useAiTask, usePicture, Working, ZoomedImage, type Problem } from "./assistant-parts";
import { openTransactionForm, type TransactionPreset } from "./TransactionForm";

/** Một khoản đang chờ soát. `picked`: sẽ được lưu. */
type Row = { key: string; picked: boolean; level: Confidence; draft: TransactionDraft };

/** Một ảnh nhiều giao dịch: AI đọc ra cả loạt, người dùng soát từng khoản rồi lưu một lần. */
export function AssistantBatch({ online, active }: { online: boolean; active: boolean }) {
  const { accounts, activeAccounts, categories, settings, accountById } = useData();
  const [hint, setHint] = useState("");
  const [rows, setRows] = useState<Row[] | null>(null);
  const [skipped, setSkipped] = useState(0);
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState<Problem | null>(null);
  const task = useAiTask((error) => setProblem(problemOf(error)));
  // Đang soát thì không nhận ảnh dán vào, kẻo mất những gì vừa sửa.
  const { picture, setPicture, show, sources, inputs, pick } = usePicture(active && !rows, () => setProblem(null));

  if (!activeAccounts.length) return <NeedAccount />;

  const reset = () => {
    setRows(null);
    setPicture(null);
    setHint("");
    setProblem(null);
  };

  const read = () =>
    task.run(async (signal) => {
      setProblem(null);
      const image = await prepareImage(picture!.file, picture!.rotation);
      const result = await parseBatch({ ...image, ...(hint.trim() && { hint: hint.trim() }), context: entryContext(accounts, categories) }, signal);
      haptic("success");
      setSkipped(result.skipped);
      setRows(
        result.drafts.map((draft) => {
          const { values, level } = fillFromDraft(draft, { activeAccounts, categories, settings });
          return { key: crypto.randomUUID(), picked: true, level, draft: values };
        }),
      );
    });

  const patch = (key: string, next: Partial<Row>) => setRows((all) => all && all.map((row) => (row.key === key ? { ...row, ...next } : row)));

  const edit = ({ key, draft }: Row) => {
    const { type, amountMinor, accountId, fromAccountId, toAccountId, categoryId, title, merchant, note, occurredAt } = draft;
    openTransactionForm({
      preset: { type: type as TransactionPreset["type"], amountMinor, accountId: accountId ?? fromAccountId, toAccountId, categoryId, title, merchant, note, occurredAt },
      onApply: (next) => patch(key, { draft: next, level: "high", picked: true }),
    });
  };

  if (!rows) {
    return (
      <div className="flex flex-col gap-5" onDragOver={(e) => e.preventDefault()} onDrop={(e) => (e.preventDefault(), show(e.dataTransfer.files[0]))}>
        {inputs}
        {picture ? (
          <div className="panel flex flex-col gap-3 p-4">
            <PicturePreview picture={picture} alt="Ảnh sẽ gửi để đọc" />
            <Button kind="soft" icon={<ImageUp />} onClick={pick}>
              Đổi ảnh
            </Button>
          </div>
        ) : (
          <div className="flex flex-col gap-3 rounded-[22px] border-2 border-dashed border-edge/60 p-4">
            <p className="text-[14px] text-muted">Chọn một ảnh có nhiều giao dịch, ví dụ lịch sử giao dịch trong app ngân hàng.</p>
            {sources}
          </div>
        )}
        <Field label="Kể cho AI từng khoản là gì" optional>
          {(a11y) => (
            <textarea
              {...a11y}
              className="control min-h-28 resize-y"
              rows={3}
              maxLength={2000}
              value={hint}
              placeholder="Ví dụ: 2 khoản trừ là ăn trưa và đổ xăng. 3 khoản cộng là lương, Minh trả nợ và tiền bán tai nghe."
              onChange={(e) => setHint(e.target.value)}
            />
          )}
        </Field>
        {problem && <AiProblem problem={problem} />}
        {task.busy ? (
          <Working label="Đang đọc các giao dịch" onCancel={task.cancel} />
        ) : (
          <Button icon={<ScanLine />} disabled={!picture || !online || !canUseAi()} onClick={read}>
            Đọc các giao dịch
          </Button>
        )}
      </div>
    );
  }

  const picked = rows.filter((row) => row.picked);
  // Đếm theo loại để đối chiếu ngay với ảnh: "2 trừ, 3 cộng".
  const totals = (["expense", "income", "transfer"] as const).map((type) => {
    const same = picked.filter((row) => row.draft.type === type);
    return { type, count: same.length, sum: same.reduce((all, row) => all + row.draft.amountMinor, 0) };
  });
  const labels = { expense: "khoản chi", income: "khoản thu", transfer: "khoản chuyển ví" };

  async function save() {
    setSaving(true);
    try {
      const saved = await repo.saveTransactions(picked.map((row) => row.draft));
      haptic("success");
      notify(`Đã ghi ${saved.length} giao dịch`, {
        action: { label: "Hoàn tác", run: () => Promise.all(saved.map((t) => repo.trashTransaction(t.id))).catch(notifyError) },
      });
      reset();
    } catch (error) {
      notifyError(error);
    } finally {
      setSaving(false);
    }
  }

  return (
    <section aria-label="Các khoản AI đọc được" className="flex flex-col gap-4 min-[720px]:max-w-[560px]">
      <dl className="panel flex flex-col gap-2 p-5">
        {totals
          .filter((t) => t.count)
          .map((t) => (
            <div key={t.type} className="flex items-baseline justify-between gap-3">
              <dt className="font-medium">
                {t.count} {labels[t.type]}
              </dt>
              <dd>
                <Money value={t.type === "expense" ? -t.sum : t.sum} sign tone={t.type} className="text-[18px] font-bold" />
              </dd>
            </div>
          ))}
        {!picked.length && <p className="text-muted">Chưa chọn khoản nào.</p>}
      </dl>

      {skipped > 0 && <Notice tone="warn">AI bỏ qua {skipped} dòng vì thiếu số tiền hoặc dữ liệu. Đối chiếu lại với ảnh.</Notice>}
      {picture && (
        <Button kind="soft" icon={<Maximize2 />} onClick={() => openSheet("Ảnh đã đọc", <ZoomedImage url={picture.url} rotation={picture.rotation} />)}>
          Xem lại ảnh
        </Button>
      )}

      <ul className="flex flex-col gap-2.5">
        {rows.map((row) => {
          const { type, amountMinor, title, occurredAt } = row.draft;
          const category = categories.find((c) => c.id === row.draft.categoryId);
          const account = accountById.get(row.draft.accountId ?? row.draft.fromAccountId ?? "");
          return (
            <li key={row.key} className={`panel flex items-center gap-1 py-2 pr-4 pl-2 ${row.picked ? "" : "opacity-60"}`}>
              <label className="grid size-11 shrink-0 place-items-center">
                <input type="checkbox" aria-label={`Lưu khoản ${title}`} className="size-5 accent-accent" checked={row.picked} onChange={(e) => patch(row.key, { picked: e.target.checked })} />
              </label>
              <button type="button" onClick={() => edit(row)} className="press flex min-h-14 min-w-0 flex-1 items-center gap-3 text-left">
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-semibold">{title}</span>
                  <span className="block text-[13px] text-muted">
                    {category?.name ?? "Chưa chọn danh mục"} · {account?.name} · {timeOf(occurredAt)}, {formatDay(dayOf(occurredAt))}
                  </span>
                  {row.level !== "high" && <span className="block text-[13px] text-warn">Nên xem lại</span>}
                </span>
                <Money value={type === "expense" ? -amountMinor : amountMinor} sign tone={type === "adjustment" ? "auto" : type} className="shrink-0 font-semibold" />
              </button>
            </li>
          );
        })}
      </ul>
      <p className="px-1 text-[13px] text-muted">Chạm vào một khoản để sửa. Bỏ dấu chọn khoản không muốn lưu.</p>

      <Button icon={<Sparkles />} disabled={!picked.length || saving} onClick={save}>
        {`Lưu ${picked.length} khoản`}
      </Button>
      <div className="grid grid-cols-2 gap-2.5">
        <Button kind="soft" className="!px-3" disabled={saving} onClick={() => setRows(null)}>
          Đọc lại
        </Button>
        <Button kind="soft" className="!px-3" disabled={saving} onClick={reset}>
          Bỏ cả loạt
        </Button>
      </div>
    </section>
  );
}
