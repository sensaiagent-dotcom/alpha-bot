'use strict';
const cfg = require('../../config/default');

/**
 * Maps confluence score to a leverage tier.
 * Never exceeds the configured MAX_LEVERAGE.
 */
function getLeverage(confluenceScore, signalSource) {
  const cap = cfg.maxLeverage;
  let raw;

  if (signalSource === 'TWEET' && confluenceScore === 999) {
    // Tier 0 bypass — use a capped but elevated leverage
    raw = Math.min(15, cap);
  } else if (confluenceScore >= 80) {
    raw = Math.min(15, cap);       // 15-20x tier, capped by config
  } else if (confluenceScore >= 65) {
    raw = Math.min(10, cap);       // 5-10x tier
  } else {
    raw = Math.min(3, cap);        // single-signal 2-5x tier
  }

  return raw;
}

module.exports = { getLeverage };
