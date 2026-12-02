const E = require('./engine.js');
let fail = 0; const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fail = 1; };

function walk(n, seed, drift, vol) { const r = E.mulberry32(seed); let p = 100; const open = [], close = []; const g = () => { let s = 0; for (let i = 0; i < 12; i++) s += r(); return s - 6; };
  for (let i = 0; i < n; i++) { open.push(p); p *= 1 + drift + vol * g(); close.push(p); } return { open, close }; }

// 1. cost accounting: one round trip, flat prices => net = -(2c) approx
{ const open = [100, 100, 100, 100, 100, 100], desired = [0, 1, 1, 0, 0, 0];
  const r = E.run(open, desired, 0, 6, 10); const net = r.ret.reduce((a, b) => a * (1 + b), 1) - 1;
  ok(r.trades.length === 1 && Math.abs(net + 0.002) < 1e-5, 'round trip costs 2 sides (net ' + (net * 1e4).toFixed(2) + ' bps, trade ' + (r.trades[0].ret * 1e4).toFixed(2) + ')'); }

// 2. no lookahead: truncating future data must not change earlier signals/results
{ const b = walk(1500, 3, 0.0003, 0.01); const full = E.STRATS.sma.make([20, 50], b.close); const cut = E.STRATS.sma.make([20, 50], b.close.slice(0, 1000));
  ok(full.slice(0, 1000).every((v, i) => v === cut[i]), 'signals identical when future is truncated');
  const m = E.STRATS.mr.make([20, 2], b.close), m2 = E.STRATS.mr.make([20, 2], b.close.slice(0, 900)); ok(m.slice(0, 900).every((v, i) => v === m2[i]), 'mean-reversion no lookahead'); }

// 3. null: random walk, count NO-EDGE/UNPROVEN vs positive false positives
{ let pos = 0, tot = 0; for (let s = 1; s <= 60; s++) { const b = walk(1800, s, 0, 0.01); for (const k of ['sma', 'mom', 'mr']) { const r = E.walkForward(b, k, 5); tot++; if (r.verdict.label === 'POSITIVE ON THIS SAMPLE') pos++; } }
  ok(pos / tot < 0.12, 'null false-positive rate ' + (100 * pos / tot).toFixed(1) + '% (' + pos + '/' + tot + ') < 12%'); }

// 4. planted edge: trending regimes (persistent drift) -> momentum should beat after costs
{ let pos = 0, tot = 0; for (let s = 1; s <= 30; s++) { const r = E.mulberry32(s + 500); let p = 100, d = 0; const open = [], close = [];
    for (let i = 0; i < 1800; i++) { if (i % 150 === 0) d = r() < 0.5 ? 0.003 : -0.003; open.push(p); let g = 0; for (let k = 0; k < 12; k++) g += r(); p *= 1 + d + 0.008 * (g - 6); close.push(p); }
    const res = E.walkForward({ open, close }, 'mom', 5); tot++; if (res.alpha.alpha > 0 && res.alpha.t > 2) pos++; }
  ok(pos / tot > 0.6, 'planted trend edge detected ' + pos + '/' + tot); }

process.exit(fail);
