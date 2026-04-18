'use strict';
const db    = require('../db');
const redis = require('../redis');

// In-memory cache for fast lookups
const openTrades = new Map();
let nextId = 1;

async function init() {
  // Load open trades from DB on startup
  if (!db.pool) {
    console.log('[PositionTracker] Using in-memory store');
    return;
  }
  try {
    const { rows } = await db.query("SELECT * FROM trades WHERE status = 'open'");
    for (const row of rows) {
      openTrades.set(String(row.id), rowToTrade(row));
      if (row.id >= nextId) nextId = row.id + 1;
    }
    console.log(`[PositionTracker] Loaded ${rows.length} open trades from DB`);
  } catch (err) {
    console.error('[PositionTracker] DB load error:', err.message);
  }
}

function rowToTrade(row) {
  return {
    id            : String(row.id),
    pair          : row.pair,
    side          : row.side,
    leverage      : row.leverage,
    entryPrice    : parseFloat(row.entry_price),
    currentPrice  : parseFloat(row.current_price || row.entry_price),
    size          : parseFloat(row.size),
    tranche       : row.tranche || 1,
    pnl           : parseFloat(row.pnl || 0),
    isPaper       : row.is_paper,
    signalSource  : row.signal_source,
    confluenceScore: row.confluence_score,
    slPrice       : parseFloat(row.sl_price || 0),
    slTaCondition : row.sl_ta_condition,
    slNewsThreshold: row.sl_news_score_threshold,
    status        : row.status,
    openedAt      : new Date(row.opened_at).getTime(),
  };
}

async function open(tradeData) {
  const id = String(nextId++);
  const trade = {
    id,
    pair          : tradeData.pair,
    side          : tradeData.side,
    leverage      : tradeData.leverage,
    entryPrice    : tradeData.entryPrice,
    currentPrice  : tradeData.entryPrice,
    size          : tradeData.size,
    tranche       : 1,
    pnl           : 0,
    isPaper       : tradeData.isPaper ?? true,
    signalSource  : tradeData.source,
    influencerHandle: tradeData.influencer,
    confluenceScore : tradeData.score,
    slPrice        : tradeData.stopLoss?.price,
    takeProfit     : tradeData.stopLoss?.takeProfit,
    slTaCondition  : tradeData.stopLoss?.taCondition,
    slNewsThreshold: tradeData.stopLoss?.newsScore,
    sizePercent   : tradeData.sizePercent || 1,
    sizeUsd       : tradeData.sizeUsd || 0,
    status        : 'open',
    openedAt      : Date.now(),
  };

  openTrades.set(id, trade);

  // Persist to DB
  db.insert('trades', {
    pair                   : trade.pair,
    side                   : trade.side,
    leverage               : trade.leverage,
    entry_price            : trade.entryPrice,
    current_price          : trade.entryPrice,
    size                   : trade.size,
    tranche                : 1,
    pnl                    : 0,
    is_paper               : trade.isPaper,
    signal_source          : trade.signalSource,
    influencer_handle      : trade.influencerHandle || null,
    confluence_score       : trade.confluenceScore,
    sl_price               : trade.slPrice,
    sl_ta_condition        : trade.slTaCondition,
    sl_news_score_threshold: trade.slNewsThreshold,
    status                 : 'open',
  }).then(row => {
    if (row?.id) {
      // Update in-memory ID with DB ID
      openTrades.delete(id);
      trade.id = String(row.id);
      openTrades.set(trade.id, trade);
    }
  }).catch(() => {});

  await redis.client.set(`alpha:trade:${id}:tranches`, JSON.stringify({ t1: true, t2: false, t3: false }));

  return trade;
}

async function updatePrice(id, currentPrice) {
  const trade = openTrades.get(String(id));
  if (!trade) return;

  trade.currentPrice = currentPrice;
  const mult = trade.side === 'LONG' ? 1 : -1;
  trade.pnl  = parseFloat(((currentPrice - trade.entryPrice) * trade.size * trade.leverage * mult).toFixed(2));

  // Update DB in background
  db.query('UPDATE trades SET current_price=$1, pnl=$2 WHERE id=$3', [currentPrice, trade.pnl, id]).catch(() => {});
}

async function close(id, reason, closePrice) {
  const trade = openTrades.get(String(id));
  if (!trade) return null;

  const mult = trade.side === 'LONG' ? 1 : -1;
  const finalPnl = parseFloat(((closePrice - trade.entryPrice) * trade.size * trade.leverage * mult).toFixed(2));
  trade.pnl    = finalPnl;
  trade.status = 'closed';

  openTrades.delete(String(id));

  await db.query(
    `UPDATE trades SET status='closed', pnl=$1, current_price=$2, closed_at=NOW(), close_reason=$3 WHERE id=$4`,
    [finalPnl, closePrice, reason, id]
  ).catch(() => {});

  await redis.client.del(`alpha:trade:${id}:sl`);
  await redis.client.del(`alpha:trade:${id}:tranches`);

  return { ...trade, finalPnl, closePrice, reason };
}

function getOpen(id) { return openTrades.get(String(id)) || null; }
function getAllOpen()  { return Array.from(openTrades.values()); }

// Start real-time P&L update loop
function startPnlUpdater() {
  setInterval(async () => {
    for (const trade of openTrades.values()) {
      const { taEngine } = require('../signals/taEngine');
      const price = await taEngine.getPrice(trade.pair);
      await updatePrice(trade.id, price);
    }
  }, 2000);
}

const positionTracker = { init, open, updatePrice, close, getOpen, getAllOpen, startPnlUpdater };
module.exports = { positionTracker };
