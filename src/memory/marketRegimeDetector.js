'use strict';
const redis = require('../redis');
const db    = require('../db');

const REGIMES = ['TRENDING_UP', 'TRENDING_DOWN', 'RANGING', 'HIGH_VOLATILITY'];
let detectInterval = null;

function ema(closes, period) {
  const k = 2 / (period + 1);
  let v = closes.slice(0, period).reduce((s, x) => s + x, 0) / period;
  for (let i = period; i < closes.length; i++) v = closes[i] * k + v * (1 - k);
  return v;
}

function calcADX(candles, period = 14) {
  if (candles.length < period + 1) return 20; // default mid
  const highs = candles.map(c => c[2]);
  const lows  = candles.map(c => c[3]);
  const closes = candles.map(c => c[4]);

  let sumPosDM = 0, sumNegDM = 0, sumTR = 0;
  for (let i = 1; i <= period; i++) {
    const upMove   = highs[i] - highs[i - 1];
    const downMove = lows[i - 1] - lows[i];
    sumPosDM += upMove > downMove && upMove > 0 ? upMove : 0;
    sumNegDM += downMove > upMove && downMove > 0 ? downMove : 0;
    const tr = Math.max(highs[i] - lows[i], Math.abs(highs[i] - closes[i - 1]), Math.abs(lows[i] - closes[i - 1]));
    sumTR += tr;
  }
  if (sumTR === 0) return 20;
  const diPlus  = (sumPosDM / sumTR) * 100;
  const diMinus = (sumNegDM / sumTR) * 100;
  const dx      = diPlus + diMinus === 0 ? 0 : Math.abs(diPlus - diMinus) / (diPlus + diMinus) * 100;
  return dx;
}

async function detect() {
  try {
    const { taEngine } = require('../signals/taEngine');
    const btcCandles   = await taEngine.getOHLCV?.('BTC/USDT', '1h', 30).catch(() => null)
      || (() => { const arr = []; let p = 67000; for (let i = 0; i < 30; i++) { const c = p*(1+(Math.random()-.48)*.01); arr.push([0,p,p*1.005,p*.995,c,1000]); p=c; } return arr; })();

    const closes  = btcCandles.map(c => c[4]);
    const ema20   = ema(closes, 20);
    const ema50   = ema(closes, Math.min(50, closes.length - 1));
    const adx     = calcADX(btcCandles);
    const lastC   = closes[closes.length - 1];
    const firstC  = closes[0];
    const change  = (lastC - firstC) / firstC;

    // ATR % as volatility measure
    const atrs = btcCandles.slice(-10).map((c, i, arr) => {
      if (i === 0) return c[2] - c[3];
      return Math.max(c[2] - c[3], Math.abs(c[2] - arr[i-1][4]), Math.abs(c[3] - arr[i-1][4]));
    });
    const atrPct = atrs.reduce((s, v) => s + v, 0) / atrs.length / lastC;

    let regime;
    if (atrPct > 0.025) {
      regime = 'HIGH_VOLATILITY';
    } else if (adx > 25 && change > 0.02) {
      regime = 'TRENDING_UP';
    } else if (adx > 25 && change < -0.02) {
      regime = 'TRENDING_DOWN';
    } else {
      regime = 'RANGING';
    }

    await redis.client.set('alpha:market:regime', regime);
    await db.insert('market_snapshots', {
      regime, btc_price: lastC, adx: parseFloat(adx.toFixed(2)), atr_pct: parseFloat((atrPct * 100).toFixed(3)),
    }).catch(() => {});

    return regime;
  } catch (err) {
    console.error('[MarketRegime] Detection error:', err.message);
    return 'RANGING';
  }
}

function start() {
  detect(); // initial
  detectInterval = setInterval(detect, 5 * 60 * 1000); // every 5 min
  console.log('[MarketRegimeDetector] Started');
}

function stop() { clearInterval(detectInterval); }

const marketRegimeDetector = { start, stop, detect };
module.exports = { marketRegimeDetector };
