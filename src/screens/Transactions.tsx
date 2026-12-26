import { ChevronLeft, ChevronRight, Search, SearchX, SlidersHorizontal, Trash2, Undo2, X } from "lucide-react";
import { useDeferredValue, useMemo, useState } from "react";
import { repo } from "@/db/repo";
import { cashFlow } from "@/domain/balance";
import { formatDay, relativeDay } from "@/domain/dates";
import { accountTypeLabels, transactionTypeLabels, transactionTypes } from "@/domain/schema";
import { emptyFilters, filterTransactions, groupByDay, PAGE_SIZE, quickRange, type Filters, type QuickRange } from "@/domain/transactions";
import { useData } from "@/ui/data";
import { AccountTile, CategoryTile } from "@/ui/icons";
import { notify, notifyError } from "@/ui/notify";
import { openSheet, SheetBody, SheetFooter, useSheet } from "@/ui/overlays";
import { Button, Choices, EmptyState, IconButton, Money, Screen, SelectField, TextButton, TextField, type SelectOption } from "@/ui/parts";
import { navigate } from "@/ui/router";
import { openTransactionForm } from "./TransactionForm";
import { RowGroup, TransactionRow } from "./TransactionRow";

const RANGES: [QuickRange, string][] = [
  ["all", "Tất cả ngày"],
  ["today", "Hôm nay"],
  ["week", "Tuần này"],
  ["month", "Tháng này"],
];

export function Transactions() {
  const { ready, transactions, trash, today, settings, accountById, categoryById } = useData();
  const [filters, setFilters] = useState<Filters>(emptyFilters);
  const [page, setPage] = useState(0);
  const change = (patch: Partial<Filters>) => {
    setFilters((f) => ({ ...f, ...patch }));
    setPage(0);
  };
  const query = useDeferredValue(filters.query);
  const result = useMemo(() => filterTransactions(transactions, { ...filters, query }), [transactions, filters, query]);
  const flow = useMemo(() => cashFlow(result), [result]);
  const pages = Math.max(1, Math.ceil(result.length / PAGE_SIZE));
  const current = Math.min(page, pages - 1);
  const groups = useMemo(() => groupByDay(result.slice(current * PAGE_SIZE, (current + 1) * PAGE_SIZE)), [result, current]);

  const [range, rangeLabel] = RANGES.find(([key]) => {
    const r = quickRange(key, today, settings.firstDay);
    return r.from === filters.from && r.to === filters.to;
  }) ?? [undefined, `${filters.from ? formatDay(filters.from) : "…"} – ${filters.to ? formatDay(filters.to) : "…"}`];
  const applied = [
    filters.query.trim() && `"${filters.query.trim()}"`,
    filters.type !== "all" && transactionTypeLabels[filters.type],
    filters.accountId && accountById.get(filters.accountId)?.name,
    filters.categoryId && categoryById.get(filters.categoryId)?.name,
    range !== "all" && rangeLabel,
  ].filter(Boolean) as string[];
  const filtered = JSON.stringify(filters) !== JSON.stringify(emptyFilters);
  const turn = (to: number) => {
    setPage(to);
    window.scrollTo({ top: 0 });
  };

  return (
    <Screen title="Giao dịch" actions={<IconButton icon={Trash2} label={`Thùng rác${trash.length ? `, ${trash.length} mục` : ""}`} onClick={() => navigate("/thung-rac")} />}>
      <div className="flex flex-col gap-3">
        <div className="flex gap-2">
          <div className="relative flex-1">
            <Search aria-hidden className="pointer-events-none absolute top-1/2 left-4 size-5 -translate-y-1/2 text-muted" />
            <input type="search" aria-label="Tìm giao dịch" placeholder="Tìm nội dung, cửa hàng, ghi chú" className="control pl-12 [&::-webkit-search-cancel-button]:hidden" value={filters.query} enterKeyHint="search" onChange={(e) => change({ query: e.target.value })} />
            {filters.query && (
              <button type="button" aria-label="Xóa tìm kiếm" className="absolute top-1/2 right-1 grid size-11 -translate-y-1/2 place-items-center text-muted" onClick={() => change({ query: "" })}>
                <X className="size-4.5" />
              </button>
            )}
          </div>
          <IconButton icon={SlidersHorizontal} label="Bộ lọc" onClick={() => openSheet("Bộ lọc", <FilterSheet initial={filters} onApply={change} />)} />
        </div>
        <Choices legend="Khoảng ngày" hideLegend value={range ?? ""} onChange={(key) => change(quickRange(key as QuickRange, today, settings.firstDay))} options={RANGES.map(([value, label]) => ({ value, label }))} />
        {filtered && (
          <div className="flex items-center justify-between gap-3">
            <p className="min-w-0 truncate text-[14px] text-muted">Đang lọc: {applied.join(", ")}</p>
            <TextButton className="shrink-0" onClick={() => change(emptyFilters)}>
              Đặt lại
            </TextButton>
          </div>
        )}
      </div>

      <dl className="panel grid grid-cols-2 gap-x-4 gap-y-2.5 px-5 py-4 text-[14px] min-[480px]:grid-cols-[auto_1fr_1fr]" aria-live="polite">
        <div className="max-[479px]:col-span-2 max-[479px]:flex max-[479px]:justify-between">
          <dt className="text-muted">Số giao dịch</dt>
          <dd className="num font-semibold">{result.length.toLocaleString("vi-VN")}</dd>
        </div>
        <div className="min-w-0 min-[480px]:text-right">
          <dt className="text-muted">Tổng thu</dt>
          <dd className="font-semibold">
            <Money value={flow.income} tone="income" />
          </dd>
        </div>
        <div className="min-w-0 text-right">
          <dt className="text-muted">Tổng chi</dt>
          <dd className="font-semibold">
            <Money value={flow.expense} tone="expense" />
          </dd>
        </div>
      </dl>

      {groups.map(({ day, items }) => (
        <section key={day} className="flex flex-col gap-2">
          <h2 className="flex items-baseline gap-2 px-1 text-[15px] font-semibold">
            {relativeDay(day, today)} <span className="num text-[13px] font-normal text-muted">{formatDay(day)}</span>
          </h2>
          <RowGroup>
            {items.map((t) => (
              <TransactionRow key={t.id} t={t} />
            ))}
          </RowGroup>
        </section>
      ))}

      {ready && !result.length && (
        <EmptyState
          icon={SearchX}
          title={transactions.length ? "Không có giao dịch khớp" : "Chưa có giao dịch"}
          action={transactions.length ? <Button kind="soft" onClick={() => change(emptyFilters)}>Đặt lại bộ lọc</Button> : <Button onClick={() => openTransactionForm()}>Ghi giao dịch</Button>}
        >
          {transactions.length ? "Thử từ khóa ngắn hơn hoặc mở rộng khoảng ngày." : "Những khoản bạn ghi sẽ xếp theo ngày ở đây."}
        </EmptyState>
      )}

      {pages > 1 && (
        <nav aria-label="Phân trang" className="flex items-center justify-between">
          <IconButton icon={ChevronLeft} label="Trang trước" disabled={current === 0} onClick={() => turn(current - 1)} />
          <span className="num text-[14px] text-muted">
            Trang {current + 1} / {pages}
          </span>
          <IconButton icon={ChevronRight} label="Trang sau" disabled={current === pages - 1} onClick={() => turn(current + 1)} />
        </nav>
      )}
    </Screen>
  );
}

function FilterSheet({ initial, onApply }: { initial: Filters; onApply: (f: Filters) => void }) {
  const { accounts, categories, balances } = useData();
  const { close } = useSheet();
  const [f, set] = useState(initial);
  const patch = (next: Partial<Filters>) => set((old) => ({ ...old, ...next }));
  const wrongRange = Boolean(f.from && f.to && f.from > f.to);
  const usable = categories.filter((c) => f.type === "all" || c.type === f.type).toSorted((a, b) => a.name.localeCompare(b.name, "vi"));
  const smallTile = "!size-8 !rounded-[10px] [&>svg]:!size-4";
  const accountOptions: SelectOption[] = [
    { value: "", label: "Tất cả tài khoản", dividerAfter: true },
    ...accounts.map((a) => ({
      value: a.id,
      label: a.name,
      description: `${accountTypeLabels[a.type]}${a.archived ? " · lưu trữ" : ""}`,
      icon: <AccountTile type={a.type} className={smallTile} />,
      trailing: <Money value={balances.get(a.id) ?? 0} />,
    })),
  ];
  const categoryOptions: SelectOption[] = [
    { value: "", label: "Tất cả danh mục", dividerAfter: true },
    ...usable.map((c) => ({
      value: c.id,
      label: c.name,
      description: c.archived ? "Đã lưu trữ" : undefined,
      icon: <CategoryTile category={c} className={smallTile} />,
    })),
  ];
  return (
    <>
      <SheetBody>
        <Choices
          legend="Loại"
          wrap
          value={f.type}
          onChange={(type) => patch({ type: type as Filters["type"], categoryId: "" })}
          options={[{ value: "all", label: "Tất cả" }, ...transactionTypes.map((value) => ({ value, label: transactionTypeLabels[value] }))]}
        />
        <SelectField label="Tài khoản" value={f.accountId} onChange={(accountId) => patch({ accountId })} options={accountOptions} />
        <SelectField label="Danh mục" value={f.categoryId} onChange={(categoryId) => patch({ categoryId })} options={categoryOptions} disabled={!usable.length} />
        <div className="flex gap-3">
          <TextField type="date" label="Từ ngày" value={f.from} onChange={(from) => patch({ from })} />
          <TextField type="date" label="Đến ngày" value={f.to} onChange={(to) => patch({ to })} error={wrongRange ? "Phải sau từ ngày." : undefined} />
        </div>
      </SheetBody>
      <SheetFooter>
        <Button kind="soft" className="flex-1" onClick={() => (onApply(emptyFilters), close())}>
          Đặt lại
        </Button>
        <Button className="flex-1" disabled={wrongRange} onClick={() => (onApply(f), close())}>
          Áp dụng
        </Button>
      </SheetFooter>
    </>
  );
}

export function Trash() {
  const { ready, trash } = useData();
  const restore = async (id: string, title: string) => {
    try {
      await repo.restoreTransaction(id);
      notify("Đã khôi phục", { description: title });
    } catch (error) {
      notifyError(error);
    }
  };
  return (
    <Screen title="Thùng rác" back="/giao-dich">
      {trash.length > 0 ? (
        <>
          <p className="px-1 text-muted">Giao dịch ở đây không tính vào số dư, ngân sách hay báo cáo.</p>
          <RowGroup>
            {trash.map((t) => (
              <TransactionRow key={t.id} t={t} trailing={<IconButton icon={Undo2} size="md" className="!w-10 !bg-accent-soft !text-on-accent-soft" label={`Khôi phục ${t.title}`} onClick={() => restore(t.id, t.title)} />} />
            ))}
          </RowGroup>
        </>
      ) : (
        ready && (
          <EmptyState icon={Trash2} title="Thùng rác trống">
            Giao dịch bạn xóa sẽ nằm ở đây để khôi phục khi cần.
          </EmptyState>
        )
      )}
    </Screen>
  );
}
