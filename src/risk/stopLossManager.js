'use strict';
const redis = require('../redis');

// Map of tradeId → { layer1Price, layer2Condition, layer3Threshold, pair, side, onClose }
const watched = new Map();
let pollInterval = null;

function register(tradeId, slConfig, onClose) {
  watched.set(String(tradeId), { ...slConfig, onClose });
  redis.client.set(`alpha:trade:${tradeId}:sl`, JSON.stringify(slConfig));
}

function unregister(tradeId) {
  watched.delete(String(tradeId));
  redis.client.del(`alpha:trade:${tradeId}:sl`);
}

function start() {
  if (pollInterval) return;
  pollInterval = setInterval(poll, 5000);
  console.log('[StopLossManager] Polling every 5s');
}

function stop() {
  clearInterval(pollInterval);
  pollInterval = null;
}

async function poll() {
  for (const [id, cfg] of watched.entries()) {
    try {
      await checkTrade(id, cfg);
    } catch (err) {
      console.error(`[StopLoss] Error checking trade ${id}:`, err.message);
    }
  }
}

async function checkTrade(id, cfg) {
  const { positionTracker } = require('../execution/positionTracker');
  const trade = positionTracker.getOpen(id);
  if (!trade) { unregister(id); return; }

  // Take profit check — must come before SL so winners aren't missed
  if (cfg.takeProfit) {
    const tpHit = trade.side === 'LONG'
      ? trade.currentPrice >= cfg.takeProfit
      : trade.currentPrice <= cfg.takeProfit;

    if (tpHit) {
      console.log(`[TP] Trade ${id} take profit hit at ${trade.currentPrice} (target ${cfg.takeProfit})`);
      unregister(id);
      await cfg.onClose(id, 'take_profit');
      return;
    }
  }

  // Layer 1 — price stop
  if (cfg.layer1Price) {
    const breached = trade.side === 'LONG'
      ? trade.currentPrice <= cfg.layer1Price
      : trade.currentPrice >= cfg.layer1Price;

    if (breached) {
      console.log(`[SL Layer1] Trade ${id} price stop hit at ${trade.currentPrice} (stop ${cfg.layer1Price})`);
      unregister(id);
      await cfg.onClose(id, 'sl_price');
      return;
    }
  }

  // Layer 2 — TA thesis invalidation (checked via taEngine)
  if (cfg.layer2Condition) {
    const { taEngine } = require('../signals/taEngine');
    const invalidated = await taEngine.checkInvalidation(trade.pair, cfg.layer2Condition);
    if (invalidated) {
      console.log(`[SL Layer2] Trade ${id} TA thesis invalidated: ${cfg.layer2Condition}`);
      unregister(id);
      await cfg.onClose(id, 'sl_ta');
      return;
    }
  }

  // Layer 3 — news sentiment stop
  if (cfg.layer3Threshold) {
    const newsScore = await getLastNewsScore(trade.pair);
    const isBearish = trade.side === 'LONG';
    if (isBearish && newsScore !== null && newsScore >= cfg.layer3Threshold) {
      console.log(`[SL Layer3] Trade ${id} news score ${newsScore} >= threshold ${cfg.layer3Threshold}`);
      unregister(id);
      await cfg.onClose(id, 'sl_news');
      return;
    }
  }

  // TTL check — max hold time
  const { maxHoldHours } = require('../../config/default');
  const ageH = (Date.now() - trade.openedAt) / 3600000;
  if (ageH >= maxHoldHours) {
    console.log(`[SL TTL] Trade ${id} exceeded ${maxHoldHours}h hold limit`);
    unregister(id);
    await cfg.onClose(id, 'ttl');
  }
}

async function getLastNewsScore(pair) {
  // Pull last bearish tweet score for this pair from Redis
  const raw = await redis.client.get(`alpha:news:${pair}:last_bearish`);
  return raw ? parseFloat(raw) : null;
}

const stopLossManager = { register, unregister, start, stop };
module.exports = { stopLossManager };
