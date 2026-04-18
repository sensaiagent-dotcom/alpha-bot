'use strict';

// In-memory pattern stats: patternName → { regime → { wins, total } }
const stats = new Map();

function record(patternName, regime, won) {
  if (!stats.has(patternName)) stats.set(patternName, {});
  const byRegime = stats.get(patternName);
  if (!byRegime[regime]) byRegime[regime] = { wins: 0, total: 0 };
  byRegime[regime].total++;
  if (won) byRegime[regime].wins++;
}

function getWinRate(patternName, regime) {
  const byRegime = stats.get(patternName);
  if (!byRegime?.[regime] || byRegime[regime].total < 5) return 0.65; // not enough data
  const s = byRegime[regime];
  return s.wins / s.total;
}

function getAll() {
  const result = {};
  for (const [name, regimes] of stats.entries()) {
    result[name] = {};
    for (const [regime, s] of Object.entries(regimes)) {
      result[name][regime] = { ...s, winRate: s.total > 0 ? s.wins / s.total : 0 };
    }
  }
  return result;
}

// Confidence multiplier — adjusts TA scores based on past performance
function getConfidenceMultiplier(patternName, regime) {
  const wr = getWinRate(patternName, regime);
  if (wr >= 0.80) return 1.2;
  if (wr >= 0.70) return 1.1;
  if (wr >= 0.50) return 1.0;
  return 0.85; // reduce confidence for under-performing patterns
}

module.exports = { record, getWinRate, getAll, getConfidenceMultiplier };
