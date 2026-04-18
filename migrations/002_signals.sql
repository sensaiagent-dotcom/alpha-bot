CREATE TABLE IF NOT EXISTS signals (
  id                SERIAL PRIMARY KEY,
  source            VARCHAR(10)  NOT NULL,   -- TWEET | TA | COMBO
  pair              VARCHAR(20),
  direction         VARCHAR(5),              -- long | short | neutral
  score             INT,                     -- 0-100 confluence score
  acted_on          BOOLEAN      DEFAULT false,
  influencer_handle VARCHAR(50),
  tweet_id          VARCHAR(50),
  catalyst          VARCHAR(30),             -- listing | macro | onchain | news | opinion
  urgency           VARCHAR(10),             -- immediate | hours | days
  ta_patterns       TEXT[],                  -- array of pattern names
  created_at        TIMESTAMP    DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_signals_created_at ON signals(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_signals_pair ON signals(pair);
