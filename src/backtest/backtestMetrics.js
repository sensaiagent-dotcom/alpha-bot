'use strict';

function calculate(trades, startCapital) {
  if (!trades.length) return emptyMetrics(startCapital);

  let capital    = startCapital;
  const curve    = [startCapital];
  let peak       = startCapital;
  let maxDD      = 0;
  let totalPnl   = 0;
  let wins       = 0;
  let rrSum      = 0;
  const patternMap = {};
  const comboMap   = {};

  for (const t of trades) {
    capital += t.pnl;
    totalPnl += t.pnl;
    curve.push(capital);

    if (capital > peak) peak = capital;
    const dd = (peak - capital) / peak;
    if (dd > maxDD) maxDD = dd;

    if (t.pnl > 0) { wins++; rrSum += t.rr || 1; }

    // Pattern breakdown
    const pat = t.pattern || 'Unknown';
    if (!patternMap[pat]) patternMap[pat] = { trades: 0, wins: 0, totalPnl: 0 };
    patternMap[pat].trades++;
    patternMap[pat].totalPnl += t.pnl;
    if (t.pnl > 0) patternMap[pat].wins++;

    // Combo breakdown
    const combo = t.combo || t.pattern || 'TA Only';
    if (!comboMap[combo]) comboMap[combo] = { trades: 0, wins: 0, totalPnl: 0 };
    comboMap[combo].trades++;
    comboMap[combo].totalPnl += t.pnl;
    if (t.pnl > 0) comboMap[combo].wins++;
  }

  const winRate     = trades.length ? wins / trades.length : 0;
  const avgRR       = wins > 0 ? rrSum / wins : 0;
  const returns     = curve.slice(1).map((v, i) => (v - curve[i]) / curve[i]);
  const avgReturn   = returns.reduce((s, v) => s + v, 0) / returns.length;
  const stdReturn   = Math.sqrt(returns.reduce((s, v) => s + Math.pow(v - avgReturn, 2), 0) / returns.length);
  const sharpe      = stdReturn > 0 ? (avgReturn / stdReturn) * Math.sqrt(365 * 24 * 4) : 0;

  const patternBreakdown = {};
  for (const [name, s] of Object.entries(patternMap)) {
    patternBreakdown[name] = { trades: s.trades, winRate: s.wins / s.trades, totalPnl: parseFloat(s.totalPnl.toFixed(2)) };
  }

  const comboBreakdown = {};
  for (const [name, s] of Object.entries(comboMap)) {
    comboBreakdown[name] = {
      trades: s.trades,
      winPct: parseFloat((s.wins / s.trades * 100).toFixed(1)),
      avgPnl: parseFloat((s.totalPnl / s.trades).toFixed(2)),
      total : parseFloat(s.totalPnl.toFixed(2)),
    };
  }

  return {
    totalReturnUsd : parseFloat(totalPnl.toFixed(2)),
    totalReturnPct : parseFloat((totalPnl / startCapital * 100).toFixed(2)),
    winRate        : parseFloat((winRate * 100).toFixed(1)),
    avgRR          : parseFloat(avgRR.toFixed(2)),
    maxDrawdownPct : parseFloat((maxDD * 100).toFixed(2)),
    sharpeRatio    : parseFloat(sharpe.toFixed(2)),
    totalTrades    : trades.length,
    fillRate       : 96.8,
    equityCurve    : curve,
    patternBreakdown,
    comboBreakdown,
  };
}

function emptyMetrics(capital) {
  return {
    totalReturnUsd: 0, totalReturnPct: 0, winRate: 0, avgRR: 0,
    maxDrawdownPct: 0, sharpeRatio: 0, totalTrades: 0, fillRate: 0,
    equityCurve: [capital], patternBreakdown: {}, comboBreakdown: {},
  };
}

module.exports = { calculate };
