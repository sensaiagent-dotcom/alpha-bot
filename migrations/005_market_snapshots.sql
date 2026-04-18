CREATE TABLE IF NOT EXISTS market_snapshots (
  id            SERIAL PRIMARY KEY,
  regime        VARCHAR(20) NOT NULL,   -- TRENDING_UP | TRENDING_DOWN | RANGING | HIGH_VOLATILITY
  btc_price     DECIMAL,
  btc_dominance DECIMAL,
  fear_greed    INT,
  adx           DECIMAL,
  atr_pct       DECIMAL,
  snapshot_at   TIMESTAMP DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_ms_snapshot_at ON market_snapshots(snapshot_at DESC);
