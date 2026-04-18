'use strict';
const cfg = require('../config/default');

let pool = null;
const inMemoryStore = new Map();

async function connect() {
  if (cfg.mockDatabase) {
    console.log('[DB] Running in-memory (no DATABASE_URL set)');
    return;
  }
  const { Pool } = require('pg');
  pool = new Pool({ connectionString: cfg.databaseUrl });
  await pool.query('SELECT 1');
  console.log('[DB] PostgreSQL connected');
}

async function query(sql, params = []) {
  if (!pool) return { rows: [], rowCount: 0 };
  return pool.query(sql, params);
}

async function insert(table, obj) {
  if (!pool) {
    const id = Date.now();
    const record = { id, ...obj };
    if (!inMemoryStore.has(table)) inMemoryStore.set(table, []);
    inMemoryStore.get(table).push(record);
    return record;
  }
  const keys = Object.keys(obj);
  const vals = Object.values(obj);
  const placeholders = keys.map((_, i) => `$${i + 1}`).join(', ');
  const cols = keys.join(', ');
  const sql = `INSERT INTO ${table} (${cols}) VALUES (${placeholders}) RETURNING *`;
  const { rows } = await pool.query(sql, vals);
  return rows[0];
}

function getInMemory(table) {
  return inMemoryStore.get(table) || [];
}

module.exports = { connect, query, insert, getInMemory, get pool() { return pool; } };
