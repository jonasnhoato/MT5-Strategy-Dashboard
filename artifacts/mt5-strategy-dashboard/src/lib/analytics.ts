import type { StrategyPerformance } from '@workspace/api-client-react';

export type RawTrade = {
  id: number;
  magicNumber: number;
  symbol: string | null;
  closeTime: string;
  grossProfit: number;
  commission: number;
  swap: number;
  netProfit: number;
  comment: string | null;
};

export type PeriodFilter = '7D' | '30D' | '90D' | 'YTD' | 'ALL';
export type GroupByMode = 'magic' | 'name';

export type StrategyBenchmark = {
  customName?: string;
  backtestMaxDD?: number;
  tripwireMultiplier?: number;
  expectedAvgTrade?: number;
  expectedWinRate?: number;
};

export type EnrichedStrategyUnit = StrategyPerformance & {
  unitKey: string;
  displayName: string | null;
  magicNumbers: number[];
  grossProfit: number;
  commission: number;
  swap: number;
};

export type SymbolSummary = {
  symbol: string;
  tradeCount: number;
  grossProfit: number;
  commission: number;
  swap: number;
  totalCosts: number;
  netProfit: number;
};

export type PortfolioAnalytics = {
  totals: {
    grossProfit: number;
    commission: number;
    swap: number;
    totalCosts: number;
    netProfit: number;
    profitFactor: number | null;
    winRate: number;
    maxDrawdown: number;
    sharpeRatio: number | null;
    payoutRatio: number | null;
    tradeCount: number;
    wins: number;
    losses: number;
    unitCount: number;
    equity: Array<{ closeTime: string; netProfit: number; cumulativeProfit: number }>;
  };
  bySymbol: SymbolSummary[];
  units: EnrichedStrategyUnit[];
};

const BENCHMARKS_KEY = 'mt5-strategy-dashboard-benchmarks-v1';
export const WARMUP_TRADES = 30;

export function cleanStrategyName(comment: string | null | undefined): string | null {
  if (!comment) return null;
  let s = comment.trim();
  s = s.replace(/\s*\[(sl|tp|so)[^\]]*\]\s*$/i, '').trim();
  if (!s) return null;
  const m = s.match(/^Strategy[ _]+(\d+)[._](\d+)[._](\d+)/i);
  if (m) return `Strategy ${m[1]}.${m[2]}.${m[3]}`;
  return s;
}

export function parseCloseTimeMs(value: string | number): number {
  if (typeof value === 'number') {
    return value < 1e12 ? value * 1000 : value;
  }
  const asNum = Number(value);
  if (Number.isFinite(asNum) && value.trim() !== '') {
    return asNum < 1e12 ? asNum * 1000 : asNum;
  }
  const ms = new Date(value).getTime();
  if (Number.isNaN(ms)) return 0;
  // Detect Unix seconds mistakenly coerced as milliseconds (year 1970)
  if (ms > 0 && ms < 31536000000) {
    return ms * 1000;
  }
  return ms;
}

export function normalizeCloseTimeIso(value: string | number): string {
  const ms = parseCloseTimeMs(value);
  return ms > 0 ? new Date(ms).toISOString() : String(value);
}

export function filterTradesByPeriod(trades: RawTrade[], period: PeriodFilter): RawTrade[] {
  if (period === 'ALL') return trades;
  const now = new Date();
  let cutoff: number;
  if (period === 'YTD') {
    cutoff = new Date(now.getFullYear(), 0, 1).getTime();
  } else {
    const days = period === '7D' ? 7 : period === '30D' ? 30 : 90;
    cutoff = now.getTime() - days * 24 * 60 * 60 * 1000;
  }
  return trades.filter((t) => parseCloseTimeMs(t.closeTime) >= cutoff);
}

function calcMetrics(trades: RawTrade[]) {
  let grossProfit = 0;
  let commission = 0;
  let swap = 0;
  let netProfit = 0;
  let grossWins = 0;
  let grossLosses = 0;
  let wins = 0;
  let losses = 0;
  let breakeven = 0;
  let cum = 0;
  let peak = 0;
  let maxDrawdown = 0;
  const equity: Array<{ closeTime: string; netProfit: number; cumulativeProfit: number }> = [];

  for (const t of trades) {
    grossProfit += t.grossProfit;
    commission += t.commission;
    swap += t.swap;
    netProfit += t.netProfit;
    if (t.netProfit > 0) {
      wins += 1;
      grossWins += t.netProfit;
    } else if (t.netProfit < 0) {
      losses += 1;
      grossLosses += Math.abs(t.netProfit);
    } else {
      breakeven += 1;
    }
    cum += t.netProfit;
    if (cum > peak) peak = cum;
    if (peak - cum > maxDrawdown) maxDrawdown = peak - cum;
    equity.push({ closeTime: normalizeCloseTimeIso(t.closeTime), netProfit: t.netProfit, cumulativeProfit: cum });
  }

  const tradeCount = trades.length;
  const mean = tradeCount > 0 ? netProfit / tradeCount : 0;
  const variance =
    tradeCount > 1
      ? trades.reduce((acc, t) => acc + (t.netProfit - mean) ** 2, 0) / (tradeCount - 1)
      : 0;
  const std = Math.sqrt(variance);

  return {
    grossProfit,
    commission,
    swap,
    totalCosts: commission + swap,
    netProfit,
    profitFactor: grossLosses > 0 ? grossWins / grossLosses : null,
    winRate: tradeCount > 0 ? (wins / tradeCount) * 100 : 0,
    maxDrawdown,
    sharpeRatio: tradeCount > 1 && std > 0 ? mean / std : null,
    payoutRatio: wins > 0 && losses > 0 ? grossWins / wins / (grossLosses / losses) : null,
    tradeCount,
    wins,
    losses,
    breakeven,
    equity,
  };
}

export function computeAnalytics(trades: RawTrade[], groupBy: GroupByMode): PortfolioAnalytics {
  const sorted = [...trades].sort(
    (a, b) => parseCloseTimeMs(a.closeTime) - parseCloseTimeMs(b.closeTime) || a.id - b.id,
  );

  // Group by symbol
  const symMap = new Map<string, RawTrade[]>();
  for (const t of sorted) {
    const sym = (t.symbol || 'UNKNOWN').trim().toUpperCase();
    const list = symMap.get(sym);
    if (list) list.push(t);
    else symMap.set(sym, [t]);
  }
  const bySymbol: SymbolSummary[] = [...symMap.entries()]
    .map(([symbol, list]) => {
      const grossProfit = list.reduce((s, x) => s + x.grossProfit, 0);
      const commission = list.reduce((s, x) => s + x.commission, 0);
      const swap = list.reduce((s, x) => s + x.swap, 0);
      const netProfit = list.reduce((s, x) => s + x.netProfit, 0);
      return {
        symbol,
        tradeCount: list.length,
        grossProfit,
        commission,
        swap,
        totalCosts: commission + swap,
        netProfit,
      };
    })
    .sort((a, b) => b.netProfit - a.netProfit);

  // Group by magic or cleaned strategy name
  const unitMap = new Map<string, RawTrade[]>();
  for (const t of sorted) {
    const cleaned = cleanStrategyName(t.comment);
    const key = groupBy === 'name' && cleaned ? `name:${cleaned}` : `magic:${t.magicNumber}`;
    const list = unitMap.get(key);
    if (list) list.push(t);
    else unitMap.set(key, [t]);
  }

  const units: EnrichedStrategyUnit[] = [...unitMap.entries()]
    .map(([unitKey, list]) => {
      const metrics = calcMetrics(list);
      const symbols = [...new Set(list.map((t) => t.symbol?.trim().toUpperCase()).filter((s): s is string => Boolean(s)))].sort();
      const magicNumbers = [...new Set(list.map((t) => t.magicNumber))].sort((a, b) => a - b);
      // Most recent non-empty cleaned comment
      let displayName: string | null = null;
      for (let i = list.length - 1; i >= 0; i--) {
        const c = cleanStrategyName(list[i].comment);
        if (c) {
          displayName = c;
          break;
        }
      }
      return {
        unitKey,
        displayName,
        magicNumbers,
        magicNumber: magicNumbers[0],
        symbols,
        ...metrics,
      };
    })
    .sort((a, b) => b.netProfit - a.netProfit || a.magicNumber - b.magicNumber);

  const totals = calcMetrics(sorted);

  return {
    totals: {
      ...totals,
      unitCount: units.length,
    },
    bySymbol,
    units,
  };
}

export function loadBenchmarks(): Record<string, StrategyBenchmark> {
  try {
    const raw = window.localStorage.getItem(BENCHMARKS_KEY);
    return raw ? (JSON.parse(raw) as Record<string, StrategyBenchmark>) : {};
  } catch {
    return {};
  }
}

export function saveBenchmarks(map: Record<string, StrategyBenchmark>): void {
  try {
    window.localStorage.setItem(BENCHMARKS_KEY, JSON.stringify(map));
  } catch {
    console.warn('Could not save strategy benchmarks.');
  }
}

export function downloadTradesCsv(trades: RawTrade[], period: PeriodFilter): void {
  const headers = ['id', 'magic_number', 'strategy_name', 'symbol', 'close_time', 'gross_profit', 'commission', 'swap', 'net_profit', 'comment'];
  const rows = trades.map((t) => [
    t.id,
    t.magicNumber,
    `"${(cleanStrategyName(t.comment) ?? '').replaceAll('"', '""')}"`,
    t.symbol ?? '',
    t.closeTime,
    t.grossProfit.toFixed(2),
    t.commission.toFixed(2),
    t.swap.toFixed(2),
    t.netProfit.toFixed(2),
    `"${(t.comment ?? '').replaceAll('"', '""')}"`,
  ]);
  const csv = [headers.join(','), ...rows.map((r) => r.join(','))].join('\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `mt5-trades-${period.toLowerCase()}-${new Date().toISOString().slice(0, 10)}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}

export function downloadTradesJson(trades: RawTrade[], period: PeriodFilter): void {
  const blob = new Blob([JSON.stringify(trades, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `mt5-trades-${period.toLowerCase()}-${new Date().toISOString().slice(0, 10)}.json`;
  a.click();
  URL.revokeObjectURL(url);
}
