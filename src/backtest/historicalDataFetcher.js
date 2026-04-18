'use strict';

// Fetches real OHLCV from Binance public REST — no API key needed.
// Paginates to get up to 3 years of 1h candles.
// In-memory cache ensures identical data across multiple runs with same settings.

const CACHE = new Map(); // key → candles array (lives for the process lifetime)

const BINANCE_FUTURES = 'https://fapi.binance.com/fapi/v1/klines';
const BINANCE_SPOT    = 'https://api.binance.com/api/v3/klines';

const BASE_PRICES = {
  'BTC/USDT': 67000, 'ETH/USDT': 3200, 'SOL/USDT': 170,
  'BNB/USDT': 510,   'XRP/USDT': 0.62, 'DOGE/USDT': 0.16,
  'WIF/USDT': 3.1,   'INJ/USDT': 38,   'AVAX/USDT': 35,
};

function toSymbol(pair) {
  return pair.replace('/', '').toUpperCase(); // BTC/USDT → BTCUSDT
}

// Generates synthetic data as fallback (random walk, no trend bias)
function generateFallback(pair, days, interval) {
  const msPerCandle = interval === '1h' ? 3600000 : 900000;
  const total = Math.ceil(days * 86400000 / msPerCandle);
  const base = BASE_PRICES[pair] || 100;
  const candles = [];
  let p = base;
  const now = Date.now();
  for (let i = total; i >= 0; i--) {
    const ts = now - i * msPerCandle;
    const o  = p;
    const c  = o * (1 + (Math.random() - 0.5) * 0.04);  // ±2% per candle
    const h  = Math.max(o, c) * (1 + Math.random() * 0.015);
    const l  = Math.min(o, c) * (1 - Math.random() * 0.015);
    const v  = 500 + Math.random() * 3000;
    candles.push([ts, o, h, l, c, v]);
    p = c;
  }
  return candles;
}

// Fetch one page of candles from Binance (max 1000 per request)
async function fetchPage(symbol, interval, startTime, endTime) {
  const params = new URLSearchParams({
    symbol, interval, limit: 1000,
    startTime, endTime,
  });

  // Try futures endpoint first, fall back to spot
  for (const base of [BINANCE_FUTURES, BINANCE_SPOT]) {
    try {
      const res = await fetch(`${base}?${params}`);
      if (!res.ok) continue;
      const rows = await res.json();
      if (Array.isArray(rows) && rows.length > 0) {
        return rows.map(k => [
          k[0],                  // timestamp
          parseFloat(k[1]),      // open
          parseFloat(k[2]),      // high
          parseFloat(k[3]),      // low
          parseFloat(k[4]),      // close
          parseFloat(k[5]),      // volume
        ]);
      }
    } catch (e) {}
  }
  return null;
}

// Main fetch — paginates Binance to get `days` worth of `interval` candles
async function fetchCandles(pair, days, interval = '1h', onProgress) {
  // Cache key — same pair+days+interval always returns the same candle set
  const cacheKey = `${pair}|${days}|${interval}`;
  if (CACHE.has(cacheKey)) {
    console.log(`[Backtest] Cache hit for ${pair} ${days}d ${interval} (${CACHE.get(cacheKey).length} candles)`);
    onProgress?.(85);
    return CACHE.get(cacheKey);
  }

  const sym     = toSymbol(pair);
  const msPerCandle = interval === '1h' ? 3600000 : 900000;
  // Anchor to start of today UTC — fully completed candles only, never changes mid-run
  const endTime   = Math.floor(Date.now() / 86400000) * 86400000;
  const startTime = endTime - days * 86400000;

  const allCandles = [];
  let cursor = startTime;
  let pages = 0;
  const totalPages = Math.ceil((endTime - startTime) / (1000 * msPerCandle));

  while (cursor < endTime - msPerCandle) {
    const pageEnd = Math.min(cursor + 1000 * msPerCandle, endTime);
    const page    = await fetchPage(sym, interval, cursor, pageEnd);

    if (!page || page.length === 0) break;

    allCandles.push(...page);
    cursor = page[page.length - 1][0] + msPerCandle;
    pages++;

    if (onProgress) {
      const pct = Math.min(90, Math.round((pages / totalPages) * 80));
      onProgress(5 + pct);
    }

    // Small delay to respect rate limits
    await new Promise(r => setTimeout(r, 100));
  }

  if (allCandles.length < 50) {
    console.log(`[Backtest] Binance fetch failed for ${pair}, using generated data`);
    const fallback = generateFallback(pair, days, interval);
    CACHE.set(cacheKey, fallback);
    return fallback;
  }

  // Deduplicate by timestamp and sort ascending
  const seen = new Set();
  const deduped = allCandles
    .filter(c => { if (seen.has(c[0])) return false; seen.add(c[0]); return true; })
    .sort((a, b) => a[0] - b[0]);

  console.log(`[Backtest] Fetched ${deduped.length} real ${interval} candles for ${pair} (${days}d) — cached`);
  CACHE.set(cacheKey, deduped);
  return deduped;
}

module.exports = { fetch: fetchCandles };
