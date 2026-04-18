'use strict';
const https        = require('https');
const { EventEmitter } = require('events');
const cfg          = require('../../config/default');

const MOCK_TWEETS = [
  { handle: 'elonmusk',        tier: 0, text: 'Bitcoin is the future of money. $BTC', pair: 'BTC/USDT' },
  { handle: 'WatcherGuru',     tier: 1, text: 'BREAKING: Binance to list $WIF perpetual futures', pair: 'WIF/USDT' },
  { handle: 'lookonchain',     tier: 1, text: 'Whale wallet just accumulated 8,400 BTC at $67K', pair: 'BTC/USDT' },
  { handle: 'CryptoKaleo',     tier: 2, text: 'ETH looking very strong on 4H. Expecting continuation to $3,500', pair: 'ETH/USDT' },
  { handle: 'WalterBloomberg', tier: 1, text: 'Fed officials signal pause on rate hikes — risk assets bullish', pair: 'BTC/USDT' },
  { handle: 'VitalikButerin',  tier: 0, text: 'Excited about Ethereum L2 progress. Big things coming to ETH', pair: 'ETH/USDT' },
  { handle: 'saylor',          tier: 0, text: 'MicroStrategy acquired another 214 BTC at $67,500 average price', pair: 'BTC/USDT' },
  { handle: 'cz_binance',      tier: 0, text: 'We are listing $SOL perpetuals tomorrow. Very excited.', pair: 'SOL/USDT' },
  { handle: 'ki_young_ju',     tier: 2, text: 'Exchange BTC outflows at 3-month high — accumulation signal', pair: 'BTC/USDT' },
];

// Known crypto influencers to watch by default
const DEFAULT_HANDLES = [
  'elonmusk','saylor','cz_binance','VitalikButerin','WatcherGuru',
  'lookonchain','CryptoKaleo','WalterBloomberg','ki_young_ju',
  'AltcoinGordon','CryptoBanter','RaoulGMI','CryptoWendyO',
];

class TweetListener extends EventEmitter {
  constructor() {
    super();
    this._mockInterval = null;
    this._req          = null;
    this._reconnectTimer = null;
  }

  async start() {
    if (cfg.mockTwitter) {
      this._startMock();
    } else {
      await this._startLive();
    }
  }

  _startMock() {
    console.log('[TweetListener] Mock mode — emitting fake tweets every 20s');
    const emit = () => {
      const t = MOCK_TWEETS[Math.floor(Math.random() * MOCK_TWEETS.length)];
      this.emit('tweet', { id: String(Date.now()), handle: t.handle, tier: t.tier, text: t.text, pair: t.pair, timestamp: new Date().toISOString() });
    };
    emit();
    this._mockInterval = setInterval(emit, 20000);
  }

  async _startLive() {
    console.log('[TweetListener] Connecting to X API v2 filtered stream...');
    try {
      const handles = await this._getWatchedHandles();
      await this._deleteOldRules();
      await this._addRules(handles);
      this._openStream();
    } catch (err) {
      console.error('[TweetListener] X API setup error:', err.message, '— falling back to mock');
      this._startMock();
    }
  }

  async _getWatchedHandles() {
    try {
      const db = require('../db');
      if (!db.pool) return DEFAULT_HANDLES;
      const { rows } = await db.query('SELECT handle FROM influencer_stats WHERE active = true');
      return rows.length ? rows.map(r => r.handle) : DEFAULT_HANDLES;
    } catch {
      return DEFAULT_HANDLES;
    }
  }

  async _apiRequest(method, path, body) {
    return new Promise((resolve, reject) => {
      const data = body ? JSON.stringify(body) : null;
      const opts = {
        hostname: 'api.twitter.com',
        path,
        method,
        headers: {
          'Authorization': `Bearer ${cfg.twitter.bearerToken}`,
          'Content-Type': 'application/json',
          ...(data ? { 'Content-Length': Buffer.byteLength(data) } : {}),
        },
      };
      const req = https.request(opts, res => {
        let raw = '';
        res.on('data', d => raw += d);
        res.on('end', () => {
          if (res.statusCode >= 400) return reject(new Error(`X API ${res.statusCode}: ${raw}`));
          try { resolve(JSON.parse(raw)); } catch { resolve(raw); }
        });
      });
      req.on('error', reject);
      if (data) req.write(data);
      req.end();
    });
  }

  async _deleteOldRules() {
    const res = await this._apiRequest('GET', '/2/tweets/search/stream/rules');
    const ids  = (res.data || []).map(r => r.id);
    if (ids.length) {
      await this._apiRequest('POST', '/2/tweets/search/stream/rules', { delete: { ids } });
      console.log(`[TweetListener] Deleted ${ids.length} old stream rules`);
    }
  }

  async _addRules(handles) {
    // X API allows up to 25 handles per rule on basic tier
    const rule = handles.slice(0, 25).map(h => `from:${h}`).join(' OR ');
    const res  = await this._apiRequest('POST', '/2/tweets/search/stream/rules', {
      add: [{ value: rule, tag: 'alpha-bot-influencers' }],
    });
    console.log(`[TweetListener] Stream rules set for ${handles.length} handles`);
    return res;
  }

  _openStream() {
    const opts = {
      hostname: 'api.twitter.com',
      path    : '/2/tweets/search/stream?tweet.fields=author_id,created_at,entities&expansions=author_id&user.fields=username',
      method  : 'GET',
      headers : { 'Authorization': `Bearer ${cfg.twitter.bearerToken}` },
    };

    this._req = https.request(opts, res => {
      console.log(`[TweetListener] X stream connected (HTTP ${res.statusCode})`);

      if (res.statusCode === 429) {
        console.error('[TweetListener] Rate limited — reconnecting in 60s');
        this._scheduleReconnect(60000);
        return;
      }
      if (res.statusCode !== 200) {
        console.error(`[TweetListener] Stream error ${res.statusCode} — falling back to mock`);
        this._startMock();
        return;
      }

      let buf = '';
      res.on('data', chunk => {
        buf += chunk.toString();
        const lines = buf.split('\n');
        buf = lines.pop(); // keep incomplete line in buffer
        for (const line of lines) {
          const trimmed = line.trim();
          if (!trimmed) continue; // heartbeat newlines
          try {
            const msg   = JSON.parse(trimmed);
            const tweet = msg.data;
            const user  = msg.includes?.users?.[0];
            if (!tweet || !user) continue;

            const handle = user.username;
            const text   = tweet.text;
            const tier   = this._getTier(handle);
            const pair   = this._extractPair(text);

            console.log(`[TweetListener] LIVE @${handle} | "${text.slice(0, 60)}..."`);
            this.emit('tweet', {
              id       : tweet.id,
              handle,
              tier,
              text,
              pair,
              timestamp: tweet.created_at || new Date().toISOString(),
            });
          } catch {}
        }
      });

      res.on('end', () => {
        console.log('[TweetListener] Stream ended — reconnecting in 5s');
        this._scheduleReconnect(5000);
      });

      res.on('error', err => {
        console.error('[TweetListener] Stream error:', err.message);
        this._scheduleReconnect(5000);
      });
    });

    this._req.on('error', err => {
      console.error('[TweetListener] Connection error:', err.message, '— reconnecting in 10s');
      this._scheduleReconnect(10000);
    });

    this._req.end();
  }

  _scheduleReconnect(ms) {
    clearTimeout(this._reconnectTimer);
    this._reconnectTimer = setTimeout(() => this._openStream(), ms);
  }

  _getTier(handle) {
    const tier0 = ['elonmusk','saylor','VitalikButerin','cz_binance'];
    const tier1 = ['WatcherGuru','lookonchain','WalterBloomberg','PeckShieldAlert','ki_young_ju'];
    if (tier0.some(h => h.toLowerCase() === handle.toLowerCase())) return 0;
    if (tier1.some(h => h.toLowerCase() === handle.toLowerCase())) return 1;
    return 2;
  }

  _extractPair(text) {
    // Match $BTC, $ETH, $SOL etc. and map to trading pair
    const COIN_MAP = {
      BTC:'BTC/USDT', ETH:'ETH/USDT', SOL:'SOL/USDT', BNB:'BNB/USDT',
      XRP:'XRP/USDT', DOGE:'DOGE/USDT', AVAX:'AVAX/USDT', LINK:'LINK/USDT',
      WIF:'WIF/USDT', INJ:'INJ/USDT', ARB:'ARB/USDT', OP:'OP/USDT',
      MATIC:'MATIC/USDT', DOT:'DOT/USDT', ADA:'ADA/USDT',
    };
    const match = text.match(/\$([A-Z]{2,6})/g);
    if (match) {
      for (const m of match) {
        const coin = m.slice(1).toUpperCase();
        if (COIN_MAP[coin]) return COIN_MAP[coin];
      }
    }
    return 'BTC/USDT'; // default
  }

  stop() {
    clearInterval(this._mockInterval);
    clearTimeout(this._reconnectTimer);
    this._req?.destroy?.();
  }
}

module.exports = new TweetListener();
