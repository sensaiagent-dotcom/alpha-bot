'use strict';
const https = require('https');
const redis = require('../redis');

const REDIS_KEY    = 'alpha:fear_greed:current';
const REDIS_HIST   = 'alpha:fear_greed:history';
const CACHE_TTL_S  = 3600; // refresh every hour

const ZONES = {
  EXTREME_FEAR  : { min: 0,  max: 24,  label: 'Extreme Fear',  bias: 'long',    mult: 1.20 },
  FEAR          : { min: 25, max: 44,  label: 'Fear',          bias: 'long',    mult: 1.10 },
  NEUTRAL       : { min: 45, max: 55,  label: 'Neutral',       bias: 'neutral', mult: 1.00 },
  GREED         : { min: 56, max: 74,  label: 'Greed',         bias: 'short',   mult: 0.90 },
  EXTREME_GREED : { min: 75, max: 100, label: 'Extreme Greed', bias: 'short',   mult: 0.80 },
};

function getZone(value) {
  for (const z of Object.values(ZONES)) {
    if (value >= z.min && value <= z.max) return z;
  }
  return ZONES.NEUTRAL;
}

// Fetch from Alternative.me API (no key, free)
function fetchFromAPI(limit = 1) {
  return new Promise((resolve, reject) => {
    const url = `https://api.alternative.me/fng/?limit=${limit}&format=json`;
    https.get(url, res => {
      let raw = '';
      res.on('data', d => raw += d);
      res.on('end', () => {
        try {
          const json = JSON.parse(raw);
          resolve(json.data || []);
        } catch (e) { reject(e); }
      });
    }).on('error', reject);
  });
}

// Get current F&G (cached in Redis for 1 hour)
async function getCurrent() {
  try {
    const cached = await redis.client.get(REDIS_KEY);
    if (cached) return JSON.parse(cached);

    const data = await fetchFromAPI(1);
    if (!data.length) return defaultValue();
    const entry = {
      value      : parseInt(data[0].value),
      label      : data[0].value_classification,
      zone       : getZone(parseInt(data[0].value)),
      timestamp  : parseInt(data[0].timestamp) * 1000,
    };
    await redis.client.set(REDIS_KEY, JSON.stringify(entry), 'EX', CACHE_TTL_S);
    return entry;
  } catch (e) {
    return defaultValue();
  }
}

// Get historical F&G — returns Map<dateString → value>
// dateString format: 'YYYY-MM-DD'
async function getHistory(days = 365) {
  try {
    // Check Redis cache first
    const cached = await redis.client.get(REDIS_HIST + ':' + days);
    if (cached) return new Map(JSON.parse(cached));

    const data = await fetchFromAPI(Math.min(days, 2000));
    const map  = new Map();
    for (const entry of data) {
      const date = new Date(parseInt(entry.timestamp) * 1000);
      const key  = date.toISOString().slice(0, 10); // YYYY-MM-DD
      map.set(key, parseInt(entry.value));
    }
    // Cache for 6 hours
    await redis.client.set(REDIS_HIST + ':' + days, JSON.stringify([...map]), 'EX', 21600);
    console.log(`[FearGreed] Loaded ${map.size} days of historical data`);
    return map;
  } catch (e) {
    console.log('[FearGreed] Historical fetch failed, no F&G filter for backtest');
    return new Map();
  }
}

// Given a timestamp (ms), get the F&G value from history map
function getValueForDate(historyMap, timestampMs) {
  if (!historyMap || historyMap.size === 0) return null;
  const date = new Date(timestampMs).toISOString().slice(0, 10);
  return historyMap.get(date) ?? null;
}

// How F&G affects a signal:
// Returns { approved, multiplier, reason }
function applyToSignal(fgValue, direction) {
  if (fgValue === null) return { approved: true, multiplier: 1.0, reason: 'F&G N/A' };
  const zone = getZone(fgValue);

  // Extreme Fear → strongly favour longs, penalise shorts
  // Extreme Greed → strongly favour shorts, penalise longs
  if (zone.bias === 'long'  && direction === 'short') return { approved: true, multiplier: 0.70, reason: `F&G ${fgValue} (${zone.label}) — counter-trend short` };
  if (zone.bias === 'short' && direction === 'long')  return { approved: true, multiplier: 0.70, reason: `F&G ${fgValue} (${zone.label}) — counter-trend long` };
  if (zone.bias === 'long'  && direction === 'long')  return { approved: true, multiplier: 1.20, reason: `F&G ${fgValue} (${zone.label}) — confirmed long` };
  if (zone.bias === 'short' && direction === 'short') return { approved: true, multiplier: 1.20, reason: `F&G ${fgValue} (${zone.label}) — confirmed short` };
  return { approved: true, multiplier: 1.0, reason: `F&G ${fgValue} (${zone.label}) — neutral` };
}

function defaultValue() {
  return { value: 50, label: 'Neutral', zone: ZONES.NEUTRAL, timestamp: Date.now() };
}

// Start hourly refresh loop
function startRefresh() {
  getCurrent().then(fg => {
    console.log(`[FearGreed] Current: ${fg.value} — ${fg.label}`);
  }).catch(() => {});
  setInterval(() => {
    redis.client.del(REDIS_KEY).catch(() => {});
    getCurrent().catch(() => {});
  }, CACHE_TTL_S * 1000);
}

module.exports = { getCurrent, getHistory, getValueForDate, applyToSignal, getZone, startRefresh };
