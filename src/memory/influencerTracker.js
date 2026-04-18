'use strict';
const db = require('../db');

// In-memory cache: handle → { totalSignals, winningSignals, accuracy }
const cache = new Map();

async function load() {
  if (!db.pool) return;
  try {
    const { rows } = await db.query('SELECT handle, total_signals, winning_signals, accuracy, tier FROM influencer_stats');
    for (const row of rows) {
      cache.set(row.handle, {
        tier           : row.tier,
        totalSignals   : row.total_signals,
        winningSignals : row.winning_signals,
        accuracy       : parseFloat(row.accuracy || 0),
      });
    }
  } catch {}
}

async function recordOutcome(handle, won) {
  let entry = cache.get(handle);
  if (!entry) entry = { tier: 2, totalSignals: 0, winningSignals: 0, accuracy: 0.65 };

  entry.totalSignals++;
  if (won) entry.winningSignals++;
  entry.accuracy = entry.winningSignals / entry.totalSignals;
  cache.set(handle, entry);

  // Update DB
  await db.query(
    `UPDATE influencer_stats
     SET total_signals=$1, winning_signals=$2, accuracy=$3, last_updated=NOW()
     WHERE handle=$4`,
    [entry.totalSignals, entry.winningSignals, entry.accuracy, handle]
  ).catch(() => {});
}

function getAccuracy(handle) {
  return cache.get(handle)?.accuracy ?? 0.65; // default 65% if unknown
}

function getTier(handle) {
  return cache.get(handle)?.tier ?? 2;
}

async function getAll() {
  if (db.pool) {
    const { rows } = await db.query('SELECT * FROM influencer_stats ORDER BY tier, accuracy DESC').catch(() => ({ rows: [] }));
    return rows;
  }
  return Array.from(cache.entries()).map(([handle, v]) => ({ handle, ...v }));
}

async function upsert(handle, data) {
  if (db.pool) {
    await db.query(
      `INSERT INTO influencer_stats (handle, name, tier, active, sigs)
       VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (handle) DO UPDATE SET name=$2, tier=$3, active=$4, sigs=$5, last_updated=NOW()`,
      [handle, data.name || handle, data.tier ?? 2, data.active ?? true, data.sigs || []]
    ).catch(() => {});
  }
  cache.set(handle, { tier: data.tier ?? 2, totalSignals: 0, winningSignals: 0, accuracy: 0.65, ...cache.get(handle) });
}

async function remove(handle) {
  cache.delete(handle);
  await db.query('DELETE FROM influencer_stats WHERE handle=$1', [handle]).catch(() => {});
}

// Load on module init
load();

module.exports = { recordOutcome, getAccuracy, getTier, getAll, upsert, remove, load };
