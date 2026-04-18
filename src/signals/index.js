'use strict';
const { EventEmitter } = require('events');
const tweetListener   = require('./tweetListener');
const { classify, classifyBearish } = require('./tweetClassifier');
const { taEngine }    = require('./taEngine');
const { score: scoreAsync, scoreSync, resolveDirection } = require('./confluenceScorer');
const redis           = require('../redis');
const cfg             = require('../../config/default');

// Window (ms) within which a tweet + TA on the same pair re-scores together
const COMBO_WINDOW_MS = 15 * 60 * 1000;

class SignalEngine extends EventEmitter {
  constructor() {
    super();
    this._pendingTweets = new Map(); // pair → { tweet, result, ts }
    this._scanInterval  = null;
  }

  async start() {
    console.log('[SignalEngine] Starting...');

    // ── Listen for tweets ────────────────────────────────────────────────────
    tweetListener.on('tweet', async (tweet) => {
      await this._handleTweet(tweet);
    });
    await tweetListener.start();

    // ── TA scan every 90 seconds ─────────────────────────────────────────────
    this._scanInterval = setInterval(() => this._runTAScan(), 90000);
    await this._runTAScan(); // initial scan

    // ── Bearish news monitor for Layer 3 SL ─────────────────────────────────
    tweetListener.on('tweet', async (tweet) => {
      if (tweet.pair) {
        const bearish = await classifyBearish(tweet, tweet.pair);
        if (bearish > 50) {
          await redis.client.set(`alpha:news:${tweet.pair}:last_bearish`, String(bearish));
        }
      }
    });

    console.log('[SignalEngine] Running — TA scan every 90s, tweet stream active');
  }

  async _handleTweet(tweet) {
    const result = await classify(tweet);
    console.log(`[Tweet] @${tweet.handle} | impact=${result.impact} | dir=${result.direction} | pair=${result.pair}`);

    // Emit raw tweet classification to dashboard
    await redis.client.set('alpha:signal:last', JSON.stringify({ type: 'tweet', tweet, result }));

    if (!result.pair || result.direction === 'neutral') return;
    if (result.impact < 30) return;

    // Tier 0 — bypass confluence, fire immediately
    if (tweet.tier === 0) {
      const price = await taEngine.getPrice(result.pair);
      this._fireSignal({
        pair      : result.pair,
        direction : result.direction,
        score     : 999, // bypass marker
        source    : 'TWEET',
        tier      : tweet.tier,
        price,
        influencer: tweet.handle,
        tweetResult: result,
      });
      return;
    }

    // Store pending tweet for combo window
    this._pendingTweets.set(result.pair, { tweet, result, ts: Date.now() });
  }

  async _runTAScan() {
    const patterns = await taEngine.scanAll();
    if (!patterns.length) return;

    // Group by pair
    const byPair = {};
    for (const p of patterns) {
      if (!byPair[p.pair]) byPair[p.pair] = [];
      byPair[p.pair].push(p);
    }

    for (const [pair, taPatterns] of Object.entries(byPair)) {
      const price   = await taEngine.getPrice(pair);
      const regime  = (await redis.client.get('alpha:market:regime')) || 'RANGING';

      // Check if a recent tweet also fired for this pair (combo)
      const pending = this._pendingTweets.get(pair);
      if (pending && Date.now() - pending.ts < COMBO_WINDOW_MS) {
        this._pendingTweets.delete(pair);
        const finalScore = await scoreAsync({
          tweetResult       : pending.result,
          taPatterns,
          regime,
          influencerAccuracy: 0.8,
          hour              : new Date().getUTCHours(),
          direction         : resolveDirection(pending.result.direction, taPatterns, pending.tweet.tier),
        });
        const direction = resolveDirection(pending.result.direction, taPatterns, pending.tweet.tier);
        this._fireSignal({
          pair, direction, score: finalScore, source: 'COMBO',
          tier: pending.tweet.tier, price, influencer: pending.tweet.handle,
          tweetResult: pending.result, taPatterns,
        });
      } else {
        // TA-only signal
        const taScore = await scoreAsync({ taPatterns, regime, influencerAccuracy: 0, hour: new Date().getUTCHours(), direction: taPatterns[0].direction });
        const direction = taPatterns[0].direction;
        this._fireSignal({
          pair, direction, score: taScore, source: 'TA',
          tier: null, price, taPatterns,
        });
      }
    }
  }

  _fireSignal(signal) {
    console.log(`[SIGNAL] ${signal.source} ${signal.pair} ${signal.direction?.toUpperCase()} score=${signal.score}`);
    this.emit('signal', signal);

    // Persist to DB in background
    const db = require('../db');
    db.insert('signals', {
      source    : signal.source,
      pair      : signal.pair,
      direction : signal.direction,
      score     : signal.score,
      acted_on  : false,
      influencer_handle: signal.influencer || null,
    }).catch(() => {});
  }

  stop() {
    clearInterval(this._scanInterval);
    tweetListener.stop();
  }
}

module.exports = new SignalEngine();
