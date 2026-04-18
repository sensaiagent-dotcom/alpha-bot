'use strict';
const redis = require('../../redis');
const db    = require('../../db');

async function register(fastify) {
  // GET /api/signals — recent signals
  fastify.get('/api/signals', async () => {
    if (db.pool) {
      const { rows } = await db.query(
        'SELECT * FROM signals ORDER BY created_at DESC LIMIT 50'
      ).catch(() => ({ rows: [] }));
      return rows;
    }
    return db.getInMemory('signals').slice(-50).reverse();
  });

  // GET /api/signals/hot — current hot pairs from TA scanner
  fastify.get('/api/signals/hot', async () => {
    const raw = await redis.client.get('alpha:scan:hot_pairs');
    return raw ? JSON.parse(raw) : [];
  });
}

module.exports = { register };
