import { Archive, ArchiveRestore, ArrowUp, Plus, WalletMinimal } from "lucide-react";
import { useState } from "react";
import { ZodError } from "zod";
import { GlassTabs } from "@/components/liquid-glass";
import { repo } from "@/db/repo";
import { totalBalance } from "@/domain/balance";
import { parseMoney, type MoneyError } from "@/domain/money";
import { accountTypeLabels, accountTypes, fieldErrors, type Account, type AccountType } from "@/domain/schema";
import { useData } from "@/ui/data";
import { AccountTile } from "@/ui/icons";
import { emptyMoney, MoneyField, moneyText } from "@/ui/MoneyField";
import { notify, notifyError } from "@/ui/notify";
import { openSheet, SheetBody, SheetFooter, useDirty, useSheet } from "@/ui/overlays";
import { Button, Choices, EmptyState, IconButton, Money, Screen, TextField } from "@/ui/parts";
import { RowGroup } from "./TransactionRow";

export const openAccountForm = (edit?: Account) => openSheet(edit ? "Sửa tài khoản" : "Tài khoản mới", <AccountForm edit={edit} />, { form: true });

export function Accounts() {
  const { ready, accounts, balances } = useData();
  const [view, setView] = useState<"active" | "archived">("active");
  const list = accounts.filter((a) => a.archived === (view === "archived"));

  return (
    <Screen title="Tài khoản" back="/them" actions={<IconButton icon={Plus} label="Thêm tài khoản" onClick={() => openAccountForm()} />}>
      <GlassTabs
        aria-label="Nhóm tài khoản"
        size="lg"
        className="flex w-full *:flex-1 min-[720px]:w-90"
        value={view}
        onValueChange={setView}
        options={[
          { value: "active", label: "Đang dùng" },
          { value: "archived", label: "Đã lưu trữ" },
        ]}
      />
      {list.length > 0 && (
        <p className="flex items-baseline justify-between gap-3 px-1">
          <span className="text-muted">Tổng {list.length} tài khoản</span>
          <Money value={totalBalance(list, balances)} className="text-[20px] font-bold" />
        </p>
      )}
      {list.length > 0 ? (
        <RowGroup>
          {list.map((a, i) => (
            <div key={a.id} className="flex items-center gap-1 pr-2">
              <button type="button" onClick={() => openAccountForm(a)} className="flex min-w-0 flex-1 items-center gap-3 px-4 py-3.5 text-left transition-colors active:bg-raised">
                <AccountTile type={a.type} />
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="truncate font-medium">{a.name}</span>
                  <span className="text-[13px] text-muted">{accountTypeLabels[a.type]}</span>
                </span>
                <Money value={balances.get(a.id) ?? 0} tone={(balances.get(a.id) ?? 0) < 0 ? "expense" : "none"} className="font-semibold" />
              </button>
              <button
                type="button"
                aria-label={`Đưa ${a.name} lên trên`}
                disabled={i === 0}
                onClick={() => repo.moveAccountUp(a.id).catch(notifyError)}
                className="press grid size-11 shrink-0 place-items-center rounded-full text-muted disabled:invisible"
              >
                <ArrowUp className="size-5" />
              </button>
            </div>
          ))}
        </RowGroup>
      ) : (
        ready && (
          <EmptyState
            icon={view === "active" ? WalletMinimal : Archive}
            title={view === "active" ? "Chưa có tài khoản nào" : "Chưa lưu trữ tài khoản nào"}
            action={view === "active" && <Button onClick={() => openAccountForm()}>Tạo tài khoản</Button>}
          >
            {view === "active" ? "Thêm ví cùng số dư hiện có để bắt đầu ghi." : "Ví không dùng nữa có thể cất vào đây, lịch sử vẫn giữ nguyên."}
          </EmptyState>
        )
      )}
    </Screen>
  );
}

function AccountForm({ edit }: { edit?: Account }) {
  const { balances } = useData();
  const { close } = useSheet();
  const [initial] = useState(() => ({
    name: edit?.name ?? "",
    type: (edit?.type ?? "cash") as AccountType,
    balance: edit ? moneyText(balances.get(edit.id) ?? 0) : emptyMoney,
  }));
  const [form, setForm] = useState(initial);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const set = (patch: Partial<typeof form>) => {
    setForm((f) => ({ ...f, ...patch }));
    setErrors({});
  };
  useDirty(JSON.stringify(form) !== JSON.stringify(initial));

  async function save() {
    let balance = 0;
    try {
      if (form.balance.text) balance = parseMoney(form.balance.text);
      else if (edit) return setErrors({ balance: "Nhập số dư hiện tại." });
    } catch (e) {
      return setErrors({ balance: (e as MoneyError).message });
    }
    setBusy(true);
    try {
      const saved = await repo.saveAccount({ id: edit?.id, name: form.name, type: form.type, balance });
      notify(edit ? "Đã lưu tài khoản" : "Đã tạo tài khoản", { description: saved.name });
      close();
    } catch (error) {
      if (error instanceof ZodError) {
        const { openingBalanceMinor, ...rest } = fieldErrors(error);
        setErrors({ ...rest, ...(openingBalanceMinor && { balance: openingBalanceMinor }) });
      } else notifyError(error);
    } finally {
      setBusy(false);
    }
  }
  async function toggleArchive() {
    try {
      await repo.archiveAccount(edit!.id, !edit!.archived);
      notify(edit!.archived ? "Đã đưa về Đang dùng" : "Đã lưu trữ tài khoản", {
        description: edit!.name,
        action: { label: "Hoàn tác", run: () => repo.archiveAccount(edit!.id, edit!.archived).catch(notifyError) },
      });
      close();
    } catch (error) {
      notifyError(error);
    }
  }

  return (
    <>
      <SheetBody>
        <TextField label="Tên tài khoản" value={form.name} onChange={(name) => set({ name })} error={errors.name} placeholder="Ví dụ: Tiền mặt, Vietcombank" maxLength={80} />
        <Choices legend="Loại" wrap value={form.type} onChange={(type) => set({ type: type as AccountType })} options={accountTypes.map((value) => ({ value, label: accountTypeLabels[value] }))} />
        <MoneyField
          signed
          label={edit ? "Số dư hiện tại mong muốn" : "Số dư hiện có"}
          value={form.balance}
          onChange={(balance) => set({ balance })}
          error={errors.balance}
          hint={edit ? "Sửa để khớp thực tế. Các giao dịch đã ghi được giữ nguyên." : form.type === "credit" ? "Đang nợ thẻ thì nhập số âm." : undefined}
        />
        {edit && (
          <Button kind="soft" className="w-full" icon={edit.archived ? <ArchiveRestore /> : <Archive />} onClick={toggleArchive}>
            {edit.archived ? "Dùng lại tài khoản" : "Lưu trữ tài khoản"}
          </Button>
        )}
      </SheetBody>
      <SheetFooter>
        <Button className="flex-1" disabled={busy} onClick={save}>
          {edit ? "Lưu thay đổi" : "Tạo tài khoản"}
        </Button>
      </SheetFooter>
    </>
  );
}
