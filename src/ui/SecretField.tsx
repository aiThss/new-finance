import { useState, type ReactNode } from "react";
import { testPersonalKey, type ModelCheck } from "@/ai/client";
import { removeSecret, saveSecret, secretProblem, useSavedKeys, type SecretName } from "@/ai/keys";
import { isNative } from "@/lib/platform";
import { notify, notifyError } from "./notify";
import { confirm } from "./overlays";
import { Button, TextField } from "./parts";

export const GeminiKeyField = () => (
  <SecretField
    name="geminiKey"
    label="Key Gemini của bạn"
    hint={`Tạo key ở aistudio.google.com/apikey. ${isNative ? "Mã hóa trong Android Keystore, không nằm trong bản sao lưu." : "Bản web chỉ giữ key tới khi tải lại trang."}`}
    extra={<TestKey />}
  />
);

export function SecretField({ name, label, hint, extra }: { name: SecretName; label: string; hint: string; extra?: ReactNode }) {
  const saved = useSavedKeys()[name];
  const [value, setValue] = useState("");
  const [error, setError] = useState<string>();
  async function store() {
    const problem = secretProblem(value.trim());
    if (problem) return setError(problem);
    try {
      await saveSecret(name, value.trim());
      setValue("");
      notify("Đã lưu", { description: label });
    } catch (e) {
      notifyError(e, "Không lưu được. Thử lại.");
    }
  }
  async function drop() {
    if (!(await confirm({ title: `Xóa ${label.toLocaleLowerCase("vi").replace("gemini", "Gemini").replace(" ai", " AI")}?`, description: "Muốn dùng lại bạn phải dán lại từ đầu.", action: "Xóa" }))) return;
    removeSecret(name).then(() => notify("Đã xóa", { description: label }), notifyError);
  }
  if (saved) {
    return (
      <div className="flex flex-col gap-2.5">
        <p className="font-medium">{label}</p>
        <p className="num -mt-1.5 text-[14px] text-muted">Đã lưu ••••••••</p>
        <div className="flex flex-wrap gap-2.5">
          {extra}
          <Button kind="soft" className="flex-1" onClick={drop}>
            Xóa
          </Button>
        </div>
      </div>
    );
  }
  return (
    <form
      className="flex flex-col gap-2.5"
      onSubmit={(e) => {
        e.preventDefault();
        void store();
      }}
    >
      <TextField label={label} type="password" autoComplete="off" spellCheck={false} value={value} error={error} hint={hint} onChange={(v) => (setValue(v), setError(undefined))} />
      <Button kind="soft" type="submit" disabled={!value.trim()}>
        Lưu
      </Button>
    </form>
  );
}

/** Gọi thử từng model bằng key đã lưu. Kết quả xuống dòng riêng, dưới hai nút. */
function TestKey() {
  const [busy, setBusy] = useState(false);
  const [checks, setChecks] = useState<ModelCheck[]>([]);
  return (
    <>
      <Button
        kind="soft"
        className="flex-1"
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          setChecks([]);
          try {
            setChecks(await testPersonalKey());
          } catch (error) {
            notifyError(error);
          } finally {
            setBusy(false);
          }
        }}
      >
        {busy ? "Đang thử" : "Thử key"}
      </Button>
      {checks.length ? (
        <ul role="status" className="order-last flex basis-full flex-col gap-2.5 text-[14px]">
          {checks.map((c) => (
            <li key={c.model} className="rounded-[14px] bg-raised px-3.5 py-2.5 break-words select-text">
              <p className={`font-medium ${c.ok ? "text-income" : "text-danger"}`}>
                {c.model}: {c.ok ? "dùng được" : "lỗi"}
              </p>
              {!c.ok && <p>{c.message}</p>}
              {c.detail && <p className="mt-1 text-[12.5px] whitespace-pre-line text-muted">{c.detail}</p>}
            </li>
          ))}
        </ul>
      ) : (
        <p className="order-last basis-full text-[13px] text-muted">Thử key gửi một câu rất ngắn tới từng model, có tính vào hạn mức.</p>
      )}
    </>
  );
}
