'use strict';

// Inline TA helpers (no external deps for backtest)
function ema(closes, period) {
  const k = 2 / (period + 1);
  let v = closes.slice(0, period).reduce((s, x) => s + x, 0) / period;
  const r = [];
  for (let i = period; i < closes.length; i++) { v = closes[i] * k + v * (1 - k); r.push(v); }
  return r;
}

function rsiAt(closes, period = 14) {
  if (closes.length < period + 1) return 50;
  const diffs  = closes.slice(1).map((v, i) => v - closes[i]);
  const recent = diffs.slice(-period);
  const gains  = recent.map(d => d > 0 ? d : 0);
  const losses = recent.map(d => d < 0 ? -d : 0);
  const avgG   = gains.reduce((s, v) => s + v, 0) / period;
  const avgL   = losses.reduce((s, v) => s + v, 0) / period;
  return avgL === 0 ? 100 : 100 - 100 / (1 + avgG / avgL);
}

/**
 * Replay TA signal detection on historical candles.
 * Returns an array of { index, pattern, direction, confidence, price }.
 */
function replay(candles, config = {}) {
  const signals = [];
  const lookback = 55; // need enough history for indicators

  for (let i = lookback; i < candles.length; i++) {
    const slice  = candles.slice(i - lookback, i + 1);
    const closes = slice.map(c => c[4]);
    const highs  = slice.map(c => c[2]);
    const lows   = slice.map(c => c[3]);
    const vols   = slice.map(c => c[5]);
    const price  = closes[closes.length - 1];

    const ema20arr = ema(closes, 20);
    const ema50arr = ema(closes, 50);
    const rsiVal   = rsiAt(closes, 14);
    const ema20    = ema20arr[ema20arr.length - 1];
    const ema50    = ema50arr[ema50arr.length - 1];
    const avgVol   = vols.slice(-20).reduce((s, v) => s + v, 0) / 20;
    const lastVol  = vols[vols.length - 1];

    // Funding rate proxy: use price deviation from EMA50
    const fundingProxy = (price - ema50) / ema50;

    // 1. Funding Rate Reversion
    if (config.hiddenPatterns !== false) {
      if (fundingProxy >= 0.015) signals.push({ index: i, pattern: 'Funding Rate Reversion', direction: 'short', confidence: 78, price });
      if (fundingProxy <= -0.01) signals.push({ index: i, pattern: 'Funding Rate Reversion', direction: 'long',  confidence: 78, price });
    }

    // 2. 3-Candle Reversal
    const lastFour = slice.slice(-4);
    const threeReds = lastFour.slice(0,3).every(c => c[4] < c[1]);
    const lastGreen = lastFour[3][4] > lastFour[3][1];
    if (threeReds && lastGreen) signals.push({ index: i, pattern: '3-Candle Reversal', direction: 'long', confidence: 71, price });

    // 3. Volume Climax
    if (lastVol > avgVol * 5) {
      const dir = closes[closes.length - 1] < closes[closes.length - 2] ? 'long' : 'short';
      signals.push({ index: i, pattern: 'Volume Climax', direction: dir, confidence: 76, price });
    }

    // 4. EMA Squeeze
    const diffs = ema20arr.slice(-10).map((v, j) => Math.abs(v - ema50arr[ema50arr.length - 10 + j]));
    const avgDiff = diffs.reduce((s, v) => s + v, 0) / diffs.length;
    const curDiff = Math.abs(ema20 - ema50);
    if (curDiff < avgDiff * 0.5) {
      signals.push({ index: i, pattern: 'EMA Squeeze Breakout', direction: price > ema20 ? 'long' : 'short', confidence: 68, price });
    }

    // 5. RSI Divergence
    if (rsiVal < 35 && closes[closes.length-1] > closes[closes.length-2]) {
      signals.push({ index: i, pattern: 'RSI Hidden Divergence', direction: 'long', confidence: 74, price });
    }
    if (rsiVal > 65 && closes[closes.length-1] < closes[closes.length-2]) {
      signals.push({ index: i, pattern: 'RSI Hidden Divergence', direction: 'short', confidence: 74, price });
    }
  }

  // Deduplicate: no two signals within 4 candles of each other
  const deduped = [];
  let lastIdx = -10;
  for (const s of signals) {
    if (s.index - lastIdx >= 4) { deduped.push(s); lastIdx = s.index; }
  }

  return deduped;
}

module.exports = { replay };
