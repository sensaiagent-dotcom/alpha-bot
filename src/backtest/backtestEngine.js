'use strict';
const fetcher    = require('./historicalDataFetcher');
const metrics    = require('./backtestMetrics');
const { STRATEGIES } = require('./strategies');
const fearGreed  = require('../signals/fearGreedIndex');

const FEE      = 0.0004; // 0.04% per side (Binance taker)
const SLIPPAGE = 0.0003; // 0.03% per side

async function run(config, onProgress) {
  const {
    pair       = 'BTC/USDT',
    days       = 365,
    strategy   = 'EMA Trend Follow',
    capital    = 1000,
    leverage   = 3,
    riskPct    = 2,   // % of capital to risk per trade
    interval   = '1h',
  } = config;

  onProgress?.(2);

  // 1. Fetch real Binance candles
  const candles = await fetcher.fetch(pair, days, interval, onProgress);
  if (candles.length < 100) throw new Error('Not enough candle data');
  onProgress?.(85);

  // 2. Generate signals using selected strategy
  const stratFn = STRATEGIES[strategy] || STRATEGIES['EMA Trend Follow'];
  const signals = stratFn(candles, config.params || {});
  console.log(`[Backtest] ${strategy} generated ${signals.length} signals on ${candles.length} candles`);
  onProgress?.(90);

  // 3. Fetch historical Fear & Greed index for the period
  let fgHistory = new Map();
  try {
    fgHistory = await fearGreed.getHistory(days + 10);
    console.log(`[Backtest] F&G history: ${fgHistory.size} days loaded`);
  } catch (e) {}
  onProgress?.(93);

  // 4. Simulate trades with proper risk management
  const trades = simulateTrades(signals, candles, capital, { leverage, riskPct, fgHistory });
  onProgress?.(95);

  // 4. Calculate metrics
  const result = metrics.calculate(trades, capital);
  result.strategy  = strategy;
  result.pair      = pair;
  result.days      = days;
  result.interval  = interval;
  result.capital   = capital;
  result.leverage  = leverage;
  result.riskPct   = riskPct;
  result.candleCount = candles.length;
  onProgress?.(100);

  return result;
}

function simulateTrades(signals, candles, startCapital, { leverage = 3, riskPct = 2, fgHistory = new Map() }) {
  let capital = startCapital;
  const trades = [];
  let openTrade = null; // one trade at a time for clean results

  for (const sig of signals) {
    // Don't open a new trade if one is open and entry index overlaps
    if (openTrade && sig.index <= openTrade.exitIdx) continue;

    // Stop only if fully blown out (capital gone)
    if (capital <= 0) break;

    const entryPrice = sig.price * (1 + SLIPPAGE * (sig.direction === 'long' ? 1 : -1));
    const atrStop    = Math.abs(entryPrice - sig.stopLoss);
    if (atrStop === 0) continue;

    const actualLev = Math.min(leverage, 10);

    // Fear & Greed filter — adjust position size based on market sentiment
    const candleDate = new Date(candles[sig.index][0]).toISOString().slice(0, 10);
    const fgValue    = fgHistory.get(candleDate) ?? null;
    const fgEffect   = fearGreed.applyToSignal(fgValue, sig.direction);
    // multiplier: 1.20 = sentiment confirmed → larger position
    //             0.70 = counter-sentiment → smaller position (still trades but smaller)
    const fgMult     = fgEffect.multiplier;

    // Margin = riskPct% of current capital × F&G multiplier
    const margin      = Math.min(capital * riskPct / 100 * fgMult, capital * 0.20);
    const notional    = margin * actualLev;
    const maxLossUsd  = capital * (riskPct * 2) / 100;

    // Walk forward candles to find exit
    let exitPrice  = entryPrice;
    let exitReason = 'timeout';
    let exitIdx    = sig.index + 1;
    const maxHold  = 72; // 72 candles max hold (3 days on 1h)

    for (let j = sig.index + 1; j < Math.min(sig.index + maxHold, candles.length); j++) {
      const c    = candles[j];
      const mult = sig.direction === 'long' ? 1 : -1;
      const hiVal = sig.direction === 'long' ? c[2] : c[3]; // high for longs, low for shorts
      const loVal = sig.direction === 'long' ? c[3] : c[2];

      // Stop loss hit
      const slHit = sig.direction === 'long' ? loVal <= sig.stopLoss : hiVal >= sig.stopLoss;
      if (slHit) {
        exitPrice  = sig.stopLoss;
        exitReason = 'stop_loss';
        exitIdx    = j;
        break;
      }

      // Take profit hit
      const tpHit = sig.direction === 'long' ? hiVal >= sig.takeProfit : loVal <= sig.takeProfit;
      if (tpHit) {
        exitPrice  = sig.takeProfit;
        exitReason = 'take_profit';
        exitIdx    = j;
        break;
      }

      exitIdx = j;
      exitPrice = c[4]; // update to last close if timeout
    }

    const slippedExit = exitPrice * (1 - SLIPPAGE * (sig.direction === 'long' ? 1 : -1));
    const mult        = sig.direction === 'long' ? 1 : -1;
    const rawPnl      = (slippedExit - entryPrice) / entryPrice * notional * mult;
    const fees        = notional * FEE * 2;
    // Cap loss so a single bad trade can't blow up the account
    const pnl         = Math.max(rawPnl - fees, -maxLossUsd);
    const rr          = atrStop > 0 ? Math.abs(slippedExit - entryPrice) / atrStop : 1;

    capital += pnl;

    openTrade = { exitIdx };

    trades.push({
      pattern   : sig.pattern,
      direction : sig.direction,
      entry     : parseFloat(entryPrice.toFixed(8)),
      exit      : parseFloat(slippedExit.toFixed(8)),
      stopLoss  : parseFloat(sig.stopLoss.toFixed(8)),
      takeProfit: parseFloat(sig.takeProfit.toFixed(8)),
      margin    : parseFloat(margin.toFixed(2)),
      notional  : parseFloat(notional.toFixed(2)),
      leverage  : actualLev,
      fgValue   : fgValue,
      fgLabel   : fgValue !== null ? fearGreed.getZone(fgValue).label : 'N/A',
      pnl       : parseFloat(pnl.toFixed(2)),
      fees      : parseFloat(fees.toFixed(2)),
      rr        : parseFloat(rr.toFixed(2)),
      exitReason,
      holdCandles: exitIdx - sig.index,
      capitalAfter: parseFloat(capital.toFixed(2)),
    });
  }

  return trades;
}

module.exports = { run };
