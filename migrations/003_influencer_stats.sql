CREATE TABLE IF NOT EXISTS influencer_stats (
  id              SERIAL PRIMARY KEY,
  handle          VARCHAR(50)   UNIQUE NOT NULL,
  name            VARCHAR(100),
  tier            INT           DEFAULT 2,    -- 0 | 1 | 2 | 3
  active          BOOLEAN       DEFAULT true,
  total_signals   INT           DEFAULT 0,
  winning_signals INT           DEFAULT 0,
  accuracy        DECIMAL(5,4)  DEFAULT 0,    -- 0.0000 to 1.0000
  sigs            TEXT[],                     -- tracked signal categories
  created_at      TIMESTAMP     DEFAULT NOW(),
  last_updated    TIMESTAMP     DEFAULT NOW()
);

-- Seed default influencers
INSERT INTO influencer_stats (handle, name, tier, accuracy, sigs) VALUES
  ('elonmusk',        'Elon Musk',        0, 0.91, ARRAY['BTC','DOGE']),
  ('realDonaldTrump', 'Donald Trump',     0, 0.88, ARRAY['Crypto Policy']),
  ('cz_binance',      'CZ Binance',       0, 0.84, ARRAY['BNB','Listings']),
  ('saylor',          'Michael Saylor',   0, 0.92, ARRAY['BTC Treasury']),
  ('VitalikButerin',  'Vitalik Buterin',  0, 0.87, ARRAY['ETH','L2']),
  ('WatcherGuru',     'Watcher Guru',     1, 0.89, ARRAY['Listings','News']),
  ('lookonchain',     'Look On Chain',    1, 0.82, ARRAY['Whale','On-chain']),
  ('WalterBloomberg', 'Walter Bloomberg', 1, 0.94, ARRAY['Macro','Fed']),
  ('PeckShieldAlert', 'PeckShield',       1, 0.95, ARRAY['Hacks']),
  ('WillyWoo',        'Willy Woo',        2, 0.74, ARRAY['BTC On-chain']),
  ('CryptoKaleo',     'Kaleo',            2, 0.78, ARRAY['BTC TA']),
  ('ki_young_ju',     'Ki Young Ju',      2, 0.73, ARRAY['Exchange Flow'])
ON CONFLICT (handle) DO NOTHING;
