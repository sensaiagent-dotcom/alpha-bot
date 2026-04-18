'use strict';
const redis = require('../../redis');
const { accountProtection } = require('../../risk/accountProtection');
const { positionTracker }   = require('../../execution/positionTracker');
const { executionEngine }   = require('../../execution/executionEngine');

let paused = false;
let signalEngine = null; // set after startup

function setSignalEngine(engine) { signalEngine = engine; }

async function register(fastify) {
  // POST /api/control/pause
  fastify.post('/api/control/pause', async () => {
    paused = true;
    await redis.client.set('alpha:paused', '1');
    return { status: 'paused' };
  });

  // POST /api/control/resume
  fastify.post('/api/control/resume', async () => {
    paused = false;
    await redis.client.set('alpha:paused', '0');
    return { status: 'active' };
  });

  // POST /api/control/stop
  fastify.post('/api/control/stop', async () => {
    paused = true;
    await redis.client.set('alpha:stopped', '1');
    await accountProtection.setState(accountProtection.STATES.EMERGENCY);
    signalEngine?.stop?.();
    return { status: 'stopped' };
  });

  // POST /api/control/closeAll
  fastify.post('/api/control/closeAll', async () => {
    const trades = positionTracker.getAllOpen();
    const results = await Promise.allSettled(
      trades.map(t => executionEngine.closeTrade(t.id, 'manual'))
    );
    return { closed: results.length };
  });

  // POST /api/control/mode — switch live/paper
  fastify.post('/api/control/mode', async (req, reply) => {
    const { mode } = req.body || {};
    if (!['live', 'paper'].includes(mode)) return reply.code(400).send({ error: 'mode must be live or paper' });
    await redis.client.set('alpha:mode', mode);
    return { mode };
  });

  // POST /api/control/resetState — manually reset account protection back to NORMAL
  fastify.post('/api/control/resetState', async () => {
    await accountProtection.setState(accountProtection.STATES.NORMAL);
    await redis.client.set('alpha:account:daily_pnl', '0');
    await redis.client.set('alpha:account:open_exposure', '0');
    await redis.client.set('alpha:cooldown:expires_at', '0');
    console.log('[AccountProtection] State manually reset to NORMAL');
    return { state: 'NORMAL' };
  });

  // GET /api/control/status
  fastify.get('/api/control/status', async () => {
    const mode     = (await redis.client.get('alpha:mode')) || 'paper';
    const state    = await accountProtection.getState();
    const isPaused = (await redis.client.get('alpha:paused')) === '1';
    const dailyPnl = await accountProtection.getDailyPnl();
    const exposure = await accountProtection.getOpenExposure();
    return { mode, state, paused: isPaused, dailyPnl, openExposure: exposure };
  });
}

module.exports = { register, setSignalEngine };
