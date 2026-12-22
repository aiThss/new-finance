import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from "react";
import { formatMonth, type MonthKey } from "@/domain/dates";
import { compactMoney } from "@/domain/money";
import type { MonthFlow, Share } from "@/domain/reports";
import { useMasked } from "./data";
import { Money } from "./parts";

const HEIGHT = 190;
const TOP = 10;
const BOTTOM = 26;
const GUTTER = 48;
const BASE = HEIGHT - BOTTOM;

/** Vạch chia tròn số bao trọn [min, max], luôn có vạch 0. */
export function niceTicks(min: number, max: number, count = 4): number[] {
  const low = Math.min(0, min);
  const high = Math.max(0, max);
  if (low === high) return [0];
  const rough = (high - low) / count;
  const power = 10 ** Math.floor(Math.log10(rough));
  const step = [1, 2, 5, 10].map((m) => m * power).find((s) => s >= rough)!;
  const ticks: number[] = [];
  for (let v = Math.floor(low / step) * step; v < high + step; v += step) ticks.push(v);
  return ticks;
}

/** Khung chung: đo bề rộng, lưới, nhãn tháng, và chọn tháng bằng chạm, rê chuột hoặc phím mũi tên. */
function MonthPlot({ months, label, valueText, ticks, selected, onSelect, children }: { months: MonthKey[]; label: string; valueText: string; ticks: number[]; selected: number; onSelect: (index: number) => void; children: (scale: { x: (i: number) => number; y: (v: number) => number; slot: number }) => ReactNode }) {
  const masked = useMasked();
  const box = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  useEffect(() => {
    const el = box.current!;
    const observer = new ResizeObserver(() => setWidth(el.clientWidth));
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const left = masked ? 4 : GUTTER;
  const slot = Math.max(1, (width - left) / months.length);
  const [low, high] = [ticks[0], ticks.at(-1)!];
  const x = (i: number) => left + slot * (i + 0.5);
  const y = (v: number) => (high === low ? BASE : TOP + ((high - v) / (high - low)) * (BASE - TOP));
  const every = Math.ceil(40 / slot);

  const pick = (e: PointerEvent) => {
    const at = Math.floor((e.clientX - box.current!.getBoundingClientRect().left - left) / slot);
    onSelect(Math.min(months.length - 1, Math.max(0, at)));
  };
  const onKey = (e: KeyboardEvent) => {
    const next = { ArrowLeft: selected - 1, ArrowRight: selected + 1, Home: 0, End: months.length - 1 }[e.key];
    if (next === undefined) return;
    e.preventDefault();
    onSelect(Math.min(months.length - 1, Math.max(0, next)));
  };
  return (
    <div
      ref={box}
      role="slider"
      tabIndex={0}
      aria-label={label}
      aria-valuemin={1}
      aria-valuemax={months.length}
      aria-valuenow={selected + 1}
      aria-valuetext={valueText}
      className="touch-pan-y rounded-xl select-none"
      style={{ height: HEIGHT }}
      onPointerDown={pick}
      onPointerMove={pick}
      onKeyDown={onKey}
    >
      {width > 0 && (
        <svg width={width} height={HEIGHT} aria-hidden className="block">
          <rect x={left + slot * selected} y={TOP} width={slot} height={BASE - TOP} rx={4} fill="var(--raised)" />
          {ticks.map((v) => (
            <g key={v}>
              <line x1={left} x2={width} y1={y(v)} y2={y(v)} stroke="var(--line)" strokeWidth={1} shapeRendering="crispEdges" />
              {!masked && (
                <text x={left - 8} y={y(v) + 4} textAnchor="end" fontSize={11.5} fill="var(--muted)" className="num">
                  {compactMoney(v)}
                </text>
              )}
            </g>
          ))}
          {children({ x, y, slot })}
          {months.map((m, i) =>
            (months.length - 1 - i) % every === 0 ? (
              <text key={m} x={x(i)} y={HEIGHT - 8} textAnchor="middle" fontSize={11.5} fontWeight={i === selected ? 600 : 400} fill={i === selected ? "var(--ink)" : "var(--muted)"}>
                T{Number(m.slice(5))}
              </text>
            ) : null,
          )}
        </svg>
      )}
    </div>
  );
}

/** Cột bo 4px ở đầu dữ liệu, vuông ở chân. */
function column(x: number, top: number, w: number, base: number) {
  const h = base - top;
  if (h <= 0) return "";
  const r = Math.min(4, w / 2, h);
  return `M${x},${base}V${top + r}Q${x},${top} ${x + r},${top}H${x + w - r}Q${x + w},${top} ${x + w},${top + r}V${base}Z`;
}

const Swatch = ({ color }: { color: string }) => <span aria-hidden className="size-2.5 shrink-0 rounded-[3px]" style={{ background: color }} />;

const useSelected = (length: number) => {
  const [index, setIndex] = useState<number | null>(null);
  return [index === null || index >= length ? length - 1 : index, setIndex] as const;
};

export function FlowChart({ data }: { data: MonthFlow[] }) {
  const masked = useMasked();
  const [selected, setSelected] = useSelected(data.length);
  const now = data[selected];
  const ticks = niceTicks(0, Math.max(...data.flatMap((d) => [d.income, d.expense])));
  return (
    <div className="flex flex-col gap-4">
      <div>
        <p className="font-semibold">{formatMonth(now.month)}</p>
        <dl className="mt-2 grid grid-cols-3 gap-2 max-[420px]:grid-cols-2">
          {(
            [
              ["Thu", now.income, "var(--series-income)"],
              ["Chi", now.expense, "var(--series-expense)"],
              ["Ròng", now.net, null],
            ] as const
          ).map(([name, value, color]) => (
            <div key={name} className="min-w-0">
              <dt className="flex items-center gap-1.5 text-[13px] text-muted">
                {color && <Swatch color={color} />}
                {name}
              </dt>
              <dd>
                <Money value={value} sign={!color} className="text-[15px] font-semibold" />
              </dd>
            </div>
          ))}
        </dl>
      </div>
      <MonthPlot
        months={data.map((d) => d.month)}
        label="Thu và chi theo tháng, dùng phím mũi tên để đổi tháng"
        valueText={masked ? formatMonth(now.month) : `${formatMonth(now.month)}: thu ${compactMoney(now.income)}, chi ${compactMoney(now.expense)}, ròng ${compactMoney(now.net)}`}
        ticks={ticks}
        selected={selected}
        onSelect={setSelected}
      >
        {({ x, y, slot }) => {
          const w = Math.max(2, Math.min(20, (slot * 0.72 - 2) / 2));
          return data.map((d, i) => (
            <g key={d.month}>
              <path d={column(x(i) - w - 1, y(d.income), w, y(0))} fill="var(--series-income)" />
              <path d={column(x(i) + 1, y(d.expense), w, y(0))} fill="var(--series-expense)" />
            </g>
          ));
        }}
      </MonthPlot>
    </div>
  );
}

export function BalanceChart({ data }: { data: { month: MonthKey; balance: number }[] }) {
  const masked = useMasked();
  const [selected, setSelected] = useSelected(data.length);
  const now = data[selected];
  const values = data.map((d) => d.balance);
  return (
    <div className="flex flex-col gap-4">
      <p>
        <span className="block text-[13px] text-muted">Cuối {formatMonth(now.month).toLocaleLowerCase("vi")}</span>
        <Money value={now.balance} className="text-[20px] font-bold" />
      </p>
      {data.length > 1 && (
        <MonthPlot
          months={data.map((d) => d.month)}
          label="Số dư cuối tháng, dùng phím mũi tên để đổi tháng"
          valueText={masked ? formatMonth(now.month) : `${formatMonth(now.month)}: ${compactMoney(now.balance)}`}
          ticks={niceTicks(Math.min(...values), Math.max(...values))}
          selected={selected}
          onSelect={setSelected}
        >
          {({ x, y }) => (
            <>
              <path
                d={`M${x(0)},${y(0)}${data.map((d, i) => `L${x(i)},${y(d.balance)}`).join("")}L${x(data.length - 1)},${y(0)}Z`}
                fill="var(--series-balance)"
                opacity={0.1}
              />
              <polyline points={data.map((d, i) => `${x(i)},${y(d.balance)}`).join(" ")} fill="none" stroke="var(--series-balance)" strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
              <circle cx={x(selected)} cy={y(now.balance)} r={5} fill="var(--series-balance)" stroke="var(--surface)" strokeWidth={2} />
            </>
          )}
        </MonthPlot>
      )}
    </div>
  );
}

/** Danh sách xếp hạng: số tiền và phần trăm luôn hiện bằng chữ, thanh chỉ để so độ lớn. */
export function RankBars({ items }: { items: (Share & { name: string; icon?: ReactNode })[] }) {
  const max = items[0]?.amount || 1;
  return (
    <ol className="panel flex flex-col gap-4 p-5">
      {items.map((s) => (
        <li key={s.key} className="flex items-center gap-3">
          {s.icon}
          <div className="flex min-w-0 flex-1 flex-col gap-1.5">
            <p className="flex items-baseline justify-between gap-3">
              <span className="truncate font-medium">{s.name}</span>
              <span className="flex shrink-0 items-baseline gap-2">
                <Money value={s.amount} className="font-semibold" />
                <span className="num w-10 text-right text-[13px] text-muted">{s.percent < 1 ? "<1" : Math.round(s.percent)}%</span>
              </span>
            </p>
            <span aria-hidden className="h-2 overflow-hidden rounded-full bg-raised">
              <span className="block h-full rounded-r-full bg-(--series-expense)" style={{ width: `${Math.max(1, (s.amount / max) * 100)}%` }} />
            </span>
          </div>
        </li>
      ))}
    </ol>
  );
}
