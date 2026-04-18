CREATE TABLE IF NOT EXISTS trades (
  id                    SERIAL PRIMARY KEY,
  pair                  VARCHAR(20)  NOT NULL,
  side                  VARCHAR(5)   NOT NULL,           -- LONG | SHORT
  leverage              INT          NOT NULL,
  entry_price           DECIMAL      NOT NULL,
  current_price         DECIMAL,
  size                  DECIMAL      NOT NULL,            -- base currency amount
  tranche               INT          DEFAULT 1,           -- 1 | 2 | 3
  pnl                   DECIMAL      DEFAULT 0,
  is_paper              BOOLEAN      DEFAULT false,
  signal_source         VARCHAR(10),                      -- TWEET | TA | COMBO
  signal_tweet_id       VARCHAR(50),
  influencer_handle     VARCHAR(50),
  confluence_score      INT,                              -- 0-100
  sl_price              DECIMAL,                          -- Layer 1 hard stop
  sl_ta_condition       VARCHAR(100),                     -- Layer 2 TA condition
  sl_news_score_threshold INT,                            -- Layer 3 news threshold
  status                VARCHAR(10)  DEFAULT 'open',      -- open | closed | stopped
  opened_at             TIMESTAMP    DEFAULT NOW(),
  closed_at             TIMESTAMP,
  close_reason          VARCHAR(20)                       -- manual | sl_price | sl_ta | sl_news | ttl | tp1 | tp2 | trail
);

CREATE INDEX IF NOT EXISTS idx_trades_status ON trades(status);
CREATE INDEX IF NOT EXISTS idx_trades_pair ON trades(pair);
CREATE INDEX IF NOT EXISTS idx_trades_opened_at ON trades(opened_at DESC);
