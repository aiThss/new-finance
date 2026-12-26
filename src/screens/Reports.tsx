import { ChartColumn, ChevronDown } from "lucide-react";
import { useDeferredValue, useMemo, useState } from "react";
import { cashFlow } from "@/domain/balance";
import { formatDay } from "@/domain/dates";
import { balanceHistory, inPeriod, MAX_DAY, MIN_DAY, monthlyFlow, periodProblem, presetPeriod, reportMonths, spendingByCategory, topMerchants, type ReportPreset } from "@/domain/reports";
import { accountTypeLabels } from "@/domain/schema";
import { BalanceChart, FlowChart, RankBars } from "@/ui/charts";
import { useData } from "@/ui/data";
import { AccountTile, CategoryTile } from "@/ui/icons";
import { Choices, EmptyState, Money, Notice, Screen, Section, SelectField, TextField, type SelectOption } from "@/ui/parts";

const presets: { value: ReportPreset; label: string }[] = [
  { value: "this-month", label: "Tháng này" },
  { value: "last-month", label: "Tháng trước" },
  { value: "3-months", label: "3 tháng" },
  { value: "6-months", label: "6 tháng" },
  { value: "this-year", label: "Năm nay" },
  { value: "custom", label: "Tùy chọn" },
];

export function Reports() {
  const { ready, today, transactions, accounts, balances, categoryById } = useData();
  const [preset, setPreset] = useState<ReportPreset>("this-month");
  const [custom, setCustom] = useState(() => presetPeriod("this-month", today));
  const [accountId, setAccountId] = useState("");
  const accountOptions = useMemo<SelectOption[]>(
    () => [
      { value: "", label: "Tất cả, gồm ví đã lưu trữ", dividerAfter: true },
      ...accounts.map((a) => ({
        value: a.id,
        label: a.name,
        description: `${accountTypeLabels[a.type]}${a.archived ? " · lưu trữ" : ""}`,
        icon: <AccountTile type={a.type} className="!size-8 !rounded-[10px] [&>svg]:!size-4" />,
        trailing: <Money value={balances.get(a.id) ?? 0} />,
      })),
    ],
    [accounts, balances],
  );
  const problem = preset === "custom" ? periodProblem(custom.from, custom.to) : null;
  const choice = useDeferredValue(preset);
  const period = useMemo(() => (choice === "custom" ? custom : presetPeriod(choice, today)), [choice, custom, today]);

  const report = useMemo(() => {
    if (periodProblem(period.from, period.to)) return null;
    const items = inPeriod(transactions, period);
    const { months, truncated } = reportMonths(period, today, items);
    return { totals: cashFlow(items), months, truncated, flow: monthlyFlow(items, months), categories: spendingByCategory(items), merchants: topMerchants(items) };
  }, [transactions, period, today]);
  const history = useMemo(() => (report ? balanceHistory(accounts, transactions, report.months, accountId || undefined) : []), [report, accounts, transactions, accountId]);
  const hasFlow = report && (report.totals.income > 0 || report.totals.expense > 0);

  return (
    <Screen title="Báo cáo">
      <Choices
        legend="Khoảng thời gian"
        hideLegend
        value={preset}
        options={presets}
        onChange={(next) => {
          // Mở Tùy chọn với đúng kỳ đang xem, để chỉ cần chỉnh lại hai đầu.
          if (next === "custom" && preset !== "custom") setCustom(presetPeriod(preset, today));
          setPreset(next as ReportPreset);
        }}
      />
      {preset === "custom" ? (
        <div className="flex flex-col gap-2">
          <div className="flex gap-3">
            <TextField label="Từ ngày" type="date" min={MIN_DAY} max={MAX_DAY} value={custom.from} onChange={(from) => setCustom((c) => ({ ...c, from }))} aria-invalid={problem ? true : undefined} />
            <TextField label="Đến ngày" type="date" min={MIN_DAY} max={MAX_DAY} value={custom.to} onChange={(to) => setCustom((c) => ({ ...c, to }))} aria-invalid={problem ? true : undefined} />
          </div>
          {problem && (
            <p role="alert" className="text-[13px] text-danger">
              {problem}
            </p>
          )}
        </div>
      ) : (
        <p className="num -mt-2 px-1 text-[14px] text-muted">
          {formatDay(period.from)} đến {formatDay(period.to)}
        </p>
      )}

      {report && (
        <>
          <section aria-label="Tổng kỳ" className="panel grid grid-cols-2 gap-x-4 gap-y-4 p-5">
            <div className="min-w-0">
              <p className="text-[14px] text-muted">Thu nhập</p>
              <Money value={report.totals.income} tone="income" className="text-[clamp(16px,4.9vw,20px)] font-semibold" />
            </div>
            <div className="min-w-0">
              <p className="text-[14px] text-muted">Chi tiêu</p>
              <Money value={report.totals.expense} tone="expense" className="text-[clamp(16px,4.9vw,20px)] font-semibold" />
            </div>
            <div className="col-span-2 flex items-baseline justify-between gap-3 border-t border-line pt-4">
              <span className="text-muted">Dòng tiền ròng</span>
              <Money value={report.totals.net} sign tone="auto" className="text-[17px] font-bold" />
            </div>
          </section>

          {ready && !hasFlow && (
            <EmptyState icon={ChartColumn} title="Chưa có thu chi trong kỳ này">
              Chọn khoảng thời gian khác, hoặc ghi thêm giao dịch rồi quay lại.
            </EmptyState>
          )}

          <div className="grid gap-6 min-[900px]:grid-cols-2 min-[900px]:items-start">
            {hasFlow && (
              <Section title="Nhịp thu chi">
                <div className="panel flex flex-col gap-3 p-5">
                  <FlowChart data={report.flow} />
                  {report.truncated && <Notice>Biểu đồ hiện 24 tháng gần nhất. Tổng ở trên vẫn tính cả kỳ.</Notice>}
                  <details className="group border-t border-line pt-1">
                    <summary className="flex min-h-11 list-none items-center justify-between font-medium text-accent [&::-webkit-details-marker]:hidden">
                      Bảng số liệu
                      <ChevronDown aria-hidden className="size-5 transition-transform group-open:rotate-180" />
                    </summary>
                    <div className="overflow-x-auto">
                      <table className="w-full text-right text-[13px]">
                        <thead className="text-muted">
                          <tr>
                            <th scope="col" className="py-2 pr-3 text-left font-medium">
                              Tháng
                            </th>
                            {["Thu", "Chi", "Ròng"].map((h) => (
                              <th key={h} scope="col" className="py-2 pl-3 font-medium">
                                {h}
                              </th>
                            ))}
                          </tr>
                        </thead>
                        <tbody>
                          {report.flow.toReversed().map((m) => (
                            <tr key={m.month} className="border-t border-line">
                              <th scope="row" className="num py-2 pr-3 text-left font-medium">
                                {m.month.slice(5)}/{m.month.slice(0, 4)}
                              </th>
                              {[m.income, m.expense, m.net].map((v, i) => (
                                <td key={i} className="py-2 pl-3">
                                  <Money value={v} />
                                </td>
                              ))}
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </details>
                </div>
              </Section>
            )}

            {accounts.length > 0 && (
              <Section title="Lịch sử số dư">
                <div className="panel flex flex-col gap-4 p-5">
                  <SelectField label="Tài khoản" value={accountId} onChange={setAccountId} options={accountOptions} />
                  {history.length > 0 && <BalanceChart data={history} />}
                </div>
              </Section>
            )}

            {report.categories.length > 0 && (
              <Section title="Chi theo danh mục">
                <RankBars
                  items={report.categories.map((s) => {
                    const category = categoryById.get(s.key);
                    return { ...s, name: category?.name ?? "Chưa chọn danh mục", icon: <CategoryTile category={category} /> };
                  })}
                />
              </Section>
            )}
            {report.merchants.length > 0 && (
              <Section title="Nơi chi nhiều nhất">
                <RankBars items={report.merchants.map((s) => ({ ...s, name: s.key }))} />
              </Section>
            )}
          </div>
        </>
      )}
    </Screen>
  );
}

