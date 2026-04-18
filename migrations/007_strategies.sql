CREATE TABLE IF NOT EXISTS strategies (
  id          SERIAL PRIMARY KEY,
  name        VARCHAR(100) UNIQUE NOT NULL,
  description TEXT,
  cls         VARCHAR(20),    -- bal | agg | con | news | custom
  active      BOOLEAN DEFAULT false,
  config      JSONB,          -- all slider/toggle values
  win_rate    VARCHAR(10),
  avg_rr      VARCHAR(10),
  max_dd      VARCHAR(10),
  created_at  TIMESTAMP DEFAULT NOW(),
  updated_at  TIMESTAMP DEFAULT NOW()
);

-- Seed default strategies
INSERT INTO strategies (name, description, cls, active, win_rate, avg_rr, max_dd, config) VALUES
  ('Balanced Alpha',    'Tweet + TA confluence. Standard risk. All pairs.',  'bal',  true,  '71%', '1:2.3', '-8%',  '{"minScore":65,"maxLeverage":10,"signals":{"tier0":true,"tier1":true,"tier2":false,"fundingRate":true,"openInterest":true}}'::jsonb),
  ('Aggressive Scalp',  'High leverage, fast exits. TA-only. BTC/ETH.',      'agg',  false, '58%', '1:3.1', '-18%', '{"minScore":65,"maxLeverage":20,"signals":{"tier0":false,"tier1":false,"tier2":false,"fundingRate":true,"openInterest":true}}'::jsonb),
  ('News Reactive',     'Tier 0/1 tweets only. Sub-1s execution.',           'news', true,  '76%', '1:1.8', '-5%',  '{"minScore":55,"maxLeverage":5,"signals":{"tier0":true,"tier1":true,"tier2":false}}'::jsonb),
  ('Conservative Hold', 'Low leverage, wide stops. Swing trading.',          'con',  false, '83%', '1:4.2', '-4%',  '{"minScore":75,"maxLeverage":3,"signals":{"tier0":true,"tier1":false,"tier2":false,"fundingRate":false}}'::jsonb)
ON CONFLICT (name) DO NOTHING;
