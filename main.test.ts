import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import type { Hello, Account, Bar, Batch, Fill, Reply } from './vendor/makefun-bars.ts';

const hello: Hello = {
  type: 'hello', protocol: 'agent-fun/bars-replay/v1', seed: '42',
  symbols: ['SOL', 'RAY', 'WIF', 'WETH'].map(symbol => ({ symbol,
    mint: 'So11111111111111111111111111111111111111112', price_scale: 0, qty_scale: 0 })),
  capital: { quote: 'USDC', quote_scale: 6, quote_units: '10000000000' },
  bar_interval: '1h', first_close_ms: 3600000, warmup_bars: 26, latency_bars: 1,
  caps: { max_open_positions: 4, max_orders_per_bar: 4, max_weight_bps: 2500, shorts: false, leverage: false },
  fees: { fee_bps: 10, slippage_bps: 5, min_notional_quote_units: '1000000' },
};
function balance(held = false, equity = '10000000000'): Account {
  return { cash_quote_units: held ? '8000000000' : equity, equity_quote_units: equity,
    positions: held ? [{ symbol: 'SOL', qty: '10', cost_quote_units: '1270000000' }] : [] };
}
function bar(seq: number, symbol = 'SOL', price = String(100 + seq)): Bar {
  return { symbol, t: (seq + 1) * 3600000, o: price, h: price, l: price, c: price,
    v: null, o_depth: ['10000000000000'], c_depth: ['10000000000000'] };
}
function batches(length = 33): Batch[] {
  return Array.from({ length }, (_, seq) => ({ type: 'batch', seq, t: (seq + 1) * 3600000,
    bars: [bar(seq)], fills: [], account: balance() }));
}
function fill(seq: number, side: 'buy' | 'sell', status: 'filled' | 'rejected' = 'filled'): Fill {
  return { client_id: `f-${seq}`, symbol: 'SOL', side, status,
    reason: status === 'rejected' ? 'max_slippage' : null, decided_bar: seq - 1, fill_bar: seq,
    price: String(100 + seq), qty: '10', notional_quote_units: '1270000000', fee_quote_units: '1270000' };
}
function replay(bs: Batch[], greeting = hello): Reply[] {
  const input = [greeting, ...bs, { type: 'done', seq: bs.length, reason: 'end_of_data', account: bs.at(-1)!.account }]
    .map(m => JSON.stringify(m)).join('\n') + '\n';
  const outputs = Array.from({ length: 2 }, () => {
    const result = spawnSync(process.execPath, ['main.ts'], { input, encoding: 'utf8', env: {}, timeout: 10000 });
    assert.equal(result.status, 0, result.stderr);
    return result.stdout;
  });
  assert.equal(outputs[0], outputs[1], 'independent process stdout must match exactly');
  console.log('actions', createHash('sha256').update(outputs[0]).digest('hex'));
  const replies: Reply[] = outputs[0].trim().split('\n').map(line => JSON.parse(line));
  assert.equal(replies.length, bs.length);
  replies.forEach((r, i) => {
    assert.equal(r.type, 'reply'); assert.equal(r.seq, i);
    assert.ok(r.orders.length <= greeting.caps.max_orders_per_bar);
  });
  return replies;
}

test('hello warmup builds confirmed momentum; zero depth prevents buys', () => {
  const bs = batches(28); bs[27].bars[0].c_depth = ['0'];
  const rs = replay(bs);
  rs.slice(0, 26).forEach(r => assert.deepEqual(r.orders, []));
  assert.equal(rs[26].orders[0].side, 'buy');
  assert.deepEqual(rs[27].orders, []);
});

test('invalid or gapped observations latch exits across rejected sales', () => {
  const faults: ((bs: Batch[]) => void)[] = [
    bs => { bs[27].bars = []; },
    bs => { bs[27].bars.push(bar(27)); },
    bs => { bs[27].bars[0].h = '1'; },
    bs => { bs[27].bars[0].c = '0127'; },
    bs => { bs[27].bars = [bar(27, 'SOL', '18446744073709551616')]; },
    bs => { bs[27].bars[0].c_depth = ['bad']; },
    bs => { bs[27].bars[0].c = 127 as unknown as string; },
    bs => { bs[27].bars[0].c_depth = [true as unknown as string]; },
    bs => { bs[27].bars[0].c_depth = []; },
    bs => { bs[27].bars[0].o_depth = ['18446744073709551616']; },
    bs => { bs[27].bars[0].c_depth = ['1', '1', '1']; },
    bs => { for (const b of bs.slice(27)) { b.t += 3600000; b.bars[0].t = b.t; } },
  ];
  for (const fault of faults) {
    const bs = batches();
    for (let i = 27; i <= 29; i++) bs[i].account = balance(true);
    bs[27].fills = [fill(27, 'buy')]; bs[29].fills = [fill(29, 'sell', 'rejected')];
    fault(bs);
    const rs = replay(bs);
    assert.equal(rs[28].orders[0].side, 'sell');
    assert.equal(rs[29].orders[0].side, 'sell');
  }
});

test('sale cooldown and permanent equity halt', () => {
  const bs = batches(); bs[27].fills = [fill(27, 'sell')];
  const rs = replay(bs);
  for (let i = 27; i <= 29; i++) assert.deepEqual(rs[i].orders, []);
  assert.equal(rs[30].orders[0].side, 'buy');
  const crash = batches(); crash[27].account = balance(true, '8200000000');
  crash[27].fills = [fill(27, 'buy')];
  const halted = replay(crash);
  assert.equal(halted[27].orders[0].side, 'sell');
  halted.slice(28).forEach(r => assert.deepEqual(r.orders, []));
});

test('rank ties, three slots, weight ceiling, cash and order cap', () => {
  const bs = batches(27);
  bs.forEach(b => { b.bars = hello.symbols.map(s => bar(b.seq, s.symbol)); });
  const orders = replay(bs)[26].orders;
  assert.deepEqual(orders.map(o => o.symbol), ['RAY', 'SOL', 'WETH']);
  let total = 0n;
  for (const o of orders) {
    assert.equal(o.side, 'buy');
    if (o.side !== 'buy') continue;
    assert.ok(BigInt(o.notional_quote_units) <= 2200000000n);
    total += BigInt(o.notional_quote_units);
  }
  assert.ok(total <= 10000000000n);
  const capped = { ...hello, caps: { ...hello.caps, max_orders_per_bar: 1 } };
  assert.equal(replay(bs, capped)[26].orders.length, 1);
  const tighter = { ...hello, caps: { ...hello.caps, max_weight_bps: 1234 } };
  for (const o of replay(bs, tighter)[26].orders) {
    assert.equal(o.side, 'buy');
    if (o.side === 'buy') assert.ok(BigInt(o.notional_quote_units) <= 1085000000n);
  }
});

test('two-hop impact budget and quote scale conversion', () => {
  const bs = batches(27);
  bs.forEach(b => { b.bars[0].c_depth = ['100000000000', '100000000000']; });
  const order = replay(bs)[26].orders[0];
  assert.equal(order.side, 'buy');
  if (order.side === 'buy') assert.equal(order.notional_quote_units, '200000000');
  const scaled = { ...hello, capital: { ...hello.capital, quote_scale: 3, quote_units: '10000000' },
    fees: { ...hello.fees, min_notional_quote_units: '1000' } };
  bs.forEach(b => { b.account = { cash_quote_units: '10000000', equity_quote_units: '10000000', positions: [] }; });
  const small = replay(bs, scaled)[26].orders[0];
  if (small.side === 'buy') assert.equal(small.notional_quote_units, '200000');
});

test('late entry cutoff, weak-market inactivity, catchup six-bar exit', () => {
  const rising = replay(batches(98));
  assert.equal(rising[95].orders[0].side, 'buy');
  rising.slice(96).forEach(r => assert.deepEqual(r.orders, []));
  const falling = batches(98);
  falling.forEach(b => { b.bars = [bar(b.seq, 'SOL', String(400 - b.seq))]; });
  replay(falling).forEach(r => assert.deepEqual(r.orders, []));
  const held = batches(76);
  for (const b of held.slice(68)) b.account = balance(true);
  held[68].fills = [fill(68, 'buy')];
  const rs = replay(held);
  assert.equal(rs[74].orders[0].side, 'sell');
});
