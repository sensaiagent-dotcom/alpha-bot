'use strict';
const path = require('path');
const cfg  = require('../../config/default');

async function startServer() {
  const Fastify = require('fastify');
  const fastify = Fastify({ logger: false });

  // ── Plugins ───────────────────────────────────────────────────────────────
  await fastify.register(require('@fastify/cors'), { origin: true });
  await fastify.register(require('@fastify/websocket'));
  await fastify.register(require('@fastify/static'), {
    root  : path.join(__dirname, '..', '..'),
    prefix: '/static/',
  });

  // ── Serve dashboard HTML ──────────────────────────────────────────────────
  fastify.get('/', (req, reply) => {
    reply.header('Cache-Control', 'no-store, no-cache, must-revalidate');
    reply.header('Pragma', 'no-cache');
    reply.sendFile('alpha-bot.html', path.join(__dirname, '..', '..'));
  });

  // ── WebSocket endpoint ────────────────────────────────────────────────────
  const wsHandler = require('./wsHandler');
  fastify.register(async function (fastify) {
    fastify.get('/ws', { websocket: true }, (socket) => {
      wsHandler.handleConnection(socket);
    });
  });
  wsHandler.startBroadcast();

  // ── REST Routes ───────────────────────────────────────────────────────────
  const routes = [
    require('./routes/trades'),
    require('./routes/signals'),
    require('./routes/strategies'),
    require('./routes/influencers'),
    require('./routes/control'),
  ];
  const backtestAPI = require('../backtest/backtestAPI');

  for (const r of routes) await r.register(fastify);
  await backtestAPI.register(fastify);

  // ── Health check ──────────────────────────────────────────────────────────
  fastify.get('/health', () => ({ status: 'ok', ts: Date.now() }));

  // ── Start listening ───────────────────────────────────────────────────────
  await fastify.listen({ port: cfg.port, host: '0.0.0.0' });
  console.log(`[API] Fastify server listening on port ${cfg.port}`);

  return fastify;
}

module.exports = { startServer };
