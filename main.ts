import { runBars, U64_MAX, type Bar, type BarsState, type Bot, type OrderInput } from './vendor/makefun-bars.ts';

// A close-only signal engine. Account balances and execution sizing stay in BigInt.
interface Market {
  lastTime: number;
  count: number;
  fast: number;
  slow: number;
  closes: number[];
  strength: number;
  confirmations: number;
  entry: number;
  peak: number;
  openedAt: number;
  exitPending: boolean;
  restUntil: number;
}
const min = (a: bigint, b: bigint): bigint => a < b ? a : b;
const uint = (x: unknown): boolean => typeof x === 'string'
  && /^(0|[1-9][0-9]{0,19})$/.test(x) && BigInt(x) <= U64_MAX;
function depthsOK(ds: string[]): boolean {
  return Array.isArray(ds) && ds.length >= 1 && ds.length <= 2 && ds.every(uint);
}
function usable(b: Bar): boolean {
  if (![b.o, b.h, b.l, b.c].every(uint) || !depthsOK(b.o_depth) || !depthsOK(b.c_depth)) return false;
  const [o, h, l, c] = [b.o, b.h, b.l, b.c].map(BigInt);
  return l > 0n && l <= o && o <= h && l <= c && c <= h;
}
function newMarket(): Market {
  return { lastTime: -1, count: 0, fast: 0, slow: 0, closes: [], strength: 0,
    confirmations: 0, entry: 0, peak: 0, openedAt: -1, exitPending: false, restUntil: -1 };
}
function resetSignal(m: Market): void {
  m.count = 0;
  m.closes = [];
  m.confirmations = 0;
}
function observe(m: Market, close: number, catchup: boolean): void {
  if (m.count === 0) m.fast = m.slow = close;
  else {
    m.fast = (11 * m.fast + 2 * close) / 13;
    m.slow = (25 * m.slow + 2 * close) / 27;
  }
  m.count++;
  m.closes.push(close);
  if (m.closes.length > 7) m.closes.shift();
  m.strength = m.closes.length === 7 ? close / m.closes[0] - 1 : 0;
  const qualifies = m.count >= 26 && m.fast > m.slow && close > m.fast
    && m.strength > (catchup ? 0.0005 : 0.003);
  m.confirmations = qualifies ? m.confirmations + 1 : 0;
}
// Solve amount * sum(1 / depth) <= 40 / 10000, converting quote scale to USDC raw.
function liquidityBudget(state: BarsState, symbol: string): bigint {
  const ds = state.depthAt(symbol);
  if (!ds?.length || ds.some(d => d <= 0n)) return 0n;
  const product = ds.reduce((p, d) => p * d, 1n);
  const reciprocalNumerator = ds.reduce((s, d) => s + product / d, 0n);
  return product * 40n * 10n ** BigInt(state.hello.capital.quote_scale)
    / (reciprocalNumerator * 10000n * 1000000n);
}

function createStrategy(): Bot {
  const markets = new Map<string, Market>();
  let tradeCount = 0;
  let equityPeak = 0n;
  let halted = false;
  return {
    onHello(state) {
      equityPeak = state.equity;
      for (const s of state.hello.symbols) markets.set(s.symbol, newMarket());
    },
    onBatch(state, batch) {
      const step = batch.seq - state.warmupBars;
      for (const fill of batch.fills) {
        if (fill.status !== 'filled') continue;
        tradeCount++;
        const m = markets.get(fill.symbol);
        if (!m) continue;
        if (fill.side === 'buy') {
          m.entry = m.peak = Number(fill.price);
          m.openedAt = batch.seq;
          m.exitPending = false;
        } else if (!state.positions.has(fill.symbol)) {
          m.exitPending = false;
          m.restUntil = batch.seq + 2;
          m.confirmations = 0;
        }
      }
      const catchup = step >= 48 && tradeCount < 8;
      const interval = { '1m': 60000, '1h': 3600000, '1d': 86400000 }[state.hello.bar_interval];
      const bySymbol = new Map<string, Bar[]>();
      for (const bar of batch.bars) {
        const group = bySymbol.get(bar.symbol) ?? [];
        group.push(bar);
        bySymbol.set(bar.symbol, group);
      }
      const fresh = new Map<string, number>();
      for (const [symbol, m] of markets) {
        const group = bySymbol.get(symbol);
        const bar = group?.length === 1 ? group[0] : undefined;
        const valid = bar !== undefined && bar.t === batch.t && usable(bar);
        if (!valid || batch.t - m.lastTime !== interval) {
          resetSignal(m);
          if (state.positions.has(symbol)) m.exitPending = true;
        }
        if (!valid) { m.lastTime = -1; continue; }
        const close = Number(bar!.c);
        m.lastTime = batch.t;
        observe(m, close, catchup);
        fresh.set(symbol, close);
        if (state.positions.has(symbol)) m.peak = Math.max(m.peak, close);
      }
      if (state.warmingUp) return [];
      if (state.equity > equityPeak) equityPeak = state.equity;
      if (state.equity * 100n <= equityPeak * 82n) halted = true;
      const { caps, fees } = state.hello;
      const orders: OrderInput[] = [];
      // Sells get priority, but neither their proceeds nor their slots fund this reply's buys.
      for (const [symbol, position] of state.positions) {
        const m = markets.get(symbol)!;
        const close = fresh.get(symbol);
        const stop = close !== undefined && (close < m.peak * 0.93 || close < m.entry * 0.94 || close < m.fast);
        if (halted || stop || (catchup && batch.seq - m.openedAt >= 6)) m.exitPending = true;
        if (m.exitPending && close !== undefined && orders.length < caps.max_orders_per_bar)
          orders.push({ side: 'sell', symbol, qty: position.qty, max_slippage_bps: 300 });
      }
      if (halted || step >= 70) return orders;
      const candidates = [...markets].filter(([s, m]) => fresh.has(s) && !state.positions.has(s)
        && batch.seq > m.restUntil && m.confirmations >= (catchup ? 1 : 2));
      candidates.sort(([a, x], [b, y]) => y.strength - x.strength || (a < b ? -1 : a > b ? 1 : 0));
      let cash = state.cash;
      let slots = Math.min(3, caps.max_open_positions) - state.positions.size;
      const weight = min(2200n, BigInt(caps.max_weight_bps) * 88n / 100n);
      for (const [symbol] of candidates) {
        if (slots <= 0 || orders.length >= caps.max_orders_per_bar) break;
        let spend = min(cash, state.equity * weight / 10000n);
        spend = min(spend, state.weightRoom(symbol) * 88n / 100n);
        spend = min(spend, liquidityBudget(state, symbol));
        if (spend <= 0n || spend < BigInt(fees.min_notional_quote_units)) continue;
        orders.push({ side: 'buy', symbol, notional_quote_units: spend, max_slippage_bps: 300 });
        cash -= spend;
        slots--;
      }
      return orders;
    },
  };
}

await runBars(createStrategy());
