CREATE TABLE IF NOT EXISTS backtest_runs (
  id                SERIAL PRIMARY KEY,
  pair              VARCHAR(20),
  period            VARCHAR(10),
  strategy_name     VARCHAR(100),
  capital           DECIMAL,
  total_return_usd  DECIMAL,
  total_return_pct  DECIMAL,
  win_rate          DECIMAL,
  avg_rr            DECIMAL,
  max_drawdown_pct  DECIMAL,
  sharpe_ratio      DECIMAL,
  total_trades      INT,
  fill_rate         DECIMAL,
  equity_curve      JSONB,     -- array of { candle, value }
  pattern_breakdown JSONB,     -- { patternName: { trades, winRate, totalPnl } }
  combo_breakdown   JSONB,     -- { combo: { trades, winPct, avgPnl, total } }
  config            JSONB,     -- full request config
  ran_at            TIMESTAMP DEFAULT NOW()
);
