-- 40-variable snapshot captured at each trade entry for ML analysis
CREATE TABLE IF NOT EXISTS trade_contexts (
  id                    SERIAL PRIMARY KEY,
  trade_id              INT REFERENCES trades(id) ON DELETE CASCADE,

  -- Market Context (10)
  btc_price             DECIMAL,
  btc_24h_change        DECIMAL,
  eth_btc_ratio         DECIMAL,
  total_market_cap      DECIMAL,
  btc_dominance         DECIMAL,
  fear_greed_score      INT,
  pair_funding_rate     DECIMAL,
  pair_open_interest    DECIMAL,
  volume_ratio_20d      DECIMAL,
  market_regime         VARCHAR(20),

  -- Signal Context (10)
  signal_source         VARCHAR(10),
  confluence_score      INT,
  tweet_impact_score    INT,
  ta_pattern_name       VARCHAR(50),
  ta_indicators_aligned INT,
  influencer_tier       INT,
  influencer_accuracy   DECIMAL,
  influencer_call_count INT,
  time_since_tweet_sec  INT,
  tweet_emoji_count     INT,

  -- Trade Parameters (10)
  leverage_used         INT,
  position_size_pct     DECIMAL,
  entry_tranche         INT,
  sl_price_distance_pct DECIMAL,
  sl_ta_condition       VARCHAR(100),
  target_rr             DECIMAL,
  hour_of_day           INT,
  day_of_week           INT,
  session               VARCHAR(10),     -- Asia | Europe | US
  pair_category         VARCHAR(20),     -- BTC | ETH | LargeCap | SmallCap

  -- Outcome Variables (10)  — filled at close
  final_pnl_usd         DECIMAL,
  final_pnl_pct         DECIMAL,
  hold_time_hours       DECIMAL,
  exit_reason           VARCHAR(20),
  max_drawdown_usd      DECIMAL,
  max_gain_usd          DECIMAL,
  sl_layer_triggered    INT,             -- 1 | 2 | 3 | null
  tranches_completed    INT,
  outcome               VARCHAR(5),      -- win | loss
  recorded_at           TIMESTAMP DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_tc_trade_id ON trade_contexts(trade_id);
