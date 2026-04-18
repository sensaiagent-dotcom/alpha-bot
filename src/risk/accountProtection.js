'use strict';
const cfg   = require('../../config/default');
const redis = require('../redis');

// States: NORMAL → CAUTION → COOLDOWN → EMERGENCY
const STATES = { NORMAL: 'NORMAL', CAUTION: 'CAUTION', COOLDOWN: 'COOLDOWN', EMERGENCY: 'EMERGENCY' };

let consecutiveLosses = 0;

async function init() {
  const existing = await redis.client.get('alpha:account:state');
  if (!existing) await redis.client.set('alpha:account:state', STATES.NORMAL);
  await redis.client.set('alpha:account:daily_pnl', '0');
  await redis.client.set('alpha:account:open_exposure', '0');
  console.log('[AccountProtection] Initialized');
}

async function getState() {
  return (await redis.client.get('alpha:account:state')) || STATES.NORMAL;
}

async function setState(state) {
  await redis.client.set('alpha:account:state', state);
}

async function getDailyPnl() {
  return parseFloat((await redis.client.get('alpha:account:daily_pnl')) || '0');
}

async function addPnl(amount) {
  await redis.client.incrbyfloat('alpha:account:daily_pnl', amount);
  await evaluate();
}

async function getOpenExposure() {
  return parseFloat((await redis.client.get('alpha:account:open_exposure')) || '0');
}

async function addExposure(pct) {
  const v = parseFloat(pct);
  if (isNaN(v)) return;
  await redis.client.incrbyfloat('alpha:account:open_exposure', v);
}

async function removeExposure(pct) {
  const v = parseFloat(pct);
  if (isNaN(v)) return;
  await redis.client.incrbyfloat('alpha:account:open_exposure', -v);
}

async function recordLoss() {
  consecutiveLosses++;
  if (consecutiveLosses >= 3) {
    await setState(STATES.COOLDOWN);
    // Paper/mock mode: 5-minute cooldown. Live mode: 24h cooldown.
    const cooldownMs = cfg.mockBinance ? 5 * 60 * 1000 : 24 * 3600 * 1000;
    const expiry = Date.now() + cooldownMs;
    await redis.client.set('alpha:cooldown:expires_at', String(expiry));
    console.warn(`[AccountProtection] 3 consecutive losses — COOLDOWN for ${cfg.mockBinance ? '5 min (paper)' : '24h (live)'}`);
  }
}

async function recordWin() {
  consecutiveLosses = 0;
}

async function evaluate() {
  const state    = await getState();
  if (state === STATES.EMERGENCY) return; // manual override, don't touch

  const dailyPnl = await getDailyPnl();
  const capPct   = cfg.dailyLossCapPct;

  // Check cooldown expiry
  if (state === STATES.COOLDOWN) {
    const expiry = parseInt((await redis.client.get('alpha:cooldown:expires_at')) || '0', 10);
    if (Date.now() > expiry) {
      await setState(STATES.NORMAL);
      consecutiveLosses = 0;
      console.log('[AccountProtection] Cooldown expired — back to NORMAL');
    }
    return;
  }

  // dailyPnl is negative for losses; capPct is a positive threshold
  // We use account balance % — for simplicity track against a $10k virtual balance
  const balanceRef = 10000;
  const lossPct = (dailyPnl / balanceRef) * 100;

  if (lossPct <= -capPct) {
    await setState(STATES.COOLDOWN);
    const cooldownMs = cfg.mockBinance ? 5 * 60 * 1000 : 24 * 3600 * 1000;
    const expiry = Date.now() + cooldownMs;
    await redis.client.set('alpha:cooldown:expires_at', String(expiry));
    console.warn(`[AccountProtection] Daily loss cap hit — COOLDOWN for ${cfg.mockBinance ? '5 min (paper)' : '24h (live)'}`);
  } else if (lossPct <= -(capPct * 0.4)) {
    await setState(STATES.CAUTION);
  } else if (state === STATES.CAUTION && lossPct > -(capPct * 0.4)) {
    await setState(STATES.NORMAL);
  }
}

async function canTrade() {
  const state = await getState();
  if (state === STATES.COOLDOWN || state === STATES.EMERGENCY) return false;
  const exposure = await getOpenExposure();
  if (exposure >= cfg.maxOpenExposurePct) return false;
  return true;
}

async function getLeverageMultiplier() {
  const state = await getState();
  if (state === STATES.CAUTION) return 0.5; // halve leverage in caution
  return 1.0;
}

const accountProtection = {
  init, getState, setState, getDailyPnl, addPnl,
  getOpenExposure, addExposure, removeExposure,
  recordLoss, recordWin, canTrade, getLeverageMultiplier,
  STATES,
};

module.exports = { accountProtection };
