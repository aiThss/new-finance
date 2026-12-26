import { lazy, Suspense, useEffect, useEffectEvent, useRef, type ComponentType } from "react";
import { createPortal } from "react-dom";
import { GlassToaster } from "@/components/liquid-glass/glass-toast";
import { openAccountForm } from "./screens/Accounts";
import { Home } from "./screens/Home";
import { More } from "./screens/More";
import { openScan } from "./screens/Scan";
import { openTransactionForm } from "./screens/TransactionForm";
import { Transactions, Trash } from "./screens/Transactions";
import { takeSharedImage, useSharedImage } from "./share/incoming";
import { AiBubble } from "./ui/AiBubble";
import { DataProvider, useData } from "./ui/data";
import { Dock } from "./ui/Dock";
import { ErrorBoundary } from "./ui/ErrorBoundary";
import { notifyInfo } from "./ui/notify";
import { ConfirmHost, SheetHost } from "./ui/overlays";
import { navigate, usePath, type Path } from "./ui/router";
import { usePwaUpdate } from "./update/pwa";
import { UpdatePrompt } from "./update/UpdateCard";

/** Màn ít mở hơn được tải sau, rồi nạp sẵn lúc rảnh để chạm là có ngay. */
const loaders = {
  accounts: () => import("./screens/Accounts").then((m) => ({ default: m.Accounts })),
  categories: () => import("./screens/Categories").then((m) => ({ default: m.Categories })),
  budgets: () => import("./screens/Budgets").then((m) => ({ default: m.Budgets })),
  recurring: () => import("./screens/Recurring").then((m) => ({ default: m.Recurring })),
  debts: () => import("./screens/Debts").then((m) => ({ default: m.Debts })),
  reports: () => import("./screens/Reports").then((m) => ({ default: m.Reports })),
  assistant: () => import("./screens/Assistant").then((m) => ({ default: m.Assistant })),
  settings: () => import("./screens/Settings").then((m) => ({ default: m.Settings })),
};
const routes: Record<Path, ComponentType> = {
  "/": Home,
  "/giao-dich": Transactions,
  "/thung-rac": Trash,
  "/them": More,
  "/bao-cao": lazy(loaders.reports),
  "/tai-khoan": lazy(loaders.accounts),
  "/danh-muc": lazy(loaders.categories),
  "/ngan-sach": lazy(loaders.budgets),
  "/dinh-ky": lazy(loaders.recurring),
  "/tra-no": lazy(loaders.debts),
  "/tro-ly": lazy(loaders.assistant),
  "/cai-dat": lazy(loaders.settings),
};

function Shell() {
  const path = usePath();
  const { ready, activeAccounts } = useData();
  const Current = routes[path] ?? Home;
  usePwaUpdate();

  const withAccount = (open: () => void) => {
    if (activeAccounts.length) return open();
    notifyInfo("Tạo ví trước đã", { description: "Mỗi khoản thu chi cần nằm trong một ví." });
    openAccountForm();
  };
  const add = (type?: "expense" | "income") => withAccount(() => openTransactionForm({ preset: type && { type } }));

  const scan = (image?: File) => openScan((preset) => openTransactionForm({ preset }), image);

  // Ảnh chia sẻ từ app khác: mở Quét ngay. Chưa có ví thì ảnh vẫn chờ, tạo ví xong là mở tiếp.
  const shared = useSharedImage();
  const hasAccount = activeAccounts.length > 0;
  const openShared = useEffectEvent(() => withAccount(() => scan(takeSharedImage() ?? undefined)));
  useEffect(() => {
    if (ready && shared) openShared();
  }, [ready, shared, hasAccount]);

  // Lối tắt ?add=expense|income: mở form đúng một lần rồi dọn địa chỉ.
  const linked = useRef(false);
  useEffect(() => {
    if (!ready || linked.current) return;
    linked.current = true;
    const type = new URLSearchParams(location.search).get("add");
    if (!type) return;
    history.replaceState(null, "", `${location.pathname}${location.hash}`);
    if (type === "expense" || type === "income") add(type);
  });

  useEffect(() => {
    if (!(path in routes)) navigate("/", { replace: true });
  }, [path]);
  useEffect(() => {
    const load = () => Object.values(loaders).forEach((l) => void l().catch(() => {}));
    const timer = setTimeout(load, 1500);
    return () => clearTimeout(timer);
  }, []);

  return (
    <>
      <Suspense fallback={<div className="min-h-dvh" />}>
        <Current key={path} />
      </Suspense>
      <AiBubble />
      <Dock onAdd={() => add()} onScan={() => withAccount(scan)} />
      <SheetHost />
    </>
  );
}

export function App() {
  return (
    <ErrorBoundary>
      <DataProvider>
        <Shell />
      </DataProvider>
      {createPortal(
        <>
          <ConfirmHost />
          <UpdatePrompt />
          {/* gather={false}: thông báo hiện ra mà trang đứng yên, không có sóng lan. */}
          <GlassToaster gather={false} side="top" align="center" maxVisible={3} aria-label="Thông báo" labels={{ less: "Thu gọn", clear: "Xóa hết" }} />
        </>,
        document.body,
      )}
    </ErrorBoundary>
  );
}
