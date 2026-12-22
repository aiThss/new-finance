import { ChevronLeft, ChevronRight } from "lucide-react";
import { addMonths, formatMonth, type MonthKey } from "@/domain/dates";
import { IconButton } from "./parts";

export function MonthStepper({ month, onChange, detail }: { month: MonthKey; onChange: (month: MonthKey) => void; detail?: string }) {
  return (
    <div className="flex items-center justify-between gap-3">
      <IconButton icon={ChevronLeft} label="Tháng trước" className="!bg-raised" onClick={() => onChange(addMonths(month, -1))} />
      <p aria-live="polite" className="flex flex-col items-center text-center">
        <span className="num text-[17px] font-semibold">{formatMonth(month)}</span>
        {detail && <span className="text-[13px] text-muted">{detail}</span>}
      </p>
      <IconButton icon={ChevronRight} label="Tháng sau" className="!bg-raised" onClick={() => onChange(addMonths(month, 1))} />
    </div>
  );
}
