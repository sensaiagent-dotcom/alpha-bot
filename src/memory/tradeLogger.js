'use strict';
const db    = require('../db');
const redis = require('../redis');

async function logOpen(trade, signal, decision) {
  const regime = (await redis.client.get('alpha:market:regime')) || 'RANGING';
  const hour   = new Date().getUTCHours();

  const context = {
    trade_id           : trade.id,
    // Market Context
    btc_price          : null, // would fetch live
    market_regime      : regime,
    pair_funding_rate  : null,
    pair_open_interest : null,
    volume_ratio_20d   : null,
    // Signal Context
    signal_source      : signal.source,
    confluence_score   : signal.score,
    tweet_impact_score : signal.tweetResult?.impact || null,
    ta_pattern_name    : signal.taPatterns?.[0]?.pattern || null,
    ta_indicators_aligned: signal.taPatterns?.length || 0,
    influencer_tier    : signal.tier,
    // Trade Parameters
    leverage_used      : decision.leverage,
    position_size_pct  : decision.sizePercent,
    entry_tranche      : 1,
    hour_of_day        : hour,
    day_of_week        : new Date().getUTCDay(),
    session            : hour < 8 ? 'Asia' : hour < 14 ? 'Europe' : 'US',
    pair_category      : categorizePair(trade.pair),
  };

  await db.insert('trade_contexts', context).catch(() => {});
}

async function logClose(closed) {
  const won = closed.finalPnl > 0;

  await db.query(
    `UPDATE trade_contexts SET
       final_pnl_usd=$1, final_pnl_pct=$2,
       exit_reason=$3, outcome=$4, recorded_at=NOW()
     WHERE trade_id=$5`,
    [
      closed.finalPnl,
      closed.entryPrice ? (closed.finalPnl / closed.entryPrice) * 100 : null,
      closed.reason,
      won ? 'win' : 'loss',
      closed.id,
    ]
  ).catch(() => {});

  // Update pattern memory and influencer tracker
  if (closed.taPattern) {
    const { record } = require('./patternMemory');
    const regime = (await redis.client.get('alpha:market:regime')) || 'RANGING';
    record(closed.taPattern, regime, won);
  }

  if (closed.influencerHandle) {
    const { recordOutcome } = require('./influencerTracker');
    await recordOutcome(closed.influencerHandle, won);
  }
}

function categorizePair(pair) {
  if (pair.startsWith('BTC')) return 'BTC';
  if (pair.startsWith('ETH')) return 'ETH';
  const largeCaps = ['BNB','SOL','XRP','AVAX','LINK'];
  const base = pair.replace('/USDT', '');
  return largeCaps.includes(base) ? 'LargeCap' : 'SmallCap';
}

const tradeLogger = { logOpen, logClose };
module.exports = { tradeLogger };
