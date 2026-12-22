import { timeOf } from "@/domain/dates";
import type { Transaction } from "@/domain/schema";
import { useData } from "@/ui/data";
import { SwipeRow } from "@/ui/gestures";
import { TransactionTile } from "@/ui/icons";
import { Money } from "@/ui/parts";
import { openTransactionForm, trashWithUndo } from "./TransactionForm";

export function TransactionRow({ t, trailing }: { t: Transaction; trailing?: React.ReactNode }) {
  const { accountById, categoryById } = useData();
  const category = t.categoryId ? categoryById.get(t.categoryId) : undefined;
  const name = (id?: string) => (id && accountById.get(id)?.name) || "Ví đã mất";
  const place = t.type === "transfer" ? `${name(t.fromAccountId)} → ${name(t.toAccountId)}` : name(t.accountId);
  const detail = [t.merchant ?? (category && category.name !== t.title ? category.name : null), place].filter(Boolean).join(" · ");
  const body = (
    <>
      <TransactionTile t={t} category={category} />
      <span className="flex min-w-0 flex-1 flex-col text-left">
        <span className="truncate font-medium">{t.title}</span>
        <span className="truncate text-[13px] text-muted">{detail}</span>
      </span>
      <span className="flex shrink-0 flex-col items-end">
        <Money
          value={t.type === "expense" ? -t.amountMinor : t.amountMinor}
          sign={t.type !== "transfer"}
          tone={t.type === "transfer" ? "transfer" : t.type === "adjustment" ? "auto" : t.type}
          className="font-semibold"
        />
        {!trailing && <span className="num text-[13px] text-muted">{timeOf(t.occurredAt)}</span>}
      </span>
    </>
  );
  const layout = "flex w-full items-center gap-3 px-4 py-3";
  if (trailing) {
    return (
      <div className={layout}>
        {body}
        {trailing}
      </div>
    );
  }
  return (
    <SwipeRow onDelete={() => trashWithUndo(t)}>
      <button type="button" className={`${layout} transition-colors active:bg-raised`} onClick={() => openTransactionForm({ edit: t })}>
        {body}
      </button>
    </SwipeRow>
  );
}

export function RowGroup({ children }: { children: React.ReactNode }) {
  return <div className="panel divide-y divide-line overflow-hidden">{children}</div>;
}
