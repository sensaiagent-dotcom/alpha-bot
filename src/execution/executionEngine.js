'use strict';
const redis              = require('../redis');
const binanceExecutor    = require('./binanceExecutor');
const { positionTracker } = require('./positionTracker');
const { stopLossManager } = require('../risk/stopLossManager');
const { accountProtection } = require('../risk/accountProtection');
const trancheManager     = require('./trancheManager');
const cfg                = require('../../config/default');

async function execute(signal, decision) {
  const { pair, direction, source, influencer, score } = signal;
  const { leverage, sizePercent, stopLoss } = decision;

  // Determine live vs paper
  const mode = (await redis.client.get('alpha:mode')) || cfg.mode;

  // Get account balance to size the position
  const balance  = await binanceExecutor.fetchBalance();
  const usdtBal  = balance?.total?.USDT || 10000;
  const totalUsd = (usdtBal * sizePercent) / 100;

  // T1 size is 30% of total position
  const t1Usd    = trancheManager.getTrancheSize(totalUsd, 1);
  const side     = direction === 'long' ? 'LONG' : 'SHORT';
  const price    = signal.price;

  // Always use real live price as entry basis — avoids mock/real price mismatch
  const { taEngine } = require('../signals/taEngine');
  const livePrice = await taEngine.getPrice(pair);
  const entryBasis = livePrice > 0 ? livePrice : price;

  // Recalculate SL/TP from real price so stopLossManager can actually trigger
  const slPct = 0.015; // 1.5%
  const tpPct = 0.030; // 3.0% → 2:1 R:R
  stopLoss.price      = parseFloat((entryBasis * (1 + (side === 'LONG' ? -slPct : slPct))).toFixed(8));
  stopLoss.takeProfit = parseFloat((entryBasis * (1 + (side === 'LONG' ?  tpPct : -tpPct))).toFixed(8));

  console.log(`[Execution] ${mode.toUpperCase()} | ${pair} ${side} ${leverage}x | T1=$${t1Usd.toFixed(0)} | entry~$${entryBasis.toFixed(2)} | SL=$${stopLoss.price.toFixed(4)} | TP=$${stopLoss.takeProfit.toFixed(4)}`);

  // Place T1 order
  const order = await binanceExecutor.placeMarketOrder(pair, side === 'LONG' ? 'buy' : 'sell', t1Usd, leverage, entryBasis);

  // Register in position tracker
  const trade = await positionTracker.open({
    pair, side, leverage,
    entryPrice  : order.entryPrice,
    size        : order.size,
    sizeUsd     : totalUsd,   // full position size in USDT
    isPaper     : mode === 'paper' || order.paper,
    source, influencer, score,
    stopLoss,
    sizePercent,
  });

  // Register 3-layer stop loss + take profit monitoring
  stopLossManager.register(trade.id, {
    layer1Price    : stopLoss.price,
    takeProfit     : stopLoss.takeProfit,
    layer2Condition: stopLoss.taCondition,
    layer3Threshold: stopLoss.newsScore,
    pair, side,
  }, (id, reason) => closeTrade(id, reason));

  // Track exposure
  await accountProtection.addExposure(sizePercent);

  // Schedule T2 and T3 tranches
  scheduleScaleIn(trade, totalUsd, stopLoss);

  // Mark signal as acted on
  const db = require('../db');
  db.query("UPDATE signals SET acted_on=true WHERE id=(SELECT id FROM signals WHERE pair=$1 AND acted_on=false ORDER BY created_at DESC LIMIT 1)", [pair]).catch(() => {});

  return trade;
}

function scheduleScaleIn(trade, totalUsd, stopLoss) {
  const { taEngine } = require('../signals/taEngine');
  let t2Done = false, t3Done = false;

  const check = setInterval(async () => {
    const currentPrice = await taEngine.getPrice(trade.pair);
    const state        = positionTracker.getOpen(trade.id);
    if (!state) { clearInterval(check); return; }

    if (!t2Done && trancheManager.checkT2Condition(trade.entryPrice, currentPrice, trade.side)) {
      t2Done = true;
      const t2Usd = trancheManager.getTrancheSize(totalUsd, 2);
      await binanceExecutor.placeMarketOrder(trade.pair, trade.side === 'LONG' ? 'buy' : 'sell', t2Usd, trade.leverage, currentPrice);
      await trancheManager.setTrancheState(trade.id, { t1: true, t2: true, t3: false });
      console.log(`[Tranche] T2 filled for trade ${trade.id} at ${currentPrice}`);
    }

    if (!t3Done && trancheManager.checkT3Condition(trade.entryPrice, currentPrice, trade.side)) {
      t3Done = true;
      const t3Usd = trancheManager.getTrancheSize(totalUsd, 3);
      await binanceExecutor.placeMarketOrder(trade.pair, trade.side === 'LONG' ? 'buy' : 'sell', t3Usd, trade.leverage, currentPrice);
      await trancheManager.setTrancheState(trade.id, { t1: true, t2: true, t3: true });
      console.log(`[Tranche] T3 filled for trade ${trade.id} at ${currentPrice}`);
      clearInterval(check); // all tranches done
    }
  }, 10000);

  // Auto-clear after max hold time
  setTimeout(() => clearInterval(check), cfg.maxHoldHours * 3600 * 1000);
}

async function closeTrade(id, reason) {
  const trade = positionTracker.getOpen(id);
  if (!trade) return;

  const { taEngine }  = require('../signals/taEngine');
  const currentPrice  = await taEngine.getPrice(trade.pair);

  await binanceExecutor.closePosition(trade.pair, trade.side, trade.size);
  const closed = await positionTracker.close(id, reason, currentPrice);

  if (closed) {
    const won = closed.finalPnl > 0;
    await accountProtection.addPnl(closed.finalPnl);
    await accountProtection.removeExposure(trade.sizePercent || 1);
    if (won) await accountProtection.recordWin();
    else     await accountProtection.recordLoss();

    // Log to memory agent
    const { tradeLogger } = require('../memory/tradeLogger');
    tradeLogger.logClose(closed).catch(() => {});

    console.log(`[Trade Closed] ${id} | reason=${reason} | pnl=${closed.finalPnl > 0 ? '+' : ''}$${closed.finalPnl}`);
  }
}

const executionEngine = { execute, closeTrade };
module.exports = { executionEngine };
