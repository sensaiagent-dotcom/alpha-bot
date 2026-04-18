'use strict';
require('dotenv').config();

module.exports = {
  // ── Mode ────────────────────────────────────────────────────────────────
  mode: process.env.MODE || 'paper',

  // ── Server ──────────────────────────────────────────────────────────────
  port: parseInt(process.env.PORT || '3001', 10),

  // ── Risk Limits ─────────────────────────────────────────────────────────
  minConfluenceScore: parseInt(process.env.MIN_CONFLUENCE_SCORE || '65', 10),
  maxLeverage: parseInt(process.env.MAX_LEVERAGE || '10', 10),
  dailyLossCapPct: parseFloat(process.env.DAILY_LOSS_CAP_PCT || '5'),
  maxOpenExposurePct: parseFloat(process.env.MAX_OPEN_EXPOSURE_PCT || '30'),
  maxPositionSizePct: parseFloat(process.env.MAX_POSITION_SIZE_PCT || '10'),
  maxHoldHours: parseInt(process.env.MAX_HOLD_HOURS || '72', 10),

  // ── External APIs ────────────────────────────────────────────────────────
  binance: {
    apiKey: process.env.BINANCE_API_KEY || '',
    secret: process.env.BINANCE_SECRET || '',
  },
  twitter: {
    bearerToken: process.env.TWITTER_BEARER_TOKEN || '',
  },
  anthropic: {
    apiKey: process.env.ANTHROPIC_API_KEY || '',
    model: 'claude-sonnet-4-6',
  },

  // ── Database ─────────────────────────────────────────────────────────────
  databaseUrl: process.env.DATABASE_URL || '',
  redisUrl: process.env.REDIS_URL || 'redis://localhost:6379',

  // ── Mock Mode flags (auto-enabled when keys are missing) ────────────────
  get mockTwitter() { return !this.twitter.bearerToken; },
  get mockClaude()  { return !this.anthropic.apiKey; },
  get mockBinance() { return !this.binance.apiKey || this.mode === 'paper'; },
  get mockDatabase(){ return !this.databaseUrl; },
};
