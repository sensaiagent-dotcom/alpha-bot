'use strict';
const cfg   = require('../../config/default');
const redis = require('../redis');

const ALL_PAIRS = [
  'BTC/USDT','ETH/USDT','SOL/USDT','BNB/USDT','XRP/USDT','DOGE/USDT',
  'AVAX/USDT','LINK/USDT','MATIC/USDT','ARB/USDT','OP/USDT','APT/USDT',
  'SUI/USDT','JUP/USDT','WIF/USDT','BONK/USDT','TIA/USDT','INJ/USDT',
  'SEI/USDT','PYTH/USDT','ENA/USDT','NOT/USDT','W/USDT','BLAST/USDT',
  'ZEC/USDT',
];

// ── Mock OHLCV generator ──────────────────────────────────────────────────────
function genOHLCV(basePrice, n = 50) {
  const candles = [];
  let p = basePrice;
  for (let i = 0; i < n; i++) {
    const o = p;
    const c = o * (1 + (Math.random() - 0.48) * 0.02);
    const h = Math.max(o, c) * (1 + Math.random() * 0.005);
    const l = Math.min(o, c) * (1 - Math.random() * 0.005);
    const v = 1000 + Math.random() * 5000;
    candles.push([Date.now() - (n - i) * 60000, o, h, l, c, v]);
    p = c;
  }
  return candles;
}

const BASE_PRICES = {
  'BTC/USDT': 67000, 'ETH/USDT': 3200, 'SOL/USDT': 170,
  'WIF/USDT': 3.1,   'BNB/USDT': 510,  'DOGE/USDT': 0.16,
  'ZEC/USDT': 322,
};

async function getOHLCV(pair, timeframe = '15m', limit = 50) {
  if (cfg.mockBinance) {
    const base = BASE_PRICES[pair] || 1;
    return genOHLCV(base, limit);
  }
  try {
    const ccxt = require('ccxt');
    const exchange = new ccxt.binanceusdm({ enableRateLimit: true });
    return await exchange.fetchOHLCV(pair, timeframe, undefined, limit);
  } catch {
    return genOHLCV(BASE_PRICES[pair] || 1, limit);
  }
}

// ── EMA helper ────────────────────────────────────────────────────────────────
function ema(closes, period) {
  const k = 2 / (period + 1);
  let emaVal = closes.slice(0, period).reduce((s, v) => s + v, 0) / period;
  const result = [emaVal];
  for (let i = period; i < closes.length; i++) {
    emaVal = closes[i] * k + emaVal * (1 - k);
    result.push(emaVal);
  }
  return result;
}

// ── RSI helper ────────────────────────────────────────────────────────────────
function rsi(closes, period = 14) {
  const gains = [], losses = [];
  for (let i = 1; i < closes.length; i++) {
    const d = closes[i] - closes[i - 1];
    gains.push(d > 0 ? d : 0);
    losses.push(d < 0 ? -d : 0);
  }
  const avgG = gains.slice(0, period).reduce((s, v) => s + v, 0) / period;
  const avgL = losses.slice(0, period).reduce((s, v) => s + v, 0) / period;
  const rs   = avgL === 0 ? 100 : avgG / avgL;
  return 100 - 100 / (1 + rs);
}

// ── 7 Hidden Pattern Detectors ────────────────────────────────────────────────

function detectFundingRateReversion(candles, fundingRate) {
  // Extreme funding rate → expect reversion
  if (fundingRate === null) return null;
  if (fundingRate >= 0.001)  return { pattern: 'Funding Rate Reversion', direction: 'short', confidence: 78 };
  if (fundingRate <= -0.0005) return { pattern: 'Funding Rate Reversion', direction: 'long',  confidence: 78 };
  return null;
}

function detect3CandleReversal(candles) {
  if (candles.length < 6) return null;
  const recent = candles.slice(-4);
  const reds   = recent.slice(0, 3).every(c => c[4] < c[1]); // 3 red candles
  const lastUp = recent[3][4] > recent[3][1];                  // last candle green
  if (reds && lastUp) return { pattern: '3-Candle Reversal', direction: 'long', confidence: 71 };
  return null;
}

function detectOIDivergence(candles, oiChange) {
  if (oiChange === null) return null;
  const closes = candles.map(c => c[4]);
  const priceUp = closes[closes.length - 1] > closes[closes.length - 5];
  // OI rising + price falling = trapped longs → short
  if (oiChange > 0.05 && !priceUp) return { pattern: 'OI/Price Divergence', direction: 'short', confidence: 74 };
  return null;
}

function detectVolumeClimax(candles) {
  const vols   = candles.map(c => c[5]);
  const avgVol = vols.slice(-20).reduce((s, v) => s + v, 0) / 20;
  const lastVol = vols[vols.length - 1];
  if (lastVol > avgVol * 5) {
    const lastClose = candles[candles.length - 1][4];
    const prevClose = candles[candles.length - 2][4];
    return { pattern: 'Volume Climax', direction: lastClose < prevClose ? 'long' : 'short', confidence: 76 };
  }
  return null;
}

function detectEMASqueeze(candles) {
  const closes = candles.map(c => c[4]);
  const ema20  = ema(closes, 20);
  const ema50  = ema(closes, 50);
  if (ema20.length < 3 || ema50.length < 3) return null;

  const diff       = ema20.map((v, i) => Math.abs(v - ema50[i]));
  const avgDiff    = diff.slice(-10).reduce((s, v) => s + v, 0) / 10;
  const recentDiff = diff[diff.length - 1];

  if (recentDiff < avgDiff * 0.5) {
    // Squeeze — expect breakout
    const lastClose = closes[closes.length - 1];
    const lastEma20 = ema20[ema20.length - 1];
    return { pattern: 'EMA Squeeze Breakout', direction: lastClose > lastEma20 ? 'long' : 'short', confidence: 68 };
  }
  return null;
}

function detectWeeklyOpenRespect(candles, weeklyOpen) {
  if (!weeklyOpen) return null;
  const price = candles[candles.length - 1][4];
  const dist  = Math.abs(price - weeklyOpen) / weeklyOpen;
  if (dist < 0.005) {
    return { pattern: 'Weekly Open Respect', direction: price > weeklyOpen ? 'long' : 'short', confidence: 65 };
  }
  return null;
}

function detectRSIDivergence(candles) {
  const closes = candles.map(c => c[4]);
  const rsiVal = rsi(closes);
  // Simple: if RSI < 35 and recent candle is green — hidden bullish divergence
  if (rsiVal < 35 && closes[closes.length - 1] > closes[closes.length - 2]) {
    return { pattern: 'RSI Hidden Divergence', direction: 'long', confidence: 74 };
  }
  if (rsiVal > 65 && closes[closes.length - 1] < closes[closes.length - 2]) {
    return { pattern: 'RSI Hidden Divergence', direction: 'short', confidence: 74 };
  }
  return null;
}

// ── Scan a single pair ────────────────────────────────────────────────────────
async function scanPair(pair) {
  const candles15m = await getOHLCV(pair, '15m', 50);
  const candles4h  = await getOHLCV(pair, '4h',  50);

  // Mock market data
  const fundingRate = cfg.mockBinance ? (Math.random() - 0.5) * 0.002 : null;
  const oiChange    = cfg.mockBinance ? (Math.random() - 0.4) * 0.1  : null;
  const weeklyOpen  = candles4h[0]?.[1] || null;

  const checks = [
    detectFundingRateReversion(candles15m, fundingRate),
    detect3CandleReversal(candles15m),
    detectOIDivergence(candles15m, oiChange),
    detectVolumeClimax(candles15m),
    detectEMASqueeze(candles4h),
    detectWeeklyOpenRespect(candles15m, weeklyOpen),
    detectRSIDivergence(candles15m),
  ];

  return checks.filter(Boolean).map(p => ({ ...p, pair }));
}

// ── Check if entry TA thesis is still valid ───────────────────────────────────
async function checkInvalidation(pair, condition) {
  if (cfg.mockBinance) return false; // never fake-invalidate in paper/mock mode
  try {
    const candles = await getOHLCV(pair, '15m', 30);
    const closes  = candles.map(c => c[4]);
    if (condition.toLowerCase().includes('ema')) {
      const ema20 = ema(closes, 20);
      const ema50 = ema(closes, 50);
      // Bullish thesis invalidated if EMA 20 crosses below EMA 50
      return ema20[ema20.length - 1] < ema50[ema50.length - 1];
    }
    if (condition.toLowerCase().includes('rsi')) {
      return rsi(closes) > 60;
    }
    return false;
  } catch {
    return false;
  }
}

// ── Scan all pairs and publish hot pairs to Redis ────────────────────────────
async function scanAll() {
  const results = [];
  for (const pair of ALL_PAIRS.slice(0, 12)) { // limit per scan cycle
    const signals = await scanPair(pair);
    results.push(...signals);
  }
  await redis.client.set('alpha:scan:hot_pairs', JSON.stringify(results));
  return results;
}

// ── Get current price ─────────────────────────────────────────────────────────
// In-memory price cache — updated by fetchRealPrice, shared across calls
const _priceCache = new Map();

async function fetchRealPrice(pair) {
  try {
    const symbol = pair.replace('/', '');
    const res    = await fetch(`https://api.binance.com/api/v3/ticker/price?symbol=${symbol}`);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data   = await res.json();
    const price  = parseFloat(data.price);
    if (price > 0) _priceCache.set(pair, price);
    return price;
  } catch {
    return _priceCache.get(pair) || BASE_PRICES[pair] || 1;
  }
}

async function getPrice(pair) {
  // Always use real Binance prices — public endpoint, no key needed
  // Falls back to cached → base price only if network is down
  try {
    const symbol = pair.replace('/', '');
    const res    = await fetch(`https://api.binance.com/api/v3/ticker/price?symbol=${symbol}`);
    if (res.ok) {
      const data  = await res.json();
      const price = parseFloat(data.price);
      if (price > 0) {
        _priceCache.set(pair, price);
        return price;
      }
    }
  } catch {}
  // Fallback: cached price or base
  return _priceCache.get(pair) || BASE_PRICES[pair] || 1;
}

const taEngine = { scanPair, scanAll, checkInvalidation, getPrice, getAllPairs: () => ALL_PAIRS };
module.exports = { taEngine };
