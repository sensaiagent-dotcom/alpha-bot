'use strict';
const cfg               = require('../../config/default');
const { getLeverage }   = require('./leverageManager');
const { getPositionSizePct } = require('./positionSizer');
const { accountProtection }  = require('./accountProtection');

/**
 * Main gate — every signal must pass through this before execution.
 *
 * @param {object} signal
 * @param {string} signal.pair
 * @param {string} signal.direction      'long' | 'short'
 * @param {number} signal.score          0-100 confluence score
 * @param {string} signal.source         'TWEET' | 'TA' | 'COMBO'
 * @param {number} signal.tier           influencer tier (0-3), if tweet
 * @param {number} signal.price          current price
 * @param {string} [signal.taCondition]  TA pattern that fired
 *
 * @returns {Promise<{ approved, reason, leverage, sizePercent, stopLoss }>}
 */
async function checkTrade(signal) {
  const { pair, direction, score, source, tier, price, taCondition } = signal;

  // ── 1. Account protection gate ────────────────────────────────────────────
  const tradeable = await accountProtection.canTrade();
  if (!tradeable) {
    const state    = await accountProtection.getState();
    const exposure = await accountProtection.getOpenExposure();
    const { maxOpenExposurePct } = require('../../config/default');
    if (state === 'NORMAL' && exposure >= maxOpenExposurePct) {
      return reject(`Max exposure reached (${exposure.toFixed(1)}% of ${maxOpenExposurePct}%)`);
    }
    return reject(`Account in ${state} state`);
  }

  // ── 2. Confluence score gate ───────────────────────────────────────────────
  const isTier0Bypass = source === 'TWEET' && tier === 0;
  if (!isTier0Bypass && score < cfg.minConfluenceScore) {
    return reject(`Score ${score} below threshold ${cfg.minConfluenceScore}`);
  }

  // ── 3. Direction must be actionable ───────────────────────────────────────
  if (direction === 'neutral') {
    return reject('Direction is neutral — no trade');
  }

  // ── 4. Calculate leverage (apply caution multiplier if needed) ────────────
  const leverageMult = await accountProtection.getLeverageMultiplier();
  const rawLev = getLeverage(isTier0Bypass ? 999 : score, source);
  const leverage = Math.max(1, Math.floor(rawLev * leverageMult));

  // ── 5. Position size ──────────────────────────────────────────────────────
  const sizePercent = getPositionSizePct(isTier0Bypass ? 85 : score);

  // ── 6. Build 3-layer stop loss + take profit ─────────────────────────────
  // Use ATR-based distance from signal if available, else 1.5% SL / 3% TP
  const slPct = signal.taPatterns?.[0]
    ? Math.abs((signal.price - (signal.taPatterns[0].stopLoss || signal.price * 0.985)) / signal.price)
    : 0.015;
  const clampedSlPct  = Math.max(0.005, Math.min(0.05, slPct)); // 0.5% – 5%
  const slDistancePct = direction === 'long' ? -clampedSlPct : clampedSlPct;
  const tpDistancePct = direction === 'long' ?  clampedSlPct * 2 : -(clampedSlPct * 2); // 2:1 R:R
  const slPrice       = parseFloat((price * (1 + slDistancePct)).toFixed(8));
  const tpPrice       = parseFloat((price * (1 + tpDistancePct)).toFixed(8));

  const stopLoss = {
    price       : slPrice,
    takeProfit  : tpPrice,
    taCondition : taCondition || 'EMA cross opposite',
    newsScore   : tier === 0 ? 90 : 75,
  };

  return {
    approved    : true,
    reason      : `Score ${score} | Lev ${leverage}x | Size ${sizePercent}%`,
    leverage,
    sizePercent,
    stopLoss,
  };
}

function reject(reason) {
  return { approved: false, reason, leverage: 0, sizePercent: 0, stopLoss: null };
}

const riskEngine = { checkTrade };
module.exports = { riskEngine };
