'use strict';
const db = require('../../db');

const inMemStrats = [
  { id:1, name:'Balanced Alpha',    cls:'bal',  active:true,  win_rate:'71%', avg_rr:'1:2.3', max_dd:'-8%',  description:'Tweet + TA confluence. Standard risk. All pairs.' },
  { id:2, name:'Aggressive Scalp',  cls:'agg',  active:false, win_rate:'58%', avg_rr:'1:3.1', max_dd:'-18%', description:'High leverage, fast exits. TA-only. BTC/ETH.' },
  { id:3, name:'News Reactive',     cls:'news', active:true,  win_rate:'76%', avg_rr:'1:1.8', max_dd:'-5%',  description:'Tier 0/1 tweets only. Sub-1s execution.' },
  { id:4, name:'Conservative Hold', cls:'con',  active:false, win_rate:'83%', avg_rr:'1:4.2', max_dd:'-4%',  description:'Low leverage, wide stops. Swing trading.' },
];

async function register(fastify) {
  // GET /api/strategies
  fastify.get('/api/strategies', async () => {
    if (db.pool) {
      const { rows } = await db.query('SELECT * FROM strategies ORDER BY id').catch(() => ({ rows: [] }));
      if (rows.length) return rows;
    }
    return inMemStrats;
  });

  // POST /api/strategies — create new
  fastify.post('/api/strategies', async (req, reply) => {
    const data = req.body;
    if (!data?.name) return reply.code(400).send({ error: 'name required' });
    if (db.pool) {
      const row = await db.insert('strategies', {
        name: data.name, description: data.description || '', cls: data.cls || 'custom',
        active: false, win_rate: '-', avg_rr: '-', max_dd: '-',
        config: JSON.stringify(data.config || {}),
      });
      return row;
    }
    const strat = { id: Date.now(), ...data };
    inMemStrats.push(strat);
    return strat;
  });

  // PUT /api/strategies/:id
  fastify.put('/api/strategies/:id', async (req, reply) => {
    const { id } = req.params;
    const data   = req.body;
    if (db.pool) {
      await db.query(
        'UPDATE strategies SET name=$1, description=$2, config=$3, updated_at=NOW() WHERE id=$4',
        [data.name, data.description, JSON.stringify(data.config || {}), id]
      ).catch(() => {});
    }
    const idx = inMemStrats.findIndex(s => String(s.id) === String(id));
    if (idx !== -1) Object.assign(inMemStrats[idx], data);
    return { success: true };
  });

  // DELETE /api/strategies/:id
  fastify.delete('/api/strategies/:id', async (req) => {
    const { id } = req.params;
    await db.query('DELETE FROM strategies WHERE id=$1', [id]).catch(() => {});
    const idx = inMemStrats.findIndex(s => String(s.id) === String(id));
    if (idx !== -1) inMemStrats.splice(idx, 1);
    return { success: true };
  });

  // PUT /api/strategies/:id/activate
  fastify.put('/api/strategies/:id/activate', async (req) => {
    const { id } = req.params;
    await db.query('UPDATE strategies SET active=$1 WHERE id=$2', [true, id]).catch(() => {});
    const s = inMemStrats.find(s => String(s.id) === String(id));
    if (s) s.active = true;
    return { success: true };
  });
}

module.exports = { register };
