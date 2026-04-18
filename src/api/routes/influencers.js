'use strict';
const influencerTracker = require('../../memory/influencerTracker');

async function register(fastify) {
  // GET /api/influencers
  fastify.get('/api/influencers', async () => {
    return influencerTracker.getAll();
  });

  // POST /api/influencers
  fastify.post('/api/influencers', async (req, reply) => {
    const { handle, name, tier, sigs } = req.body || {};
    if (!handle) return reply.code(400).send({ error: 'handle required' });
    await influencerTracker.upsert(handle.replace(/^@/, ''), { name: name || handle, tier: tier ?? 2, sigs: sigs || [] });
    return { success: true };
  });

  // PUT /api/influencers/:handle
  fastify.put('/api/influencers/:handle', async (req) => {
    const { handle } = req.params;
    await influencerTracker.upsert(handle, req.body);
    return { success: true };
  });

  // DELETE /api/influencers/:handle
  fastify.delete('/api/influencers/:handle', async (req) => {
    await influencerTracker.remove(req.params.handle);
    return { success: true };
  });
}

module.exports = { register };
