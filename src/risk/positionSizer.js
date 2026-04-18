'use strict';
const cfg = require('../../config/default');

/**
 * Calculates position size as a % of account, scaled by confidence score.
 * Higher confidence → larger size, capped at MAX_POSITION_SIZE_PCT.
 */
function getPositionSizePct(confluenceScore) {
  const max = cfg.maxPositionSizePct;

  // Scale linearly from 3% at score=65 to max% at score=100
  const minScore = 65;
  const minSize  = 3;
  const clamped  = Math.max(minScore, Math.min(100, confluenceScore));
  const fraction = (clamped - minScore) / (100 - minScore);
  const size     = minSize + fraction * (max - minSize);

  return parseFloat(size.toFixed(2));
}

module.exports = { getPositionSizePct };
