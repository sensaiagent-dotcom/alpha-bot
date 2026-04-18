'use strict';
require('dotenv').config();

const cfg = require('./config/default');

async function main() {
  console.log('┌─────────────────────────────────────────┐');
  console.log('│  Alpha Bot v2.0  — AI Trading Terminal  │');
  console.log('└─────────────────────────────────────────┘');
  console.log(`Mode    : ${cfg.mode.toUpperCase()}`);
  console.log(`Twitter : ${cfg.mockTwitter ? 'MOCK' : 'LIVE'}`);
  console.log(`Claude  : ${cfg.mockClaude  ? 'MOCK' : 'LIVE'}`);
  console.log(`Binance : ${cfg.mockBinance ? 'MOCK/PAPER' : 'LIVE'}`);
  console.log(`DB      : ${cfg.mockDatabase ? 'IN-MEMORY' : 'PostgreSQL'}`);
  console.log('');

  // ── Database ─────────────────────────────────────────────────────────────
  const db = require('./src/db');
  await db.connect();

  // ── Redis ─────────────────────────────────────────────────────────────────
  const redis = require('./src/redis');
  await redis.connect();

  // ── Set initial mode in Redis ─────────────────────────────────────────────
  await redis.client.set('alpha:mode', cfg.mode);
  await redis.client.set('alpha:account:state', 'NORMAL');

  // ── Risk Engine ───────────────────────────────────────────────────────────
  const { stopLossManager } = require('./src/risk/stopLossManager');
  const { accountProtection } = require('./src/risk/accountProtection');
  await accountProtection.init();

  // ── Execution Engine ──────────────────────────────────────────────────────
  const { positionTracker } = require('./src/execution/positionTracker');
  await positionTracker.init();
  positionTracker.startPnlUpdater();

  // ── Memory Agent ──────────────────────────────────────────────────────────
  const { marketRegimeDetector } = require('./src/memory/marketRegimeDetector');
  marketRegimeDetector.start();

  // ── Fear & Greed Index ────────────────────────────────────────────────────
  const fearGreed = require('./src/signals/fearGreedIndex');
  fearGreed.startRefresh();

  // ── Signal Engine ─────────────────────────────────────────────────────────
  const signalEngine = require('./src/signals/index');
  signalEngine.on('signal', async (signal) => {
    const { riskEngine } = require('./src/risk/riskEngine');
    const decision = await riskEngine.checkTrade(signal);

    if (decision.approved) {
      const { executionEngine } = require('./src/execution/executionEngine');
      await executionEngine.execute(signal, decision);
    } else {
      console.log(`[RISK] Rejected: ${decision.reason}`);
    }
  });
  await signalEngine.start();

  // ── Stop Loss Monitor ─────────────────────────────────────────────────────
  stopLossManager.start();

  // ── Dashboard API ─────────────────────────────────────────────────────────
  const { startServer } = require('./src/api/server');
  await startServer();

  console.log(`\n✓ Alpha Bot running — dashboard at http://localhost:${cfg.port}`);

  // ── Graceful shutdown ─────────────────────────────────────────────────────
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

async function shutdown() {
  console.log('\nShutting down Alpha Bot...');
  try {
    const redis = require('./src/redis');
    await redis.client.quit();
    const db = require('./src/db');
    await db.pool?.end();
  } catch (_) {}
  process.exit(0);
}

main().catch((err) => {
  console.error('Fatal error:', err);
  process.exit(1);
});
