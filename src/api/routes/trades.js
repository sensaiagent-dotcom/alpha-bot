'use strict';
const { positionTracker }  = require('../../execution/positionTracker');
const { executionEngine }  = require('../../execution/executionEngine');
const db = require('../../db');

async function register(fastify) {
  // GET /api/trades — all open + recent closed
  fastify.get('/api/trades', async () => {
    const open = positionTracker.getAllOpen();
    let closed = [];
    if (db.pool) {
      const { rows } = await db.query(
        "SELECT * FROM trades WHERE status='closed' ORDER BY closed_at DESC LIMIT 50"
      ).catch(() => ({ rows: [] }));
      closed = rows;
    }
    return { open, closed };
  });

  // POST /api/trades/:id/close — manual close
  fastify.post('/api/trades/:id/close', async (req, reply) => {
    const { id } = req.params;
    const trade  = positionTracker.getOpen(id);
    if (!trade) return reply.code(404).send({ error: 'Trade not found' });
    await executionEngine.closeTrade(id, 'manual');
    return { success: true };
  });
}

module.exports = { register };
