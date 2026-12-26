import { CalendarClock, ChevronRight, CreditCard, Settings, Shapes, Sparkles, Target, Trash2, WalletMinimal, type LucideIcon } from "lucide-react";
import { useMemo } from "react";
import { debtsAttention } from "@/domain/debts";
import { formatMoney } from "@/domain/money";
import { isDue } from "@/domain/recurring";
import { useData } from "@/ui/data";
import { Screen } from "@/ui/parts";
import { navigate, type Path } from "@/ui/router";
import { RowGroup } from "./TransactionRow";

export function More() {
  const { activeAccounts, budgets, recurring, debts, transactions, trash, today, settings, masked } = useData();
  const due = recurring.filter((r) => isDue(r, today)).length;
  const debtInfo = useMemo(() => debtsAttention(debts, transactions, today), [debts, transactions, today]);
  const debtDetail = (() => {
    if (debtInfo.overdue.length) return `${debtInfo.overdue.length} khoản quá hạn`;
    if (debtInfo.needsStatement.length === 1) return `${debtInfo.needsStatement[0].debt.name} chờ chốt số`;
    if (debtInfo.needsStatement.length > 1) return `${debtInfo.needsStatement.length} khoản chờ chốt số`;
    if (debtInfo.dueSoon.length) return `${debtInfo.dueSoon.length} khoản sắp đến hạn`;
    if (debtInfo.totalRemainingMinor > 0) return masked ? `${debtInfo.active.length} khoản đang nợ` : `Còn nợ ${formatMoney(debtInfo.totalRemainingMinor)}`;
    if (debtInfo.active.length) return `${debtInfo.active.length} khoản đang theo dõi`;
    return "SPayLater, thẻ tín dụng, vay nợ";
  })();
  const groups: { icon: LucideIcon; hue: number; label: string; detail: string; to: Path; alert?: boolean }[][] = [
    [
      { icon: WalletMinimal, hue: 165, label: "Tài khoản", detail: `${activeAccounts.length} đang dùng`, to: "/tai-khoan" },
      { icon: Shapes, hue: 300, label: "Danh mục", detail: "Nhóm thu và chi", to: "/danh-muc" },
      { icon: Target, hue: 30, label: "Ngân sách", detail: budgets.length ? `${budgets.length} hạn mức` : "Đặt hạn mức tháng", to: "/ngan-sach" },
      { icon: CalendarClock, hue: 75, label: "Định kỳ", detail: due ? `${due} khoản đến hạn` : "Tiền nhà, lương, hóa đơn", to: "/dinh-ky", alert: due > 0 },
      { icon: CreditCard, hue: 40, label: "Trả nợ", detail: debtDetail, to: "/tra-no", alert: debtInfo.urgent.length > 0 },
    ],
    [{ icon: Sparkles, hue: 200, label: "Trợ lý AI", detail: settings.aiEnabled ? "Ghi bằng câu nói hoặc ảnh" : "Đang tắt", to: "/tro-ly" }],
    [
      { icon: Trash2, hue: 20, label: "Thùng rác", detail: trash.length ? `${trash.length} giao dịch` : "Trống", to: "/thung-rac" },
      { icon: Settings, hue: 230, label: "Cài đặt", detail: "Giao diện, sao lưu, cập nhật", to: "/cai-dat" },
    ],
  ];
  return (
    <Screen title="Thêm">
      <div className="grid gap-5 min-[900px]:grid-cols-2 min-[900px]:items-start">
        {groups.map((items) => (
          <RowGroup key={items[0].to}>
            {items.map((i) => (
              <button key={i.to} type="button" onClick={() => navigate(i.to)} className="flex w-full items-center gap-3.5 px-4 py-3.5 text-left transition-colors active:bg-raised">
                <span aria-hidden className="tile" style={{ "--h": i.hue } as React.CSSProperties}>
                  <i.icon />
                </span>
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="font-medium">{i.label}</span>
                  <span className={`text-[13px] ${i.alert ? "font-medium text-warn" : "text-muted"}`}>{i.detail}</span>
                </span>
                <ChevronRight aria-hidden className="size-5 text-muted" />
              </button>
            ))}
          </RowGroup>
        ))}
      </div>
    </Screen>
  );
}
