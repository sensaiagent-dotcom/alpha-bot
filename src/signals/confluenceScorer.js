'use strict';
const fearGreed = require('./fearGreedIndex');

/**
 * Combines tweet + TA + Fear & Greed into a 0-100 score.
 *
 * Component weights:
 *   Tweet quality (Claude score)    35 pts
 *   TA confirmation                 30 pts
 *   Fear & Greed alignment          15 pts  ← NEW
 *   Market regime                   10 pts
 *   Historical pattern performance   7 pts
 *   Time of day                      3 pts
 */
async function score({ tweetResult, taPatterns, regime, influencerAccuracy, hour, direction }) {

  // ── 1. Tweet quality (0-35) ──────────────────────────────────────────────
  let tweetScore = 0;
  if (tweetResult) {
    const raw   = tweetResult.impact || 0;
    const noise = (tweetResult.noiseFlags?.length || 0) * 8;
    tweetScore  = Math.max(0, (raw / 100) * 35 - noise);
  }

  // ── 2. TA confirmation (0-30) ────────────────────────────────────────────
  let taScore = 0;
  if (taPatterns && taPatterns.length > 0) {
    const avgConf  = taPatterns.reduce((s, p) => s + (p.confidence || 65), 0) / taPatterns.length;
    const countBonus = Math.min(taPatterns.length - 1, 3) * 3;
    taScore = (avgConf / 100) * 26 + countBonus;
  }

  // ── 3. Fear & Greed alignment (0-15) ────────────────────────────────────
  let fgScore = 7; // neutral default
  try {
    const fg  = await fearGreed.getCurrent();
    const dir = direction || (taPatterns?.[0]?.direction) || 'long';
    const { multiplier } = fearGreed.applyToSignal(fg.value, dir);
    // multiplier 1.20 → 15pts, 1.0 → 7pts, 0.70 → 0pts
    fgScore = Math.round((multiplier - 0.70) / 0.50 * 15);
    fgScore = Math.max(0, Math.min(15, fgScore));
  } catch {}

  // ── 4. Market regime (0-10) ──────────────────────────────────────────────
  const regimeScore = {
    TRENDING_UP    : 10,
    TRENDING_DOWN  : 8,
    HIGH_VOLATILITY: 6,
    RANGING        : 3,
  }[regime] ?? 5;

  // ── 5. Historical performance (0-7) ─────────────────────────────────────
  const histScore = Math.min(7, (influencerAccuracy || 0.65) * 7);

  // ── 6. Time of day (0-3) ─────────────────────────────────────────────────
  const h = hour ?? new Date().getUTCHours();
  const timeScore = (h >= 0 && h <= 4) || (h >= 13 && h <= 17) ? 3
    : (h >= 8 && h <= 12) ? 2 : 1;

  const total = Math.round(tweetScore + taScore + fgScore + regimeScore + histScore + timeScore);
  return Math.min(100, Math.max(0, total));
}

// Sync version for callers that can't await (passes fg externally)
function scoreSync({ tweetResult, taPatterns, regime, influencerAccuracy, hour, fgValue, direction }) {
  let tweetScore = 0;
  if (tweetResult) {
    const raw  = tweetResult.impact || 0;
    const noise = (tweetResult.noiseFlags?.length || 0) * 8;
    tweetScore = Math.max(0, (raw / 100) * 35 - noise);
  }

  let taScore = 0;
  if (taPatterns && taPatterns.length > 0) {
    const avgConf = taPatterns.reduce((s, p) => s + (p.confidence || 65), 0) / taPatterns.length;
    taScore = (avgConf / 100) * 26 + Math.min(taPatterns.length - 1, 3) * 3;
  }

  let fgScore = 7;
  if (fgValue !== null && fgValue !== undefined) {
    const dir = direction || 'long';
    const { multiplier } = fearGreed.applyToSignal(fgValue, dir);
    fgScore = Math.max(0, Math.min(15, Math.round((multiplier - 0.70) / 0.50 * 15)));
  }

  const regimeScore = { TRENDING_UP:10, TRENDING_DOWN:8, HIGH_VOLATILITY:6, RANGING:3 }[regime] ?? 5;
  const histScore   = Math.min(7, (influencerAccuracy || 0.65) * 7);
  const h = hour ?? new Date().getUTCHours();
  const timeScore   = (h >= 0 && h <= 4) || (h >= 13 && h <= 17) ? 3 : (h >= 8 && h <= 12) ? 2 : 1;

  return Math.min(100, Math.max(0, Math.round(tweetScore + taScore + fgScore + regimeScore + histScore + timeScore)));
}

function resolveDirection(tweetDir, taPatterns, tier) {
  const taDirs = (taPatterns || []).map(p => p.direction);
  if (!tweetDir || tweetDir === 'neutral') return taDirs[0] || 'neutral';
  const taAgreement = taDirs.filter(d => d === tweetDir).length;
  if (taAgreement > 0 || tier <= 1) return tweetDir;
  return taDirs[0] || tweetDir;
}

module.exports = { score, scoreSync, resolveDirection };
