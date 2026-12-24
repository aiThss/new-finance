import { RotateCw, ScanLine, WifiOff } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { canUseAi, parseReceipt } from "@/ai/client";
import { entryContext } from "@/ai/context";
import { prepareImage, type Rotation } from "@/ai/image";
import { useSavedKeys } from "@/ai/keys";
import { haptic } from "@/lib/platform";
import { useData } from "@/ui/data";
import { useOnline } from "@/ui/online";
import { openSheet, SheetBody, useSheet } from "@/ui/overlays";
import { Button, Notice, TextField } from "@/ui/parts";
import { GeminiKeyField } from "@/ui/SecretField";
import { AiProblem, Consent, fillFromDraft, PicturePreview, problemOf, useAiTask, usePicture, Working, type Picture, type Problem } from "./assistant-parts";
import type { TransactionPreset } from "./TransactionForm";

type ScanProps = { onFill: (preset: TransactionPreset) => void; image?: File };

/** Quét nhanh: chọn ảnh (hoặc đưa sẵn `image`) là đọc ngay, xong thì trả giá trị điền sẵn. Không tự lưu vào sổ. */
export function openScan(onFill: ScanProps["onFill"], image?: File) {
  openSheet("Quét hóa đơn", <Scan onFill={onFill} image={image} />);
}

function Scan(props: ScanProps) {
  const { settings } = useData();
  return <SheetBody>{settings.aiEnabled && settings.aiConsent ? <Reader {...props} /> : <Consent />}</SheetBody>;
}

function Reader({ onFill, image }: ScanProps) {
  const { accounts, activeAccounts, categories, settings } = useData();
  const { close } = useSheet();
  const online = useOnline();
  const hasKey = useSavedKeys().geminiKey;
  const [hint, setHint] = useState("");
  const [problem, setProblem] = useState<Problem | null>(null);
  const task = useAiTask((error) => setProblem(problemOf(error, "Không đọc được ảnh này. Thử lại.")));

  const read = ({ file, rotation }: Picture) =>
    task.run(async (signal) => {
      setProblem(null);
      const draft = await parseReceipt({ ...(await prepareImage(file, rotation)), ...(hint.trim() && { hint: hint.trim() }), context: entryContext(accounts, categories) }, signal);
      haptic("success");
      const { values, advice } = fillFromDraft(draft, { activeAccounts, categories, settings });
      close();
      onFill({ ...values, advice });
    });
  const usable = online && canUseAi();
  const { picture, setPicture, show, inputs, sources } = usePicture(true, (next) => {
    setProblem(null);
    if (usable) void read(next);
  });
  const given = useRef(image);
  useEffect(() => {
    show(given.current);
    given.current = undefined;
  });

  return (
    <div className="flex flex-col gap-5" onDragOver={(e) => e.preventDefault()} onDrop={(e) => (e.preventDefault(), show(e.dataTransfer.files[0]))}>
      {inputs}
      {!online && (
        <Notice tone="warn" icon={WifiOff}>
          Đang ngoại tuyến nên chưa đọc được ảnh. Bạn vẫn ghi tay được.
        </Notice>
      )}
      {picture ? (
        <PicturePreview picture={picture} alt="Ảnh đang đọc" />
      ) : (
        <p className="text-muted">Hóa đơn, biên lai hoặc ảnh chụp màn hình chuyển khoản. Chọn ảnh xong AI đọc ngay, bạn xem lại rồi mới lưu.</p>
      )}
      {problem && <AiProblem problem={problem} />}
      {!hasKey && (problem || !canUseAi()) && <GeminiKeyField />}
      {task.busy ? (
        <Working label="Đang đọc ảnh" onCancel={task.cancel} />
      ) : picture ? (
        <>
          <TextField label="Nói thêm cho AI" optional value={hint} onChange={setHint} maxLength={500} placeholder="Ví dụ: chỉ lấy phần của tôi, chia đôi" />
          <div className="flex gap-2.5">
            <Button kind="soft" className="flex-1 !px-3" icon={<RotateCw />} onClick={() => setPicture({ ...picture, rotation: ((picture.rotation + 90) % 360) as Rotation })}>
              Xoay
            </Button>
            <Button className="flex-1 !px-3" icon={<ScanLine />} disabled={!usable} onClick={() => read(picture)}>
              Đọc lại
            </Button>
          </div>
          {sources}
        </>
      ) : (
        sources
      )}
    </div>
  );
}
