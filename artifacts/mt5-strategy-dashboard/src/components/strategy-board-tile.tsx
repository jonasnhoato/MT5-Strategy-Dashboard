import { useMemo, useState, type ReactNode } from 'react';
import {
  ArrowRight, ChevronUp, ChevronDown, Download, GripVertical,
  Pause, Pencil, Trash2, Check, X,
} from 'lucide-react';
import { CSVLink } from 'react-csv';
import type { StrategyPerformance } from '@workspace/api-client-react';
import {
  WARMUP_TRADES,
  type EnrichedStrategyUnit,
  type StrategyBenchmark,
} from '@/lib/analytics';

const money = (value: number) =>
  new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(value);
const percent = (value: number) => `${value.toFixed(1)}%`;
const metricNumber = (value: number | null | undefined) =>
  value == null || !Number.isFinite(value) ? '—' : value.toFixed(2);
const profitFactor = (
  value: number | null,
  item: Pick<StrategyPerformance, 'losses' | 'netProfit'>,
) =>
  value != null && Number.isFinite(value)
    ? value.toFixed(2)
    : item.losses === 0 && item.netProfit > 0
      ? '∞'
      : '—';
const dateShort = (value: string) =>
  new Date(value).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
const equityCsvHeaders = [
  { label: 'close_time', key: 'closeTime' },
  { label: 'trade_net_profit', key: 'netProfit' },
  { label: 'cumulative_net_profit', key: 'cumulativeProfit' },
];

function EquityLine({ strategy, large = false }: { strategy: StrategyPerformance; large?: boolean }) {
  const points = useMemo(
    () =>
      [...strategy.equity].sort(
        (a, b) => new Date(a.closeTime).getTime() - new Date(b.closeTime).getTime(),
      ),
    [strategy.equity],
  );
  if (!points.length) return <div className="sb-empty-equity">No closed-trade equity points.</div>;

  const width = 560;
  const height = large ? 162 : 50;
  const padX = large ? 8 : 2;
  const padY = large ? 10 : 3;
  const values = points.map((point) => point.cumulativeProfit);
  const low = Math.min(0, ...values);
  const high = Math.max(0, ...values);
  const range = high - low || 1;
  const coords = points.map((point, index) => ({
    x: padX + (index / Math.max(1, points.length - 1)) * (width - padX * 2),
    y: padY + ((high - point.cumulativeProfit) / range) * (height - padY * 2),
  }));
  const line = coords.map((point) => `${point.x},${point.y}`).join(' ');
  const color = strategy.netProfit >= 0 ? 'var(--sb-chart-profit)' : 'var(--sb-chart-loss)';
  const zeroY = padY + ((high - 0) / range) * (height - padY * 2);
  const firstDate = points[0].closeTime;
  const lastDate = points[points.length - 1].closeTime;

  return (
    <div className={`sb-equity ${large ? 'sb-equity-large' : ''}`}>
      <svg
        viewBox={`0 0 ${width} ${height}`}
        preserveAspectRatio="none"
        role="img"
        aria-label={`Strategy ${strategy.magicNumber} cumulative realized net profit over ${points.length} closed trades`}
      >
        {large && (
          <line
            x1="0"
            x2={width}
            y1={zeroY}
            y2={zeroY}
            stroke="currentColor"
            strokeDasharray="4 6"
            opacity=".24"
          />
        )}
        <polygon
          points={`${coords[0].x},${height} ${line} ${coords[coords.length - 1].x},${height}`}
          fill={color}
          opacity={large ? '.10' : '.09'}
        />
        <polyline
          points={line}
          fill="none"
          stroke={color}
          strokeWidth={large ? '2.8' : '2'}
          strokeLinejoin="round"
          strokeLinecap="round"
          vectorEffect="non-scaling-stroke"
        />
        {large &&
          coords.map((point, index) => (
            <circle key={points[index].closeTime + index} cx={point.x} cy={point.y} r="2.6" fill={color} />
          ))}
      </svg>
      {large && (
        <div className="sb-chart-foot">
          <span>{dateShort(firstDate)}</span>
          <span>{points.length} closes</span>
          <span>{dateShort(lastDate)}</span>
        </div>
      )}
    </div>
  );
}

function TinyStat({
  label,
  value,
  emphasis = false,
  muted = false,
}: {
  label: string;
  value: string;
  emphasis?: boolean;
  muted?: boolean;
}) {
  return (
    <div className={`sb-tiny-stat ${emphasis ? 'sb-emphasis' : ''} ${muted ? 'opacity-55' : ''}`}>
      <span>{label}</span>
      <strong>{value}</strong>
    </div>
  );
}

export function StrategyBoardTile({
  strategy,
  index,
  count,
  benchmark,
  onSaveBenchmark,
  onMove,
  onDropReorder,
  onPause,
  pausePending,
  chart,
  onDragStart,
  onDragEnd,
  onDragOver,
  isDragging,
  isDropTarget,
}: {
  strategy: EnrichedStrategyUnit;
  index: number;
  count: number;
  benchmark?: StrategyBenchmark;
  onSaveBenchmark: (next: StrategyBenchmark) => void;
  onMove: (direction: -1 | 1) => void;
  onDropReorder: (source: number, target: number) => void;
  onPause: () => void;
  pausePending: boolean;
  chart: ReactNode;
  onDragStart: (magicNumber: number) => void;
  onDragEnd: () => void;
  onDragOver: (magicNumber: number) => void;
  isDragging: boolean;
  isDropTarget: boolean;
}) {
  const [expanded, setExpanded] = useState(false);
  const [editingBench, setEditingBench] = useState(false);
  const [nameInput, setNameInput] = useState(benchmark?.customName ?? strategy.displayName ?? '');
  const [ddInput, setDdInput] = useState(benchmark?.backtestMaxDD?.toString() ?? '');
  const [multInput, setMultInput] = useState((benchmark?.tripwireMultiplier ?? 1.5).toString());
  const [avgInput, setAvgInput] = useState(benchmark?.expectedAvgTrade?.toString() ?? '');
  const [wrInput, setWrInput] = useState(benchmark?.expectedWinRate?.toString() ?? '');

  const effectiveName = benchmark?.customName?.trim() || strategy.displayName;
  const positive = strategy.netProfit >= 0;
  const isWarmup = strategy.tradeCount < WARMUP_TRADES;
  const detailsId = `board-detail-${strategy.unitKey}`;
  const avg = strategy.tradeCount ? strategy.netProfit / strategy.tradeCount : 0;

  // Tripwire calculation
  const btDD = benchmark?.backtestMaxDD && benchmark.backtestMaxDD > 0 ? benchmark.backtestMaxDD : null;
  const tripMult = benchmark?.tripwireMultiplier && benchmark.tripwireMultiplier > 0 ? benchmark.tripwireMultiplier : 1.5;
  const tripLimit = btDD ? btDD * tripMult : null;
  const tripPct = tripLimit ? (strategy.maxDrawdown / tripLimit) * 100 : null;
  const tripStatus =
    tripPct == null
      ? null
      : tripPct >= 100
        ? { label: 'TRIPWIRE — REVISAR', cls: 'text-rose-400', bar: 'bg-rose-500' }
        : tripPct >= 60
          ? { label: 'ATENÇÃO', cls: 'text-amber-400', bar: 'bg-amber-400' }
          : { label: 'NORMAL', cls: 'text-emerald-400', bar: 'bg-emerald-400' };

  // Live vs Backtest benchmark (only after warm-up)
  const benchStatus = useMemo(() => {
    if (isWarmup) return null;
    const hasAvg = benchmark?.expectedAvgTrade != null && Number.isFinite(benchmark.expectedAvgTrade);
    const hasWr = benchmark?.expectedWinRate != null && Number.isFinite(benchmark.expectedWinRate);
    if (!hasAvg && !hasWr) return null;
    const avgOk = !hasAvg || avg >= (benchmark!.expectedAvgTrade! * 0.65);
    const wrOk = !hasWr || strategy.winRate >= (benchmark!.expectedWinRate! - 8);
    return avgOk && wrOk
      ? { label: 'No esperado', cls: 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300' }
      : { label: 'Abaixo do backtest', cls: 'border-amber-500/30 bg-amber-500/10 text-amber-300' };
  }, [isWarmup, benchmark, avg, strategy.winRate]);

  const detailRows = [
    ['Max drawdown', money(strategy.maxDrawdown)],
    ['Avg net / trade', money(avg)],
    ['Gross profit', money(strategy.grossProfit)],
    ['Comm + Swap', money(strategy.commission + strategy.swap)],
    ['Sharpe ratio', metricNumber(strategy.sharpeRatio)],
    ['Payout ratio', strategy.payoutRatio == null ? '—' : `${metricNumber(strategy.payoutRatio)}×`],
    ['Wins / losses', `${strategy.wins} / ${strategy.losses}`],
    ['Breakeven', String(strategy.breakeven)],
  ];

  const handleSaveBench = () => {
    const parseOpt = (v: string) => {
      const n = Number(v.replace(',', '.'));
      return v.trim() !== '' && Number.isFinite(n) ? n : undefined;
    };
    onSaveBenchmark({
      customName: nameInput.trim() || undefined,
      backtestMaxDD: parseOpt(ddInput),
      tripwireMultiplier: parseOpt(multInput) ?? 1.5,
      expectedAvgTrade: parseOpt(avgInput),
      expectedWinRate: parseOpt(wrInput),
    });
    setEditingBench(false);
  };

  return (
    <article
      className={`sb-unit ${isDragging ? 'sb-dragging' : ''} ${isDropTarget ? 'sb-drop-target' : ''}`}
      data-testid={`strategy-${strategy.magicNumber}`}
      draggable
      onDragStart={(event) => {
        event.dataTransfer.effectAllowed = 'move';
        event.dataTransfer.setData('text/plain', String(strategy.magicNumber));
        onDragStart(strategy.magicNumber);
      }}
      onDragEnd={onDragEnd}
      onDragOver={(event) => {
        event.preventDefault();
        event.dataTransfer.dropEffect = 'move';
        if (!isDropTarget) onDragOver(strategy.magicNumber);
      }}
      onDrop={(event) => {
        event.preventDefault();
        const raw = event.dataTransfer.getData('text/plain');
        const source = Number(raw);
        if (raw && Number.isSafeInteger(source) && source !== strategy.magicNumber) {
          onDropReorder(source, strategy.magicNumber);
        }
        onDragEnd();
      }}
    >
      <header className="sb-unit-head">
        <span className="sb-unit-index">{String(index + 1).padStart(2, '0')}</span>
        <div className="sb-unit-identity min-w-0">
          <div className="sb-id-line flex-wrap gap-1.5">
            <span className="sb-overline">EXPERT ADVISOR</span>
            <span className="sb-status">
              <i />
              Active
            </span>
            {isWarmup && (
              <span className="rounded-full border border-border/80 bg-muted/60 px-2 py-0.5 text-[10px] font-medium text-muted-foreground">
                Warm-up ({strategy.tradeCount}/{WARMUP_TRADES})
              </span>
            )}
            {benchStatus && (
              <span className={`rounded-full border px-2 py-0.5 text-[10px] font-medium ${benchStatus.cls}`}>
                {benchStatus.label}
              </span>
            )}
          </div>
          <h3 className="truncate" title={effectiveName ?? `Magic ${strategy.magicNumber}`}>
            {effectiveName ? (
              <>
                <b>{effectiveName}</b>
              </>
            ) : (
              <>
                Magic <b>{strategy.magicNumber}</b>
              </>
            )}
          </h3>
          <div className="sb-symbols flex-wrap items-center gap-1.5" aria-label={`Traded symbols for ${strategy.magicNumber}`}>
            {effectiveName && (
              <span className="mono opacity-75">
                Magic {strategy.magicNumbers.join(', ')}
              </span>
            )}
            {strategy.symbols.length ? (
              strategy.symbols.map((symbol) => <span key={symbol}>{symbol}</span>)
            ) : (
              <span className="sb-no-symbols">No ticker data</span>
            )}
          </div>
        </div>
        <div className="sb-unit-tools">
          <button
            type="button"
            onClick={() => {
              setNameInput(benchmark?.customName ?? strategy.displayName ?? '');
              setDdInput(benchmark?.backtestMaxDD?.toString() ?? '');
              setMultInput((benchmark?.tripwireMultiplier ?? 1.5).toString());
              setAvgInput(benchmark?.expectedAvgTrade?.toString() ?? '');
              setWrInput(benchmark?.expectedWinRate?.toString() ?? '');
              setEditingBench((v) => !v);
            }}
            className="rounded p-1 text-muted-foreground transition hover:bg-muted hover:text-foreground"
            title="Configurar Tripwire & Benchmark do Backtest"
            aria-label="Edit backtest benchmark"
          >
            <Pencil size={13} />
          </button>
          <span
            className="sb-drag-handle"
            title="Drag to reorder"
            aria-hidden="true"
            data-testid={`button-drag-strategy-${strategy.magicNumber}`}
          >
            <GripVertical size={15} />
          </span>
          <div className="sb-reorder">
            <button
              type="button"
              onClick={() => onMove(-1)}
              disabled={index === 0}
              aria-label={`Move magic number ${strategy.magicNumber} up`}
              data-testid={`button-move-strategy-up-${strategy.magicNumber}`}
            >
              <ChevronUp size={13} />
            </button>
            <button
              type="button"
              onClick={() => onMove(1)}
              disabled={index === count - 1}
              aria-label={`Move magic number ${strategy.magicNumber} down`}
              data-testid={`button-move-strategy-down-${strategy.magicNumber}`}
            >
              <ChevronDown size={13} />
            </button>
          </div>
        </div>
      </header>

      {editingBench && (
        <div className="mb-3 rounded-lg border border-border/80 bg-background/60 p-3 text-xs">
          <div className="mb-2 flex items-center justify-between">
            <span className="font-semibold text-foreground">Backtest Benchmark &amp; Tripwire</span>
            <button
              type="button"
              onClick={() => setEditingBench(false)}
              className="text-muted-foreground hover:text-foreground"
            >
              <X size={13} />
            </button>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <label className="col-span-2 flex flex-col gap-1 text-[10px] text-muted-foreground">
              Nome da Estratégia (opcional)
              <input
                type="text"
                value={nameInput}
                onChange={(e) => setNameInput(e.target.value)}
                placeholder="ex: Strategy 6.28.84"
                className="rounded border border-border bg-card px-2 py-1 text-xs text-foreground"
              />
            </label>
            <label className="flex flex-col gap-1 text-[10px] text-muted-foreground">
              Max DD Backtest ($)
              <input
                type="number"
                step="any"
                value={ddInput}
                onChange={(e) => setDdInput(e.target.value)}
                placeholder="ex: 2500"
                className="rounded border border-border bg-card px-2 py-1 text-xs text-foreground"
              />
            </label>
            <label className="flex flex-col gap-1 text-[10px] text-muted-foreground">
              Tripwire Mult (x)
              <input
                type="number"
                step="0.1"
                value={multInput}
                onChange={(e) => setMultInput(e.target.value)}
                placeholder="1.5"
                className="rounded border border-border bg-card px-2 py-1 text-xs text-foreground"
              />
            </label>
            <label className="flex flex-col gap-1 text-[10px] text-muted-foreground">
              Avg Trade SQX ($)
              <input
                type="number"
                step="any"
                value={avgInput}
                onChange={(e) => setAvgInput(e.target.value)}
                placeholder="ex: 65"
                className="rounded border border-border bg-card px-2 py-1 text-xs text-foreground"
              />
            </label>
            <label className="flex flex-col gap-1 text-[10px] text-muted-foreground">
              Win Rate SQX (%)
              <input
                type="number"
                step="0.1"
                value={wrInput}
                onChange={(e) => setWrInput(e.target.value)}
                placeholder="ex: 52"
                className="rounded border border-border bg-card px-2 py-1 text-xs text-foreground"
              />
            </label>
          </div>
          <div className="mt-2.5 flex justify-end gap-2">
            <button
              type="button"
              onClick={handleSaveBench}
              className="inline-flex items-center gap-1 rounded bg-primary px-2.5 py-1 text-[11px] font-semibold text-primary-foreground hover:opacity-90"
            >
              <Check size={12} /> Salvar
            </button>
          </div>
        </div>
      )}

      <div className="sb-main-signal">
        <div className="sb-net-copy">
          <span className="sb-overline">REALIZED NET</span>
          <strong className={positive ? 'is-positive' : 'is-negative'}>
            {money(strategy.netProfit)}
          </strong>
          <span className="sb-net-caption">profit + commission + swap</span>
        </div>
        <div className="sb-spark" aria-label="Cumulative realized net profit mini chart">
          <EquityLine strategy={strategy} />
        </div>
        <div className="sb-close-count">
          <strong>{strategy.tradeCount}</strong>
          <span>
            closed
            <br />
            trades
          </span>
        </div>
      </div>

      {tripLimit != null && tripPct != null && tripStatus && (
        <div className="mb-3 rounded-lg border border-border/60 bg-background/40 px-3 py-2">
          <div className="flex items-center justify-between text-[10px]">
            <span className="text-muted-foreground">
              Tripwire DD: <b className="mono text-foreground">{money(strategy.maxDrawdown)}</b> / {money(tripLimit)} ({tripMult}× BT)
            </span>
            <span className={`font-semibold ${tripStatus.cls}`}>
              {tripPct.toFixed(0)}% · {tripStatus.label}
            </span>
          </div>
          <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-muted/60">
            <div
              className={`h-full rounded-full transition-all ${tripStatus.bar}`}
              style={{ width: `${Math.min(100, Math.max(2, tripPct))}%` }}
            />
          </div>
        </div>
      )}

      <div className="sb-stat-rail">
        <TinyStat label="Win rate" value={percent(strategy.winRate)} muted={isWarmup} />
        <TinyStat label="Profit factor" value={profitFactor(strategy.profitFactor, strategy)} muted={isWarmup} />
        <TinyStat label="Drawdown" value={money(strategy.maxDrawdown)} />
        <TinyStat label="Avg / trade" value={money(avg)} emphasis={!isWarmup} muted={isWarmup} />
      </div>

      <button
        className="sb-expand"
        type="button"
        aria-expanded={expanded}
        aria-controls={detailsId}
        onClick={() => setExpanded((value) => !value)}
        data-testid={`button-toggle-details-${strategy.magicNumber}`}
      >
        <span>{expanded ? 'Close performance record' : 'Open performance record'}</span>
        <ArrowRight size={14} className={expanded ? 'sb-arrow-open' : ''} />
      </button>
      <div id={detailsId} hidden={!expanded} className="sb-detail">
        {expanded && (
          <>
            <div className="sb-detail-grid">
              {detailRows.map(([label, value]) => (
                <div className="sb-detail-item" key={label}>
                  <span>{label}</span>
                  <strong>{value}</strong>
                </div>
              ))}
            </div>
            <div className="sb-equity-section">
              <div className="sb-equity-title">
                <div>
                  <span className="sb-overline">CLOSE-TIME SERIES</span>
                  <h4>Cumulative net profit</h4>
                </div>
                <span className="sb-currency">USD · realized</span>
              </div>
              {chart}
            </div>
            <div className="sb-detail-actions">
              {strategy.equity.length > 0 && (
                <CSVLink
                  data={strategy.equity}
                  headers={equityCsvHeaders}
                  filename={`magic-${strategy.magicNumber}-net-profit-equity.csv`}
                  data-testid={`export-csv-${strategy.magicNumber}`}
                  aria-label={`Export magic number ${strategy.magicNumber} equity as CSV`}
                >
                  <Download size={13} /> Export equity CSV
                </CSVLink>
              )}
              <button
                type="button"
                className="sb-danger-action"
                disabled={pausePending}
                onClick={onPause}
              >
                <Trash2 size={13} /> Pause and delete history
              </button>
            </div>
          </>
        )}
      </div>
      <footer className="sb-unit-foot">
        <button
          type="button"
          onClick={onPause}
          disabled={pausePending}
          className="sb-pause-button"
          data-testid={`button-delete-strategy-${strategy.magicNumber}`}
          aria-label={`Stop monitoring and delete history for magic number ${strategy.magicNumber}`}
        >
          <Pause size={13} />
          Pause monitoring
        </button>
        <span className="sb-breakeven">{strategy.breakeven} breakeven</span>
      </footer>
    </article>
  );
}
