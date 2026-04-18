'use strict';
const redis = require('../redis');
const { positionTracker }   = require('../execution/positionTracker');
const { accountProtection } = require('../risk/accountProtection');

const AGENTS = [
  'news-edge','arb-scanner','spread-farmer','copy-trader',
  'whale-tracker','pump-sniper','liq-hunter','dex-rebal',
];

const TICKER_PAIRS = [
  { s:'BTC/USDT', base:67000 }, { s:'ETH/USDT', base:3200 }, { s:'SOL/USDT', base:170 },
  { s:'WIF/USDT', base:3.1  }, { s:'BNB/USDT',  base:510 },  { s:'DOGE/USDT', base:0.16 },
  { s:'JUP/USDT', base:0.94 }, { s:'INJ/USDT',  base:38.4 }, { s:'TIA/USDT', base:14.8 },
  { s:'F&G',      base:72   },
];

// Agent state simulation
const agentStats = AGENTS.map(n => ({
  n, pnl: Math.random() * 2000 - 100, trades: Math.floor(Math.random() * 200 + 30),
  wr: Math.floor(Math.random() * 35 + 55), s: Math.random() > 0.2 ? 'active' : 'idle',
}));

// Ticker price simulation
const prices = {};
for (const p of TICKER_PAIRS) prices[p.s] = p.base;

function tickPrices() {
  for (const p of TICKER_PAIRS) {
    if (p.s === 'F&G') continue;
    // 0.3% per tick — large enough to see P&L and chart moving in real-time
    prices[p.s] *= (1 + (Math.random() - 0.5) * 0.006);
  }
}

function buildTickerItems() {
  return TICKER_PAIRS.map(p => {
    const cur  = prices[p.s];
    const base = p.base;
    const pct  = ((cur - base) / base * 100).toFixed(2);
    return { s: p.s, p: cur < 0.01 ? cur.toFixed(8) : cur.toFixed(2), c: (pct > 0 ? '+' : '') + pct + '%', up: pct > 0 };
  });
}

let clients = new Set();
let broadcastInterval = null;

function handleConnection(socket) {
  clients.add(socket);
  socket.on('close', () => clients.delete(socket));
  socket.on('message', (msg) => handleMessage(socket, msg));

  // Send initial state immediately
  sendUpdate(socket);
}

function handleMessage(socket, raw) {
  try {
    const msg = JSON.parse(raw);
    if (msg.type === 'ping') socket.send(JSON.stringify({ type: 'pong' }));
  } catch {}
}

async function buildPayload() {
  tickPrices();

  const trades   = positionTracker.getAllOpen();
  const state    = await accountProtection.getState();
  const dailyPnl = await accountProtection.getDailyPnl();
  const exposure = await accountProtection.getOpenExposure();
  const mode     = (await redis.client.get('alpha:mode')) || 'paper';
  const latency  = Math.floor(35 + Math.random() * 30);

  // Fear & Greed
  let fearGreedData = { value: 50, label: 'Neutral' };
  try {
    const fg = require('../signals/fearGreedIndex');
    fearGreedData = await fg.getCurrent();
  } catch {}

  const hotRaw   = await redis.client.get('alpha:scan:hot_pairs');
  const hotPairs = hotRaw ? JSON.parse(hotRaw) : [];

  // Simulate agent P&L drift
  agentStats.forEach(a => { if (a.s === 'active') a.pnl += (Math.random() - 0.47) * 5; });

  return {
    type    : 'update',
    trades,
    signals : [],
    hotPairs,
    agents  : agentStats,
    account : { state, dailyPnl, openExposure: exposure, latency, mode },
    ticker  : buildTickerItems(),
    fearGreed: fearGreedData,
    ts      : Date.now(),
  };
}

async function sendUpdate(socket) {
  if (socket.readyState !== 1) return;
  const payload = await buildPayload();
  socket.send(JSON.stringify(payload));
}

async function broadcastAll() {
  if (!clients.size) return;
  const payload = await buildPayload();
  const msg     = JSON.stringify(payload);
  for (const ws of clients) {
    if (ws.readyState === 1) ws.send(msg);
  }
}

function startBroadcast() {
  if (broadcastInterval) return;
  broadcastInterval = setInterval(broadcastAll, 1000);
  console.log('[WebSocket] Broadcasting to clients every 1s');
}

function stopBroadcast() {
  clearInterval(broadcastInterval);
}

module.exports = { handleConnection, startBroadcast, stopBroadcast };
