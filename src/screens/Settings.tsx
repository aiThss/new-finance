import { DatabaseBackup, FileSpreadsheet, HardDriveDownload, Upload } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { hasProxy } from "@/ai/client";
import { repo } from "@/db/repo";
import { BackupError, MAX_BACKUP_BYTES, parseBackup, RESTORE_PHRASE, toCsv, type Backup } from "@/domain/backup";
import { dayKey, dayOf, formatDay, timeOf } from "@/domain/dates";
import type { Settings as AppSettings } from "@/domain/schema";
import { isNative, saveTextFile } from "@/lib/platform";
import { UpdateCard } from "@/update/UpdateCard";
import { togglePrivacy, useData } from "@/ui/data";
import { CAUSES } from "../../shared/ai-errors.mjs";
import { notify, notifyError, notifyInfo } from "@/ui/notify";
import { useOnline } from "@/ui/online";
import { confirm, openSheet, SheetBody, SheetFooter, useSheet } from "@/ui/overlays";
import { Button, Choices, Notice, Screen, Section, TextField } from "@/ui/parts";
import { GeminiKeyField, SecretField } from "@/ui/SecretField";
import { Toggle } from "@/ui/Toggle";

const save = (patch: Partial<AppSettings>) => repo.updateSettings(patch).catch(notifyError);

export function Settings() {
  const { settings } = useData();
  const online = useOnline();
  return (
    <Screen title="Cài đặt" back="/them">
      <div className="grid gap-6 min-[900px]:grid-cols-2 min-[900px]:items-start">
        <Section title="Hiển thị">
          <div className="panel flex flex-col gap-5 p-5">
            <Choices
              wrap
              legend="Giao diện"
              value={settings.theme}
              onChange={(theme) => save({ theme: theme as AppSettings["theme"] })}
              options={[
                { value: "light", label: "Sáng" },
                { value: "dark", label: "Tối" },
                { value: "system", label: "Theo thiết bị" },
              ]}
            />
            <Choices
              wrap
              legend="Tuần bắt đầu từ"
              value={settings.firstDay}
              onChange={(firstDay) => save({ firstDay: firstDay as AppSettings["firstDay"] })}
              options={[
                { value: "monday", label: "Thứ hai" },
                { value: "sunday", label: "Chủ nhật" },
              ]}
            />
            <Toggle label="Ẩn số tiền" description="Che mọi số tiền trên tất cả màn hình." checked={settings.privacy} onChange={() => togglePrivacy(settings).catch(notifyError)} />
          </div>
        </Section>

        <Section title="Sao lưu và khôi phục">
          <DataPanel />
        </Section>

        <Section title="Trợ lý AI">
          <AiPanel />
        </Section>

        <Section title="Phiên bản">
          <UpdateCard />
          <p role="status" className="flex items-center gap-2 px-1 text-[14px] text-muted">
            <span aria-hidden className={`size-2.5 rounded-full ${online ? "bg-income" : "bg-warn"}`} />
            {online ? "Đang có mạng" : "Đang ngoại tuyến. Mọi việc ghi chép vẫn chạy bình thường."}
          </p>
        </Section>
      </div>
    </Screen>
  );
}

/* ---------------------------------- Dữ liệu ---------------------------------- */

function DataPanel() {
  const { transactions, accounts, categories } = useData();
  const input = useRef<HTMLInputElement>(null);
  const [persisted, setPersisted] = useState<boolean>();
  useEffect(() => {
    if (!isNative) navigator.storage?.persisted?.().then(setPersisted, () => {});
  }, []);

  async function exportJson() {
    const ok = await confirm({ title: "Tệp sao lưu không được mã hóa", description: "Ai mở được tệp đều đọc được toàn bộ thu chi của bạn. Hãy cất ở nơi riêng tư.", action: "Xuất tệp" });
    if (!ok) return;
    try {
      const backup = await repo.exportAll();
      if (await saveTextFile(`tui-nho-${dayKey()}.json`, "application/json", JSON.stringify(backup))) notify("Đã xuất bản sao lưu");
    } catch (error) {
      notifyError(error);
    }
  }
  async function exportCsv() {
    try {
      if (await saveTextFile(`tui-nho-${dayKey()}.csv`, "text/csv", toCsv(transactions, accounts, categories))) notify("Đã xuất bảng tính", { description: `${transactions.length.toLocaleString("vi-VN")} giao dịch` });
    } catch (error) {
      notifyError(error);
    }
  }
  async function pick(file?: File) {
    if (!file) return;
    try {
      if (file.size > MAX_BACKUP_BYTES) throw new BackupError("Tệp vượt quá 30 MB.");
      const backup = parseBackup(await file.text());
      openSheet("Khôi phục dữ liệu", <RestoreSheet backup={backup} />, { form: true });
    } catch (error) {
      notifyError(error);
    }
  }
  async function persist() {
    const granted = (await navigator.storage?.persist?.()) ?? false;
    setPersisted(granted);
    if (granted) notify("Trình duyệt sẽ giữ dữ liệu lâu dài");
    else notifyInfo("Trình duyệt chưa đồng ý", { description: "Hãy cài Túi Nhỏ ra màn hình chính, hoặc sao lưu thường xuyên." });
  }
  return (
    <div className="panel flex flex-col gap-2.5 p-5">
      <p className="mb-1.5 text-[14px] text-muted">Dữ liệu chỉ nằm trên máy này. Gỡ ứng dụng hoặc xóa dữ liệu trình duyệt là mất, nên hãy sao lưu thỉnh thoảng.</p>
      <Button icon={<HardDriveDownload />} onClick={exportJson}>
        Xuất bản sao lưu
      </Button>
      <Button kind="soft" icon={<Upload />} onClick={() => input.current?.click()}>
        Khôi phục từ tệp
      </Button>
      <Button kind="soft" icon={<FileSpreadsheet />} onClick={exportCsv}>
        Xuất CSV cho Excel
      </Button>
      {!isNative && persisted !== undefined && (
        <Button kind="soft" icon={<DatabaseBackup />} disabled={persisted} onClick={persist}>
          {persisted ? "Dữ liệu đã được giữ lâu dài" : "Giữ dữ liệu lâu dài"}
        </Button>
      )}
      <input ref={input} type="file" accept=".json,application/json" hidden aria-label="Tệp sao lưu" onChange={(e) => (void pick(e.target.files?.[0]), (e.target.value = ""))} />
    </div>
  );
}

function RestoreSheet({ backup }: { backup: Backup }) {
  const { close } = useSheet();
  const [phrase, setPhrase] = useState("");
  const [busy, setBusy] = useState(false);
  const matches = phrase.normalize("NFC") === RESTORE_PHRASE;
  async function restore() {
    setBusy(true);
    try {
      await repo.replaceAll(backup);
      notify("Đã khôi phục dữ liệu", { description: `${backup.transactions.length.toLocaleString("vi-VN")} giao dịch` });
      close();
    } catch (error) {
      notifyError(error, "Không khôi phục được. Dữ liệu hiện tại vẫn còn nguyên.");
      setBusy(false);
    }
  }
  const exported = new Date(backup.exportedAt);
  return (
    <>
      <SheetBody>
        <p className="text-muted">
          Bản sao lưu lúc {timeOf(backup.exportedAt)}, {formatDay(Number.isNaN(+exported) ? dayKey() : dayOf(backup.exportedAt))} có:
        </p>
        <dl className="grid grid-cols-2 gap-3">
          {(
            [
              ["Tài khoản", backup.accounts.length],
              ["Giao dịch", backup.transactions.length],
              ["Danh mục", backup.categories.length],
              ["Ngân sách", backup.budgets.length],
              ["Lịch định kỳ", backup.recurring.length],
              ["Khoản nợ", backup.debts.length],
            ] as const
          ).map(([label, count]) => (
            <div key={label} className="flex items-baseline justify-between gap-2 rounded-[14px] bg-raised px-3.5 py-2.5">
              <dt className="text-[14px] text-muted">{label}</dt>
              <dd className="num font-semibold">{count.toLocaleString("vi-VN")}</dd>
            </div>
          ))}
        </dl>
        <Notice tone="danger">Toàn bộ dữ liệu đang có trên máy sẽ bị thay bằng bản này và không lấy lại được. Nên xuất bản sao lưu hiện tại trước.</Notice>
        <TextField label={`Gõ ${RESTORE_PHRASE} để xác nhận`} value={phrase} onChange={setPhrase} autoCapitalize="characters" spellCheck={false} placeholder={RESTORE_PHRASE} />
      </SheetBody>
      <SheetFooter>
        <Button kind="soft" className="flex-1" onClick={close}>
          Hủy
        </Button>
        <Button kind="danger" className="flex-1" disabled={!matches || busy} onClick={restore}>
          Thay thế
        </Button>
      </SheetFooter>
    </>
  );
}

/* ------------------------------------ AI ------------------------------------ */

function AiPanel() {
  const { settings } = useData();
  return (
    <div className="panel flex flex-col gap-5 p-5">
      <Toggle
        label="Dùng Trợ lý AI"
        description={settings.aiEnabled && !settings.aiConsent ? "Mở Trợ lý AI để xem và đồng ý trước khi dùng." : "Ghi giao dịch bằng câu nói hoặc ảnh. Tắt thì không gửi gì ra ngoài."}
        checked={settings.aiEnabled}
        onChange={(aiEnabled) => save({ aiEnabled, ...(!aiEnabled && { aiConsent: false }) })}
      />
      {settings.aiEnabled && (
        <>
          <GeminiKeyField />
          {hasProxy && <SecretField name="accessToken" label="Mã truy cập máy chủ AI" hint="Chỉ cần khi máy chủ riêng của bạn yêu cầu." />}
          <AiCauses />
        </>
      )}
    </div>
  );
}

/** Cùng bảng nguyên nhân mà lời báo lỗi dùng, nên không lệch nhau. */
const AiCauses = () => (
  <details className="text-[14px]">
    <summary className="flex min-h-11 items-center font-medium">AI báo lỗi? Các nguyên nhân thường gặp</summary>
    <dl className="flex flex-col gap-3 border-t border-line pt-3">
      {Object.entries(CAUSES).map(([kind, cause]) => (
        <div key={kind}>
          <dt className="font-medium">
            {cause.title} <span className="font-normal text-muted">({cause.code})</span>
          </dt>
          <dd className="text-muted">{cause.fix}</dd>
        </div>
      ))}
    </dl>
  </details>
);
