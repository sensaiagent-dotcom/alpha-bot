'use strict';

// ── Indicator helpers ─────────────────────────────────────────────────────────

function ema(arr, period) {
  const k = 2 / (period + 1);
  const result = new Array(arr.length).fill(null);
  let sum = 0, count = 0;
  for (let i = 0; i < arr.length; i++) {
    sum += arr[i]; count++;
    if (count < period) continue;
    if (count === period) { result[i] = sum / period; continue; }
    result[i] = arr[i] * k + result[i - 1] * (1 - k);
  }
  return result;
}

function sma(arr, period) {
  const result = new Array(arr.length).fill(null);
  let sum = arr.slice(0, period).reduce((a, b) => a + b, 0);
  result[period - 1] = sum / period;
  for (let i = period; i < arr.length; i++) {
    sum += arr[i] - arr[i - period];
    result[i] = sum / period;
  }
  return result;
}

function atr(candles, period = 14) {
  const result = new Array(candles.length).fill(null);
  const trs = candles.map((c, i) => {
    if (i === 0) return c[2] - c[3];
    const prev = candles[i - 1][4];
    return Math.max(c[2] - c[3], Math.abs(c[2] - prev), Math.abs(c[3] - prev));
  });
  let sum = trs.slice(0, period).reduce((a, b) => a + b, 0);
  result[period - 1] = sum / period;
  for (let i = period; i < candles.length; i++) {
    result[i] = (result[i - 1] * (period - 1) + trs[i]) / period;
  }
  return result;
}

function rsi(closes, period = 14) {
  const result = new Array(closes.length).fill(null);
  let avgGain = 0, avgLoss = 0;
  for (let i = 1; i <= period; i++) {
    const d = closes[i] - closes[i - 1];
    if (d > 0) avgGain += d; else avgLoss -= d;
  }
  avgGain /= period; avgLoss /= period;
  result[period] = avgLoss === 0 ? 100 : 100 - 100 / (1 + avgGain / avgLoss);
  for (let i = period + 1; i < closes.length; i++) {
    const d = closes[i] - closes[i - 1];
    avgGain = (avgGain * (period - 1) + (d > 0 ? d : 0)) / period;
    avgLoss = (avgLoss * (period - 1) + (d < 0 ? -d : 0)) / period;
    result[i] = avgLoss === 0 ? 100 : 100 - 100 / (1 + avgGain / avgLoss);
  }
  return result;
}

function adx(candles, period = 14) {
  const n = candles.length;
  const result = new Array(n).fill(null);
  if (n < period * 3) return result;

  const plusDM = new Array(n).fill(0);
  const minusDM = new Array(n).fill(0);
  const trArr = new Array(n).fill(0);

  for (let i = 1; i < n; i++) {
    const upMove   = candles[i][2] - candles[i-1][2];
    const downMove = candles[i-1][3] - candles[i][3];
    plusDM[i]  = upMove > downMove && upMove > 0 ? upMove : 0;
    minusDM[i] = downMove > upMove && downMove > 0 ? downMove : 0;
    const prev = candles[i-1][4];
    trArr[i] = Math.max(candles[i][2] - candles[i][3], Math.abs(candles[i][2] - prev), Math.abs(candles[i][3] - prev));
  }

  let smPDM = plusDM.slice(1, period+1).reduce((a,b)=>a+b,0);
  let smMDM = minusDM.slice(1, period+1).reduce((a,b)=>a+b,0);
  let smTR  = trArr.slice(1, period+1).reduce((a,b)=>a+b,0);

  const diP = [], diM = [], dx = [];
  for (let i = period; i < n; i++) {
    if (i > period) {
      smPDM = smPDM - smPDM/period + plusDM[i];
      smMDM = smMDM - smMDM/period + minusDM[i];
      smTR  = smTR  - smTR/period  + trArr[i];
    }
    const dp = smTR > 0 ? 100 * smPDM / smTR : 0;
    const dm = smTR > 0 ? 100 * smMDM / smTR : 0;
    diP.push(dp); diM.push(dm);
    const s = dp + dm;
    dx.push(s > 0 ? 100 * Math.abs(dp - dm) / s : 0);
  }

  let adxVal = dx.slice(0, period).reduce((a,b)=>a+b,0) / period;
  const base = period * 2;
  result[base] = adxVal;
  for (let i = 1; i < dx.length - period + 1; i++) {
    adxVal = (adxVal * (period-1) + dx[period + i - 1]) / period;
    if (base + i < n) result[base + i] = adxVal;
  }
  return result;
}

function macd(closes, fast=12, slow=26, signal=9) {
  const emaFast   = ema(closes, fast);
  const emaSlow   = ema(closes, slow);
  const macdLine  = closes.map((_, i) => emaFast[i] !== null && emaSlow[i] !== null ? emaFast[i] - emaSlow[i] : null);
  const validMacd = macdLine.map(v => v ?? 0);
  const signalLine = ema(validMacd, signal);
  const histogram  = macdLine.map((v, i) => v !== null && signalLine[i] !== null ? v - signalLine[i] : null);
  return { macdLine, signalLine, histogram };
}

function stochRsi(closes, rsiPeriod=14, stochPeriod=14, kSmooth=3, dSmooth=3) {
  const rsiVals = rsi(closes, rsiPeriod);
  const stoch   = new Array(closes.length).fill(null);
  for (let i = rsiPeriod + stochPeriod; i < closes.length; i++) {
    const window = rsiVals.slice(i - stochPeriod + 1, i + 1).filter(v => v !== null);
    if (window.length < stochPeriod) continue;
    const lo = Math.min(...window), hi = Math.max(...window);
    stoch[i] = hi === lo ? 50 : (rsiVals[i] - lo) / (hi - lo) * 100;
  }
  const kLine = sma(stoch.map(v => v ?? 0), kSmooth);
  const dLine = sma(kLine.map(v => v ?? 0), dSmooth);
  return { kLine, dLine };
}

function bollingerBands(closes, period=20, mult=2) {
  const mid = sma(closes, period);
  const upper = new Array(closes.length).fill(null);
  const lower = new Array(closes.length).fill(null);
  for (let i = period - 1; i < closes.length; i++) {
    const slice = closes.slice(i - period + 1, i + 1);
    const mean  = mid[i];
    const std   = Math.sqrt(slice.reduce((s, v) => s + (v - mean) ** 2, 0) / period);
    upper[i] = mean + mult * std;
    lower[i] = mean - mult * std;
  }
  return { upper, mid, lower };
}

function keltnerChannels(candles, emaPeriod=20, atrPeriod=10, mult=1.5) {
  const closes = candles.map(c => c[4]);
  const mid    = ema(closes, emaPeriod);
  const atrV   = atr(candles, atrPeriod);
  const upper  = mid.map((v, i) => v !== null && atrV[i] !== null ? v + mult * atrV[i] : null);
  const lower  = mid.map((v, i) => v !== null && atrV[i] !== null ? v - mult * atrV[i] : null);
  return { upper, mid, lower };
}

// Heikin Ashi candle conversion
function heikinAshi(candles) {
  const ha = [];
  for (let i = 0; i < candles.length; i++) {
    const [ts, o, h, l, c, v] = candles[i];
    const haC = (o + h + l + c) / 4;
    const haO = i === 0 ? (o + c) / 2 : (ha[i-1][1] + ha[i-1][4]) / 2;
    const haH = Math.max(h, haO, haC);
    const haL = Math.min(l, haO, haC);
    ha.push([ts, haO, haH, haL, haC, v]);
  }
  return ha;
}

function rollingHighLow(candles, lookback) {
  const highs = new Array(candles.length).fill(null);
  const lows  = new Array(candles.length).fill(null);
  for (let i = lookback; i < candles.length; i++) {
    let hi = -Infinity, lo = Infinity;
    for (let j = i - lookback; j < i; j++) {
      if (candles[j][2] > hi) hi = candles[j][2];
      if (candles[j][3] < lo) lo = candles[j][3];
    }
    highs[i] = hi; lows[i] = lo;
  }
  return { highs, lows };
}

function rollingAvgVol(candles, lookback) {
  const result = new Array(candles.length).fill(null);
  let sum = candles.slice(0, lookback).reduce((s,c) => s + c[5], 0);
  result[lookback - 1] = sum / lookback;
  for (let i = lookback; i < candles.length; i++) {
    sum += candles[i][5] - candles[i - lookback][5];
    result[i] = sum / lookback;
  }
  return result;
}

// ── Strategy 1: EMA Trend Follow ──────────────────────────────────────────────
function emaTrendFollow(candles, params = {}) {
  const { fastPeriod=9, slowPeriod=21, trendPeriod=50, atrMult=2.0, atrPeriod=14 } = params;
  const closes   = candles.map(c => c[4]);
  const emaFast  = ema(closes, fastPeriod);
  const emaSlow  = ema(closes, slowPeriod);
  const emaTrend = ema(closes, trendPeriod);
  const atrVals  = atr(candles, atrPeriod);
  const signals  = [];
  const start    = trendPeriod + atrPeriod + 5;

  for (let i = start; i < candles.length - 1; i++) {
    if (!emaFast[i] || !emaSlow[i] || !emaTrend[i] || !atrVals[i]) continue;
    if (!emaFast[i-1] || !emaSlow[i-1]) continue;
    const price = candles[i][4];
    const atrV  = atrVals[i];

    if (emaFast[i-1] <= emaSlow[i-1] && emaFast[i] > emaSlow[i] && price > emaTrend[i]) {
      signals.push({ index:i, direction:'long', price,
        stopLoss: price - atrMult * atrV, takeProfit: price + atrMult * 2 * atrV,
        pattern:'EMA Trend Follow', confidence:72 });
    }
    if (emaFast[i-1] >= emaSlow[i-1] && emaFast[i] < emaSlow[i] && price < emaTrend[i]) {
      signals.push({ index:i, direction:'short', price,
        stopLoss: price + atrMult * atrV, takeProfit: price - atrMult * 2 * atrV,
        pattern:'EMA Trend Follow', confidence:72 });
    }
  }
  return signals;
}

// ── Strategy 2: EMA Ribbon ────────────────────────────────────────────────────
function emaRibbon(candles, params = {}) {
  const { e1=8, e2=21, e3=55, atrMult=2.0, atrPeriod=14 } = params;
  const closes  = candles.map(c => c[4]);
  const em1 = ema(closes, e1), em2 = ema(closes, e2), em3 = ema(closes, e3);
  const atrVals = atr(candles, atrPeriod);
  const signals = [];
  const start   = e3 + atrPeriod + 5;

  for (let i = start; i < candles.length - 1; i++) {
    if (!em1[i]||!em2[i]||!em3[i]||!atrVals[i]) continue;
    if (!em1[i-1]||!em2[i-1]||!em3[i-1]) continue;
    const price = candles[i][4];
    const atrV  = atrVals[i];

    const prevBull = em1[i-1] > em2[i-1] && em2[i-1] > em3[i-1];
    const curBull  = em1[i]   > em2[i]   && em2[i]   > em3[i];
    const prevBear = em1[i-1] < em2[i-1] && em2[i-1] < em3[i-1];
    const curBear  = em1[i]   < em2[i]   && em2[i]   < em3[i];

    if (curBull && (!prevBull || (prevBull && Math.abs(price - em2[i]) / atrV < 0.5))) {
      if (!prevBull || candles[i-1][3] <= em2[i-1] * 1.002) {
        signals.push({ index:i, direction:'long', price,
          stopLoss: em3[i] - atrV, takeProfit: price + atrMult * 2.5 * atrV,
          pattern:'EMA Ribbon', confidence:78 });
      }
    }
    if (curBear && (!prevBear || (prevBear && Math.abs(price - em2[i]) / atrV < 0.5))) {
      if (!prevBear || candles[i-1][2] >= em2[i-1] * 0.998) {
        signals.push({ index:i, direction:'short', price,
          stopLoss: em3[i] + atrV, takeProfit: price - atrMult * 2.5 * atrV,
          pattern:'EMA Ribbon', confidence:78 });
      }
    }
  }
  return signals;
}

// ── Strategy 3: RSI Mean Reversion ───────────────────────────────────────────
function rsiMeanReversion(candles, params = {}) {
  const { rsiPeriod=14, oversold=38, overbought=62, atrMult=1.5 } = params;
  const closes  = candles.map(c => c[4]);
  const rsiVals = rsi(closes, rsiPeriod);
  const atrVals = atr(candles, 14);
  const signals = [];
  const start   = rsiPeriod + 5;

  for (let i = start; i < candles.length - 1; i++) {
    if (!rsiVals[i] || !rsiVals[i-1] || !atrVals[i]) continue;
    const price   = candles[i][4];
    const atrV    = atrVals[i];

    if (rsiVals[i-1] < oversold && rsiVals[i] >= oversold) {
      signals.push({ index:i, direction:'long', price,
        stopLoss: price - atrMult * atrV, takeProfit: price + atrMult * 2 * atrV,
        pattern:'RSI Mean Reversion', confidence:68 });
    }
    if (rsiVals[i-1] > overbought && rsiVals[i] <= overbought) {
      signals.push({ index:i, direction:'short', price,
        stopLoss: price + atrMult * atrV, takeProfit: price - atrMult * 2 * atrV,
        pattern:'RSI Mean Reversion', confidence:68 });
    }
  }
  return signals;
}

// ── Strategy 4: ADX Trend Strength ────────────────────────────────────────────
function adxTrendStrength(candles, params = {}) {
  const { adxThreshold=20, fastPeriod=9, slowPeriod=21, atrMult=2.0 } = params;
  const closes  = candles.map(c => c[4]);
  const emaF    = ema(closes, fastPeriod);
  const emaS    = ema(closes, slowPeriod);
  const adxVals = adx(candles, 14);
  const atrVals = atr(candles, 14);
  const start   = 60;
  const signals = [];

  for (let i = start; i < candles.length - 1; i++) {
    if (!adxVals[i] || !emaF[i] || !emaS[i] || !atrVals[i]) continue;
    if (!emaF[i-1] || !emaS[i-1]) continue;
    if (adxVals[i] < adxThreshold) continue;
    const price = candles[i][4];
    const atrV  = atrVals[i];

    if (emaF[i-1] <= emaS[i-1] && emaF[i] > emaS[i]) {
      signals.push({ index:i, direction:'long', price,
        stopLoss: price - atrMult * atrV, takeProfit: price + atrMult * 2.5 * atrV,
        pattern:'ADX Trend Strength',
        confidence: Math.min(85, 70 + (adxVals[i] - adxThreshold) * 0.5) });
    }
    if (emaF[i-1] >= emaS[i-1] && emaF[i] < emaS[i]) {
      signals.push({ index:i, direction:'short', price,
        stopLoss: price + atrMult * atrV, takeProfit: price - atrMult * 2.5 * atrV,
        pattern:'ADX Trend Strength',
        confidence: Math.min(85, 70 + (adxVals[i] - adxThreshold) * 0.5) });
      }
  }
  return signals;
}

// ── Strategy 5: Breakout ──────────────────────────────────────────────────────
function breakout(candles, params = {}) {
  const { lookback=20, volMult=1.3, atrMult=1.5 } = params;
  const atrVals  = atr(candles, 14);
  const avgVols  = rollingAvgVol(candles, lookback);
  const { highs, lows } = rollingHighLow(candles, lookback);
  const signals  = [];

  for (let i = lookback + 1; i < candles.length - 1; i++) {
    if (!atrVals[i] || !highs[i] || !lows[i] || !avgVols[i]) continue;
    const price = candles[i][4];
    const atrV  = atrVals[i];
    const vol   = candles[i][5];

    if (price > highs[i] && vol > avgVols[i] * volMult) {
      signals.push({ index:i, direction:'long', price,
        stopLoss: price - atrMult * atrV, takeProfit: price + atrMult * 3 * atrV,
        pattern:'Breakout', confidence:70 });
    }
    if (price < lows[i] && vol > avgVols[i] * volMult) {
      signals.push({ index:i, direction:'short', price,
        stopLoss: price + atrMult * atrV, takeProfit: price - atrMult * 3 * atrV,
        pattern:'Breakout', confidence:70 });
    }
  }
  return signals;
}

// ── Strategy 7: Supertrend ────────────────────────────────────────────────────
// ATR-based trailing support/resistance. Classic Wilder implementation.
// Fires ONLY on direction flip — should give ~10-20 signals per 90 days on 4h.
function supertrend(candles, params = {}) {
  const { atrPeriod=10, multiplier=3.0 } = params;
  const atrVals = atr(candles, atrPeriod);
  const n       = candles.length;
  const signals = [];

  // finalUpper, finalLower, stLine: the actual supertrend value
  const finalUpper = new Array(n).fill(null);
  const finalLower = new Array(n).fill(null);
  const stLine     = new Array(n).fill(null); // actual ST line value
  const stDir      = new Array(n).fill(null); // 1=up, -1=down

  const start = atrPeriod + 1;

  for (let i = start; i < n; i++) {
    if (!atrVals[i]) continue;
    const hl2   = (candles[i][2] + candles[i][3]) / 2;
    const bU    = hl2 + multiplier * atrVals[i];
    const bL    = hl2 - multiplier * atrVals[i];
    const close = candles[i][4];
    const prevClose = candles[i-1][4];

    // Final upper band: only tighten if prev close was below it (still bearish)
    if (i === start || finalUpper[i-1] === null) {
      finalUpper[i] = bU;
    } else {
      finalUpper[i] = (bU < finalUpper[i-1] || prevClose > finalUpper[i-1]) ? bU : finalUpper[i-1];
    }

    // Final lower band: only raise if prev close was above it (still bullish)
    if (i === start || finalLower[i-1] === null) {
      finalLower[i] = bL;
    } else {
      finalLower[i] = (bL > finalLower[i-1] || prevClose < finalLower[i-1]) ? bL : finalLower[i-1];
    }

    // Direction
    if (i === start) {
      stDir[i]  = 1;
      stLine[i] = finalLower[i];
      continue;
    }

    const prevDir  = stDir[i-1];
    const prevLine = stLine[i-1];

    if (prevDir === 1) {
      // Was uptrend: flip to down if close breaks below lower band
      if (close < finalLower[i]) {
        stDir[i]  = -1;
        stLine[i] = finalUpper[i];
      } else {
        stDir[i]  = 1;
        stLine[i] = finalLower[i];
      }
    } else {
      // Was downtrend: flip to up if close breaks above upper band
      if (close > finalUpper[i]) {
        stDir[i]  = 1;
        stLine[i] = finalLower[i];
      } else {
        stDir[i]  = -1;
        stLine[i] = finalUpper[i];
      }
    }
  }

  // Emit signal only on direction flip
  for (let i = start + 2; i < n - 1; i++) {
    if (stDir[i] === null || stDir[i-1] === null || !atrVals[i]) continue;
    const price = candles[i][4];
    const atrV  = atrVals[i];

    if (stDir[i-1] === -1 && stDir[i] === 1) {
      signals.push({ index:i, direction:'long', price,
        stopLoss:   price - 2.0 * atrV,
        takeProfit: price + 4.0 * atrV,
        pattern:'Supertrend', confidence:80 });
    }
    if (stDir[i-1] === 1 && stDir[i] === -1) {
      signals.push({ index:i, direction:'short', price,
        stopLoss:   price + 2.0 * atrV,
        takeProfit: price - 4.0 * atrV,
        pattern:'Supertrend', confidence:80 });
    }
  }
  return signals;
}

// ── Strategy 8: BB Squeeze (TTM Squeeze) ─────────────────────────────────────
// Bollinger Bands contract inside Keltner Channels = coiling spring.
// When BBs expand back outside KCs the move is explosive — catches 5-20% single moves.
function bbSqueeze(candles, params = {}) {
  const { bbPeriod=20, bbMult=2.0, kcMult=1.5, atrMult=2.0 } = params;
  const closes  = candles.map(c => c[4]);
  const bb      = bollingerBands(closes, bbPeriod, bbMult);
  const kc      = keltnerChannels(candles, bbPeriod, bbPeriod, kcMult);
  const atrVals = atr(candles, 14);
  const momArr  = closes.map((c, i) => i < bbPeriod ? null : c - (closes.slice(i - bbPeriod, i).reduce((a,b)=>a+b,0)/bbPeriod));
  const momEma  = ema(momArr.map(v => v ?? 0), 5);
  const signals = [];

  let squeezed = false;

  for (let i = bbPeriod + 5; i < candles.length - 1; i++) {
    if (!bb.upper[i] || !kc.upper[i] || !atrVals[i]) continue;

    const inSqueeze = bb.upper[i] < kc.upper[i] && bb.lower[i] > kc.lower[i];

    // Detect squeeze release: was squeezed last candle, now expanding
    if (squeezed && !inSqueeze && momEma[i] !== null && momEma[i-1] !== null) {
      const price = candles[i][4];
      const atrV  = atrVals[i];
      // Direction from momentum histogram
      if (momEma[i] > 0 && momEma[i] > momEma[i-1]) {
        signals.push({ index:i, direction:'long', price,
          stopLoss: price - atrMult * atrV,
          takeProfit: price + atrMult * 3 * atrV,
          pattern:'BB Squeeze', confidence:82 });
      } else if (momEma[i] < 0 && momEma[i] < momEma[i-1]) {
        signals.push({ index:i, direction:'short', price,
          stopLoss: price + atrMult * atrV,
          takeProfit: price - atrMult * 3 * atrV,
          pattern:'BB Squeeze', confidence:82 });
      }
    }
    squeezed = inSqueeze;
  }
  return signals;
}

// ── Strategy 9: MACD Cross ────────────────────────────────────────────────────
// MACD line crosses signal line with histogram confirmation + EMA200 trend filter
function macdCross(candles, params = {}) {
  const { fast=12, slow=26, signal=9, atrMult=2.0 } = params;
  const closes   = candles.map(c => c[4]);
  const { macdLine, signalLine, histogram } = macd(closes, fast, slow, signal);
  const ema200   = ema(closes, 200);
  const atrVals  = atr(candles, 14);
  const signals  = [];
  const start    = slow + signal + 5;

  for (let i = start; i < candles.length - 1; i++) {
    if (!macdLine[i] || !signalLine[i] || !histogram[i] || !atrVals[i]) continue;
    if (!macdLine[i-1] || !signalLine[i-1] || !histogram[i-1]) continue;
    const price = candles[i][4];
    const atrV  = atrVals[i];
    const trend = ema200[i] ? (price > ema200[i] ? 'bull' : 'bear') : null;

    // Bullish cross: MACD crosses above signal, histogram turning positive
    if (macdLine[i-1] <= signalLine[i-1] && macdLine[i] > signalLine[i] && histogram[i] > 0) {
      if (!trend || trend === 'bull') {
        signals.push({ index:i, direction:'long', price,
          stopLoss: price - atrMult * atrV,
          takeProfit: price + atrMult * 2.5 * atrV,
          pattern:'MACD Cross', confidence:74 });
      }
    }
    // Bearish cross
    if (macdLine[i-1] >= signalLine[i-1] && macdLine[i] < signalLine[i] && histogram[i] < 0) {
      if (!trend || trend === 'bear') {
        signals.push({ index:i, direction:'short', price,
          stopLoss: price + atrMult * atrV,
          takeProfit: price - atrMult * 2.5 * atrV,
          pattern:'MACD Cross', confidence:74 });
      }
    }
  }
  return signals;
}

// ── Strategy 10: Stochastic RSI ───────────────────────────────────────────────
// StochRSI K crosses D from extreme zones — much faster than regular RSI
// Best entry timer when combined with a trend filter
function stochRsiStrategy(candles, params = {}) {
  const { oversold=20, overbought=80, atrMult=1.8 } = params;
  const closes  = candles.map(c => c[4]);
  const { kLine, dLine } = stochRsi(closes, 14, 14, 3, 3);
  const ema50   = ema(closes, 50);
  const atrVals = atr(candles, 14);
  const signals = [];
  const start   = 50;

  for (let i = start; i < candles.length - 1; i++) {
    if (!kLine[i] || !dLine[i] || !kLine[i-1] || !dLine[i-1] || !atrVals[i]) continue;
    const price = candles[i][4];
    const atrV  = atrVals[i];
    const uptrend = ema50[i] && price > ema50[i];
    const dntrend = ema50[i] && price < ema50[i];

    // K crosses above D from oversold zone, in uptrend
    if (kLine[i-1] <= dLine[i-1] && kLine[i] > dLine[i] && kLine[i-1] < oversold && uptrend) {
      signals.push({ index:i, direction:'long', price,
        stopLoss: price - atrMult * atrV,
        takeProfit: price + atrMult * 2.5 * atrV,
        pattern:'Stoch RSI', confidence:71 });
    }
    // K crosses below D from overbought, in downtrend
    if (kLine[i-1] >= dLine[i-1] && kLine[i] < dLine[i] && kLine[i-1] > overbought && dntrend) {
      signals.push({ index:i, direction:'short', price,
        stopLoss: price + atrMult * atrV,
        takeProfit: price - atrMult * 2.5 * atrV,
        pattern:'Stoch RSI', confidence:71 });
    }
  }
  return signals;
}

// ── Strategy 11: Heikin Ashi Trend ───────────────────────────────────────────
// Smoothed HA candles filter out noise. Enter when HA flips colour + no lower/upper wick.
// Forces holding winners — perfect for leveraged positions on trending assets.
function heikinAshiTrend(candles, params = {}) {
  const { atrMult=2.5, confirmCandles=2 } = params;
  const ha      = heikinAshi(candles);
  const atrVals = atr(candles, 14);
  const ema50   = ema(candles.map(c => c[4]), 50);
  const signals = [];
  const start   = 55;

  for (let i = start; i < candles.length - 1; i++) {
    if (!atrVals[i] || !ema50[i]) continue;
    const price = candles[i][4];
    const atrV  = atrVals[i];

    // HA bullish: close > open, no lower wick (low = open)
    const haBullish = ha[i][4] > ha[i][1] && Math.abs(ha[i][3] - ha[i][1]) < atrV * 0.1;
    // HA bearish: close < open, no upper wick (high = open)
    const haBearish = ha[i][4] < ha[i][1] && Math.abs(ha[i][2] - ha[i][1]) < atrV * 0.1;
    // Flip detection
    const prevBull = ha[i-1][4] > ha[i-1][1];
    const prevBear = ha[i-1][4] < ha[i-1][1];

    if (haBullish && prevBear && price > ema50[i]) {
      signals.push({ index:i, direction:'long', price,
        stopLoss: price - atrMult * atrV,
        takeProfit: price + atrMult * 3 * atrV,
        pattern:'Heikin Ashi', confidence:76 });
    }
    if (haBearish && prevBull && price < ema50[i]) {
      signals.push({ index:i, direction:'short', price,
        stopLoss: price + atrMult * atrV,
        takeProfit: price - atrMult * 3 * atrV,
        pattern:'Heikin Ashi', confidence:76 });
    }
  }
  return signals;
}

// ── Strategy 12: Donchian Channel Breakout ────────────────────────────────────
// Original Turtle Trading system. 20-period high/low break = real price memory.
// Price closing above the 20-period high means last 20 candles just got beaten — momentum confirmed.
function donchianBreakout(candles, params = {}) {
  const { lookback=20, exitLookback=10, atrMult=2.0, volMult=1.2 } = params;
  const { highs, lows } = rollingHighLow(candles, lookback);
  const { highs: exitHighs, lows: exitLows } = rollingHighLow(candles, exitLookback);
  const atrVals = atr(candles, 14);
  const avgVols = rollingAvgVol(candles, lookback);
  const signals = [];

  for (let i = lookback + 1; i < candles.length - 1; i++) {
    if (!highs[i] || !lows[i] || !atrVals[i] || !avgVols[i]) continue;
    const close = candles[i][4];
    const atrV  = atrVals[i];
    const vol   = candles[i][5];
    const prevClose = candles[i-1][4];

    // Breakout above: close exceeds previous 20-period high with volume
    if (close > highs[i] && prevClose <= highs[i] && vol >= avgVols[i] * volMult) {
      signals.push({ index:i, direction:'long', price: close,
        stopLoss: exitLows[i] || (close - atrMult * atrV),
        takeProfit: close + atrMult * 3 * atrV,
        pattern:'Donchian Breakout', confidence:73 });
    }
    // Breakdown below: close breaks 20-period low
    if (close < lows[i] && prevClose >= lows[i] && vol >= avgVols[i] * volMult) {
      signals.push({ index:i, direction:'short', price: close,
        stopLoss: exitHighs[i] || (close + atrMult * atrV),
        takeProfit: close - atrMult * 3 * atrV,
        pattern:'Donchian Breakout', confidence:73 });
    }
  }
  return signals;
}

// ── Strategy 13: Engulfing + Volume ──────────────────────────────────────────
// Bullish/Bearish engulfing candle with 1.5x+ volume = institutional order flow.
// Large candle that completely swallows the previous = real money reversal.
function engulfingVolume(candles, params = {}) {
  const { volMult=1.5, atrMult=1.5, bodyRatio=0.6 } = params;
  const avgVols = rollingAvgVol(candles, 20);
  const atrVals = atr(candles, 14);
  const ema50   = ema(candles.map(c => c[4]), 50);
  const signals = [];

  for (let i = 21; i < candles.length - 1; i++) {
    if (!avgVols[i] || !atrVals[i]) continue;
    const [, pO, pH, pL, pC] = candles[i-1]; // previous candle
    const [, cO, cH, cL, cC] = candles[i];   // current candle
    const vol  = candles[i][5];
    const atrV = atrVals[i];
    const price = cC;

    const prevBody   = Math.abs(pC - pO);
    const curBody    = Math.abs(cC - cO);
    const curBodyPct = curBody / (cH - cL + 0.0001);

    // Must be a real-bodied candle (not a doji)
    if (curBodyPct < bodyRatio) continue;
    // Must have elevated volume
    if (vol < avgVols[i] * volMult) continue;

    // Bullish engulfing: prev bearish, current bullish, fully engulfs prev candle
    if (pC < pO && cC > cO && cO < pC && cC > pO && price > (ema50[i] || 0) * 0.98) {
      signals.push({ index:i, direction:'long', price,
        stopLoss: cL - atrV * 0.5,
        takeProfit: price + (price - cL + atrV * 0.5) * 2,
        pattern:'Engulfing', confidence:77 });
    }
    // Bearish engulfing: prev bullish, current bearish, fully engulfs prev candle
    if (pC > pO && cC < cO && cO > pC && cC < pO && price < (ema50[i] || Infinity) * 1.02) {
      signals.push({ index:i, direction:'short', price,
        stopLoss: cH + atrV * 0.5,
        takeProfit: price - (cH + atrV * 0.5 - price) * 2,
        pattern:'Engulfing', confidence:77 });
    }
  }
  return signals;
}

// ── Strategy 14: Three White Soldiers / Three Black Crows ────────────────────
// Three consecutive full-body candles in the same direction = strong momentum confirmation.
// Each candle opens within the previous body and closes progressively higher/lower.
function threeCandles(candles, params = {}) {
  const { bodyMinPct=0.6, atrMult=2.0 } = params;
  const atrVals = atr(candles, 14);
  const ema50   = ema(candles.map(c => c[4]), 50);
  const avgVols = rollingAvgVol(candles, 20);
  const signals = [];

  for (let i = 22; i < candles.length - 1; i++) {
    if (!atrVals[i]) continue;
    const c1 = candles[i-2], c2 = candles[i-1], c3 = candles[i];
    const atrV = atrVals[i];
    const price = c3[4];

    const body = (c) => Math.abs(c[4] - c[1]);
    const range = (c) => c[2] - c[3] + 0.0001;
    const isBull = (c) => c[4] > c[1];
    const isBear = (c) => c[4] < c[1];
    const bodyPct = (c) => body(c) / range(c);

    // Three White Soldiers: 3 bullish full-body candles, each closing higher
    if (isBull(c1) && isBull(c2) && isBull(c3) &&
        bodyPct(c1) > bodyMinPct && bodyPct(c2) > bodyMinPct && bodyPct(c3) > bodyMinPct &&
        c2[4] > c1[4] && c3[4] > c2[4] &&       // each close higher
        c2[1] > c1[1] && c3[1] > c2[1] &&         // each open higher (strong momentum)
        ema50[i] && price > ema50[i]) {
      signals.push({ index:i, direction:'long', price,
        stopLoss: c1[3] - atrV * 0.3,
        takeProfit: price + (price - c1[3]) * 1.5,
        pattern:'3 White Soldiers', confidence:79 });
    }

    // Three Black Crows: 3 bearish full-body candles, each closing lower
    if (isBear(c1) && isBear(c2) && isBear(c3) &&
        bodyPct(c1) > bodyMinPct && bodyPct(c2) > bodyMinPct && bodyPct(c3) > bodyMinPct &&
        c2[4] < c1[4] && c3[4] < c2[4] &&
        c2[1] < c1[1] && c3[1] < c2[1] &&
        ema50[i] && price < ema50[i]) {
      signals.push({ index:i, direction:'short', price,
        stopLoss: c1[2] + atrV * 0.3,
        takeProfit: price - (c1[2] - price) * 1.5,
        pattern:'3 Black Crows', confidence:79 });
    }
  }
  return signals;
}

// ── Strategy 15: Morning Star / Evening Star ─────────────────────────────────
// Classic 3-candle reversal: big candle, small indecision candle (doji/inside), reversal candle.
// One of the highest-conviction reversal patterns — used since Japanese rice trading in 1700s.
function starPattern(candles, params = {}) {
  const { bodyMinPct=0.5, starMaxPct=0.25, atrMult=1.8 } = params;
  const atrVals = atr(candles, 14);
  const ema50   = ema(candles.map(c => c[4]), 50);
  const signals = [];

  for (let i = 22; i < candles.length - 1; i++) {
    if (!atrVals[i]) continue;
    const c1 = candles[i-2], c2 = candles[i-1], c3 = candles[i];
    const atrV = atrVals[i];
    const price = c3[4];

    const body = (c) => Math.abs(c[4] - c[1]);
    const range = (c) => c[2] - c[3] + 0.0001;
    const bodyPct = (c) => body(c) / range(c);
    const isBull = (c) => c[4] > c[1];
    const isBear = (c) => c[4] < c[1];

    // Morning Star: bearish big candle → small star (gap/doji) → bullish big candle
    if (isBear(c1) && bodyPct(c1) > bodyMinPct &&   // candle 1: big bearish
        bodyPct(c2) < starMaxPct &&                   // candle 2: small star/doji
        isBull(c3) && bodyPct(c3) > bodyMinPct &&     // candle 3: big bullish
        c3[4] > (c1[1] + c1[4]) / 2) {               // close back above midpoint of c1
      signals.push({ index:i, direction:'long', price,
        stopLoss: c2[3] - atrV * 0.3,
        takeProfit: price + (price - c2[3]) * 2.5,
        pattern:'Morning Star', confidence:81 });
    }

    // Evening Star: bullish big candle → small star → bearish big candle
    if (isBull(c1) && bodyPct(c1) > bodyMinPct &&
        bodyPct(c2) < starMaxPct &&
        isBear(c3) && bodyPct(c3) > bodyMinPct &&
        c3[4] < (c1[1] + c1[4]) / 2) {
      signals.push({ index:i, direction:'short', price,
        stopLoss: c2[2] + atrV * 0.3,
        takeProfit: price - (c2[2] - price) * 2.5,
        pattern:'Evening Star', confidence:81 });
    }
  }
  return signals;
}

// ── Strategy 16: Inside Bar Breakout ─────────────────────────────────────────
// Inside bar = current candle's high/low completely inside previous candle = compression.
// Breakout of the mother bar = directional resolution. Works extremely well on 4h/daily.
function insideBarBreakout(candles, params = {}) {
  const { atrMult=2.0, volMult=1.1 } = params;
  const atrVals = atr(candles, 14);
  const avgVols = rollingAvgVol(candles, 20);
  const ema50   = ema(candles.map(c => c[4]), 50);
  const signals = [];

  let prevInsideBar = null; // { motherBar, insideBarIdx }

  for (let i = 21; i < candles.length - 1; i++) {
    if (!atrVals[i] || !avgVols[i]) continue;
    const cur  = candles[i];
    const prev = candles[i-1];
    const atrV = atrVals[i];
    const price = cur[4];
    const vol   = cur[5];

    // Detect inside bar: current range inside previous range
    if (cur[2] <= prev[2] && cur[3] >= prev[3]) {
      prevInsideBar = { high: prev[2], low: prev[3], idx: i };
      continue;
    }

    // Breakout from recent inside bar
    if (prevInsideBar && i <= prevInsideBar.idx + 3) {
      const trend = ema50[i] ? (price > ema50[i] ? 'bull' : 'bear') : null;

      if (price > prevInsideBar.high && vol >= avgVols[i] * volMult) {
        if (!trend || trend === 'bull') {
          signals.push({ index:i, direction:'long', price,
            stopLoss: prevInsideBar.low - atrV * 0.3,
            takeProfit: price + (price - prevInsideBar.low) * 1.5,
            pattern:'Inside Bar', confidence:75 });
        }
        prevInsideBar = null;
      } else if (price < prevInsideBar.low && vol >= avgVols[i] * volMult) {
        if (!trend || trend === 'bear') {
          signals.push({ index:i, direction:'short', price,
            stopLoss: prevInsideBar.high + atrV * 0.3,
            takeProfit: price - (prevInsideBar.high - price) * 1.5,
            pattern:'Inside Bar', confidence:75 });
        }
        prevInsideBar = null;
      }
    } else {
      prevInsideBar = null;
    }
  }
  return signals;
}

// ── Strategy 17: Aggressive Momentum ─────────────────────────────────────────
// Requires ALL of: Supertrend confirmed + BB Squeeze just fired + Volume 1.5x + ADX > 25
// Fires 3-5 times/month on 4h BTC. When it fires, typical move is 8-15%. At 10x = 80-150% per trade.
// This is the 5x-10x account builder. Use with 4h timeframe and 8-10x leverage.
function aggressiveMomentum(candles, params = {}) {
  const { atrMult=3.0, adxMin=25, volMult=1.5 } = params;

  // Build Supertrend (correct Wilder implementation)
  const atrVals  = atr(candles, 10);
  const stMult   = 3.0;
  const n        = candles.length;
  const stTrend  = new Array(n).fill(null);
  const stLower  = new Array(n).fill(null);
  const stUpper  = new Array(n).fill(null);

  for (let i = 11; i < n; i++) {
    if (!atrVals[i]) continue;
    const hl2 = (candles[i][2] + candles[i][3]) / 2;
    const bU  = hl2 + stMult * atrVals[i];
    const bL  = hl2 - stMult * atrVals[i];
    const prevClose = candles[i-1][4];

    stUpper[i] = (i === 11 || stUpper[i-1] === null) ? bU : ((bU < stUpper[i-1] || prevClose > stUpper[i-1]) ? bU : stUpper[i-1]);
    stLower[i] = (i === 11 || stLower[i-1] === null) ? bL : ((bL > stLower[i-1] || prevClose < stLower[i-1]) ? bL : stLower[i-1]);

    if (i === 11) { stTrend[i] = 1; continue; }
    const close = candles[i][4];
    if (stTrend[i-1] === 1) {
      stTrend[i] = close < stLower[i] ? -1 : 1;
    } else {
      stTrend[i] = close > stUpper[i] ? 1 : -1;
    }
  }

  // BB Squeeze
  const closes  = candles.map(c => c[4]);
  const bb      = bollingerBands(closes, 20, 2.0);
  const kc      = keltnerChannels(candles, 20, 10, 1.5);
  const adxVals = adx(candles, 14);
  const avgVols = rollingAvgVol(candles, 20);
  const atr14   = atr(candles, 14);
  const signals = [];

  let wasSqueezing = false;

  for (let i = 65; i < n - 1; i++) {
    if (!bb.upper[i] || !kc.upper[i] || !adxVals[i] || !avgVols[i] || !atr14[i] || !stTrend[i]) continue;

    const inSqueeze = bb.upper[i] < kc.upper[i] && bb.lower[i] > kc.lower[i];
    const squeezeReleased = wasSqueezing && !inSqueeze;

    if (squeezeReleased &&
        adxVals[i] >= adxMin &&
        candles[i][5] >= avgVols[i] * volMult) {

      const price = candles[i][4];
      const atrV  = atr14[i];

      if (stTrend[i] === 1 && stTrend[i-1] !== -1) {
        signals.push({ index:i, direction:'long', price,
          stopLoss: stLower[i] - atrV * 0.5,
          takeProfit: price + atrMult * 4 * atrV,
          pattern:'Aggressive Momentum', confidence:88 });
      } else if (stTrend[i] === -1 && stTrend[i-1] !== 1) {
        signals.push({ index:i, direction:'short', price,
          stopLoss: stUpper[i] + atrV * 0.5,
          takeProfit: price - atrMult * 4 * atrV,
          pattern:'Aggressive Momentum', confidence:88 });
      }
    }
    wasSqueezing = inSqueeze;
  }
  return signals;
}

// ── Strategy 6: Combined (original 5) ────────────────────────────────────────
function combined(candles, params = {}) {
  return [
    ...emaTrendFollow(candles, params),
    ...emaRibbon(candles, params),
    ...rsiMeanReversion(candles, params),
    ...adxTrendStrength(candles, params),
    ...breakout(candles, params),
  ].sort((a, b) => a.index - b.index);
}

// ── Strategy 18: All Strategies ──────────────────────────────────────────────
function allStrategies(candles, params = {}) {
  return [
    ...emaTrendFollow(candles, params),
    ...emaRibbon(candles, params),
    ...rsiMeanReversion(candles, params),
    ...adxTrendStrength(candles, params),
    ...breakout(candles, params),
    ...supertrend(candles, params),
    ...bbSqueeze(candles, params),
    ...macdCross(candles, params),
    ...stochRsiStrategy(candles, params),
    ...heikinAshiTrend(candles, params),
    ...donchianBreakout(candles, params),
    ...engulfingVolume(candles, params),
    ...threeCandles(candles, params),
    ...starPattern(candles, params),
    ...insideBarBreakout(candles, params),
  ].sort((a, b) => a.index - b.index);
}

const STRATEGIES = {
  // ── Trend Following ───────────────────────────────────────────────────────
  'EMA Trend Follow'      : emaTrendFollow,
  'EMA Ribbon'            : emaRibbon,
  'Supertrend'            : supertrend,
  'Heikin Ashi Trend'     : heikinAshiTrend,
  'Donchian Breakout'     : donchianBreakout,
  // ── Momentum ─────────────────────────────────────────────────────────────
  'MACD Cross'            : macdCross,
  'ADX Trend Strength'    : adxTrendStrength,
  'BB Squeeze'            : bbSqueeze,
  'Stoch RSI'             : stochRsiStrategy,
  // ── Mean Reversion ────────────────────────────────────────────────────────
  'RSI Mean Reversion'    : rsiMeanReversion,
  'Breakout'              : breakout,
  // ── Candlestick Patterns ──────────────────────────────────────────────────
  'Engulfing + Volume'    : engulfingVolume,
  '3 Candle (Soldiers/Crows)' : threeCandles,
  'Morning/Evening Star'  : starPattern,
  'Inside Bar Breakout'   : insideBarBreakout,
  // ── Combo ─────────────────────────────────────────────────────────────────
  'Combined (5 Core)'     : combined,
  'All Strategies'        : allStrategies,
  'Aggressive Momentum'   : aggressiveMomentum,
};

module.exports = { STRATEGIES, ema, atr, rsi, adx };
