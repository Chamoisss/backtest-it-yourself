// Backtest engine. Education only. Long/flat, daily bars.
// Signals use closes <= t. Position held over open[t+1] -> open[t+2] ... i.e. enter at next open (no lookahead).
(function (root) {
  function mulberry32(a) { return function () { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }

  function sma(c, n) { const o = new Array(c.length).fill(NaN); let s = 0; for (let i = 0; i < c.length; i++) { s += c[i]; if (i >= n) s -= c[i - n]; if (i >= n - 1) o[i] = s / n; } return o; }
  function std(c, n) { const o = new Array(c.length).fill(NaN); for (let i = n - 1; i < c.length; i++) { let m = 0; for (let k = i - n + 1; k <= i; k++) m += c[k]; m /= n; let v = 0; for (let k = i - n + 1; k <= i; k++) v += (c[k] - m) ** 2; o[i] = Math.sqrt(v / n); } return o; }

  // desired position (0/1) decided at close of day i
  const STRATS = {
    sma: { name: 'SMA crossover', grid: [[10, 50], [20, 100], [50, 200], [20, 50]], make: ([f, s], c) => { const a = sma(c, f), b = sma(c, s); return c.map((_, i) => (isNaN(b[i]) ? 0 : a[i] > b[i] ? 1 : 0)); } },
    mom: { name: 'Momentum', grid: [[20], [60], [120], [250]], make: ([n], c) => c.map((_, i) => (i < n ? 0 : c[i] > c[i - n] ? 1 : 0)) },
    mr: { name: 'Mean reversion', grid: [[10, 1.5], [20, 1.5], [20, 2], [10, 1]], make: ([n, z], c) => { const m = sma(c, n), s = std(c, n); let pos = 0; return c.map((_, i) => { if (isNaN(s[i]) || s[i] === 0) return (pos = 0); const zz = (c[i] - m[i]) / s[i]; if (pos === 0 && zz < -z) pos = 1; else if (pos === 1 && zz >= 0) pos = 0; return pos; }); } },
  };

  // run over bars[from..to). desired[i] decided at close i, executed at open i+1.
  // Returns per-interval returns ret[j] for interval open[j]->open[j+1], j in [from,to-1).
  function run(open, desired, from, to, costBps) {
    const c = costBps / 1e4; const n = to - from - 1; const ret = new Array(Math.max(n, 0)).fill(0), exposure = new Array(Math.max(n, 0)).fill(0);
    let prev = 0, trades = [], cur = null;
    for (let j = from; j < to - 1; j++) {
      const p = j === from ? 0 : desired[j - 1]; // held during open[j]->open[j+1]
      let r = 0;
      if (p !== prev) { r -= c; if (p === 1) cur = { start: j, g: 1, costs: c }; else if (cur) { cur.g *= 1 - c; cur.end = j; trades.push(cur); cur = null; } }
      if (p === 1) { const g = open[j + 1] / open[j] - 1; r += g; if (cur) cur.g *= 1 + g; }
      ret[j - from] = r; exposure[j - from] = p; prev = p;
    }
    if (prev === 1) { ret[n - 1] -= c; if (cur) { cur.g *= 1 - c; cur.end = to - 1; trades.push(cur); } } // forced exit cost
    // net trade return: entry cost applied at start (1-c)
    trades = trades.map(t => ({ ret: t.g * (1 - c) - 1, start: t.start, end: t.end }));
    return { ret, exposure, trades };
  }

  function metrics(ret, exposure, trades, bh) {
    const n = ret.length; let eq = 1, peak = 1, dd = 0; for (const r of ret) { eq *= 1 + r; peak = Math.max(peak, eq); dd = Math.min(dd, eq / peak - 1); }
    const mean = ret.reduce((a, b) => a + b, 0) / (n || 1); const sd = Math.sqrt(ret.reduce((a, b) => a + (b - mean) ** 2, 0) / (n || 1));
    const w = trades.filter(t => t.ret > 0), l = trades.filter(t => t.ret <= 0);
    const avg = a => a.length ? a.reduce((x, y) => x + y.ret, 0) / a.length : 0;
    return { total: eq - 1, maxDD: dd, sharpe: sd > 0 ? mean / sd * Math.sqrt(252) : 0, trades: trades.length, winRate: trades.length ? w.length / trades.length : 0, avgWin: avg(w), avgLoss: avg(l), expectancy: avg(trades), worst: trades.length ? Math.min(...trades.map(t => t.ret)) : 0, timeInMkt: exposure.reduce((a, b) => a + b, 0) / (n || 1), buyHold: bh };
  }

  function buyHold(open, from, to) { return open[to - 1] / open[from] - 1; }

  // beta-adjusted alpha: net daily - (avg time in market)*benchmark daily; t-stat
  function alphaT(ret, exposure, bench) {
    const n0 = ret.length, beta = exposure.reduce((x, y) => x + y, 0) / (n0 || 1); const a = ret.map((r, i) => r - beta * bench[i]); const n = a.length; if (n < 30) return { alpha: 0, t: 0 };
    const m = a.reduce((x, y) => x + y, 0) / n; const sd = Math.sqrt(a.reduce((x, y) => x + (y - m) ** 2, 0) / (n - 1));
    return { alpha: m * 252, t: sd > 0 ? m / (sd / Math.sqrt(n)) : 0 };
  }

  function verdict(m, at) {
    if (m.trades < 20) return { label: 'TOO FEW TRADES', text: 'Fewer than 20 trades: not enough to say anything.' };
    if (at.alpha <= 0) return { label: 'NO EDGE', text: 'After costs and adjusting for market exposure, no gain over just holding.' };
    if (at.t < 2) return { label: 'UNPROVEN', text: 'Slightly positive, but within what luck produces (t < 2).' };
    return { label: 'POSITIVE ON THIS SAMPLE', text: 'Positive after costs on this sample. Not proof it will continue.' };
  }

  function bootstrapCI(ret, seed, B) {
    const rnd = mulberry32(seed || 1), n = ret.length, out = []; if (!n) return [0, 0];
    for (let b = 0; b < (B || 500); b++) { let s = 0; for (let i = 0; i < n; i++) s += ret[(rnd() * n) | 0]; out.push(s / n * 252); }
    out.sort((a, b) => a - b); return [out[Math.floor(out.length * 0.025)], out[Math.floor(out.length * 0.975)]];
  }

  // Walk-forward: pick params on train by net Sharpe (>=5 trades), apply to next test window.
  function walkForward(bars, key, costBps, train, test) {
    train = train || 756; test = test || 126;
    const open = bars.open, close = bars.close, N = close.length, S = STRATS[key];
    const sigs = S.grid.map(p => S.make(p, close));
    const ret = [], exp = [], bench = [], trades = [], picks = [];
    for (let t0 = 0; t0 + train + 2 <= N; t0 += test) {
      const a = t0, b = t0 + train, e = Math.min(b + test, N);
      let best = -1, bs = -Infinity;
      sigs.forEach((sg, k) => { const r = run(open, sg, a, b, costBps), m = metrics(r.ret, r.exposure, r.trades, 0); if (r.trades.length >= 5 && m.sharpe > bs) { bs = m.sharpe; best = k; } });
      const desired = best < 0 ? new Array(N).fill(0) : sigs[best];
      picks.push({ from: b, param: best < 0 ? 'flat' : S.grid[best].join('/') });
      const r = run(open, desired, b, e, costBps);
      r.ret.forEach((x, i) => { ret.push(x); exp.push(r.exposure[i]); bench.push(open[b + i + 1] / open[b + i] - 1); });
      r.trades.forEach(t => trades.push(t));
    }
    const m = metrics(ret, exp, trades, 0); const bh = bench.reduce((e2, r) => e2 * (1 + r), 1) - 1; m.buyHold = bh;
    const at = alphaT(ret, exp, bench);
    return { ret, exposure: exp, bench, trades, picks, metrics: m, alpha: at, verdict: verdict(m, at), ci: bootstrapCI(ret, 7, 500) };
  }

  // Full result: with costs and with zero costs, both walk-forward.
  function backtest(bars, key, costBps, train, test) {
    const withCost = walkForward(bars, key, costBps, train, test), noCost = walkForward(bars, key, 0, train, test);
    return { withCost, noCost, costDrag: noCost.metrics.total - withCost.metrics.total };
  }

  const api = { STRATS, run, metrics, alphaT, verdict, walkForward, backtest, mulberry32, buyHold, bootstrapCI };
  if (typeof module !== 'undefined') module.exports = api; else root.Engine = api;
})(typeof window !== 'undefined' ? window : this);
