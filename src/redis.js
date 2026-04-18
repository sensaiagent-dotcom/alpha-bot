'use strict';
const cfg = require('../config/default');

// In-memory fallback when Redis is unavailable
const memStore = new Map();
const memExpiry = new Map();

const mockClient = {
  async get(key) {
    if (memExpiry.has(key) && Date.now() > memExpiry.get(key)) {
      memStore.delete(key); memExpiry.delete(key); return null;
    }
    return memStore.get(key) ?? null;
  },
  async set(key, val, ...args) {
    memStore.set(key, String(val));
    // handle EX option
    const exIdx = args.indexOf('EX');
    if (exIdx !== -1) memExpiry.set(key, Date.now() + args[exIdx + 1] * 1000);
    return 'OK';
  },
  async del(key) { memStore.delete(key); return 1; },
  async incrbyfloat(key, n) {
    const cur = parseFloat(memStore.get(key) || '0');
    const next = cur + n;
    memStore.set(key, String(next));
    return next;
  },
  async quit() {},
  on() { return mockClient; },
};

let client = mockClient;

async function connect() {
  if (!cfg.redisUrl || cfg.redisUrl === 'redis://localhost:6379') {
    // Try to connect; fall back to mock if unavailable
    try {
      const Redis = require('ioredis');
      const r = new Redis(cfg.redisUrl, { lazyConnect: true, enableOfflineQueue: false });
      await r.connect();
      client = r;
      console.log('[Redis] Connected');
    } catch {
      console.log('[Redis] Unavailable — using in-memory store');
    }
  } else {
    const Redis = require('ioredis');
    client = new Redis(cfg.redisUrl);
    console.log('[Redis] Connected to', cfg.redisUrl);
  }
}

module.exports = { connect, get client() { return client; } };
