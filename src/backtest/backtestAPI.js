'use strict';
const backtestEngine = require('./backtestEngine');
const db  = require('../db');
const cfg = require('../../config/default');

async function register(fastify) {
  // POST /api/backtest — SSE streaming backtest
  fastify.post('/api/backtest', async (req, reply) => {
    const config = req.body || {};

    reply.raw.writeHead(200, {
      'Content-Type' : 'text/event-stream',
      'Cache-Control': 'no-cache',
      'Connection'   : 'keep-alive',
      'Access-Control-Allow-Origin': '*',
    });

    const send = (event, data) => {
      reply.raw.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
    };

    try {
      send('progress', { pct: 2, message: 'Fetching real Binance candles...' });

      const days = parseDays(config.period || '365d');

      const result = await backtestEngine.run({
        pair    : config.pair     || 'BTC/USDT',
        days,
        strategy: config.strategy || 'EMA Trend Follow',
        capital : parseFloat(config.capital) || 1000,
        leverage: parseInt(config.leverage)  || 3,
        riskPct : parseFloat(config.riskPct) || 2,
        interval: config.interval || '1h',
      }, (pct, msg) => {
        send('progress', { pct, message: msg || `Processing... ${pct}%` });
      });

      send('progress', { pct: 98, message: 'Calculating metrics...' });
      send('result', result);

      // Async: get AI analysis (don't block result delivery)
      getAiAnalysis(result, config).then(analysis => {
        if (analysis) send('ai_analysis', { text: analysis });
        reply.raw.end();
      }).catch(() => reply.raw.end());

      // Persist to DB
      db.insert('backtest_runs', {
        pair             : result.pair,
        period           : config.period || '365d',
        strategy_name    : result.strategy,
        capital          : result.capital,
        total_return_usd : result.totalReturnUsd,
        total_return_pct : result.totalReturnPct,
        win_rate         : result.winRate,
        avg_rr           : result.avgRR,
        max_drawdown_pct : result.maxDrawdownPct,
        sharpe_ratio     : result.sharpeRatio,
        total_trades     : result.totalTrades,
        fill_rate        : result.fillRate || 100,
        equity_curve     : JSON.stringify(result.equityCurve),
        pattern_breakdown: JSON.stringify(result.patternBreakdown),
        combo_breakdown  : JSON.stringify(result.comboBreakdown),
        config           : JSON.stringify(config),
      }).catch(() => {});

    } catch (err) {
      send('error', { message: err.message });
      reply.raw.end();
    }
  });

  // GET /api/backtest/history
  fastify.get('/api/backtest/history', async () => {
    if (!db.pool) return [];
    const { rows } = await db.query(
      'SELECT id, pair, period, strategy_name, total_return_pct, win_rate, ran_at FROM backtest_runs ORDER BY ran_at DESC LIMIT 20'
    ).catch(() => ({ rows: [] }));
    return rows;
  });
}

async function getAiAnalysis(result, config) {
  // Use Anthropic API if key available, otherwise return a rule-based summary
  const { totalReturnPct, winRate, maxDrawdownPct, sharpeRatio, totalTrades, avgRR, strategy, pair, days } = result;

  if (cfg.anthropic?.apiKey) {
    try {
      const Anthropic = require('@anthropic-ai/sdk');
      const client = new Anthropic({ apiKey: cfg.anthropic.apiKey });
      const msg = await client.messages.create({
        model: 'claude-haiku-4-5-20251001',
        max_tokens: 600,
        messages: [{
          role: 'user',
          content: `You are a professional crypto trading analyst. Analyze this backtest result concisely.

Strategy: ${strategy} on ${pair}
Period: ${days} days | Capital: $${result.capital} | Leverage: ${result.leverage}x
Total Return: ${totalReturnPct > 0 ? '+' : ''}${totalReturnPct}%  ($${result.totalReturnUsd})
Win Rate: ${winRate}% | Avg R:R: ${avgRR} | Max Drawdown: -${maxDrawdownPct}%
Sharpe Ratio: ${sharpeRatio} | Total Trades: ${totalTrades}

In 4-5 bullet points:
- Is this strategy viable for live trading? Why?
- What's the biggest risk with these results?
- One specific improvement to increase win rate or reduce drawdown
- Realistic monthly return expectation on $${result.capital} capital
- Verdict: trade live, optimize more, or reject?`,
        }],
      });
      return msg.content[0]?.text || null;
    } catch (e) {
      console.log('[Backtest AI] Claude API error:', e.message);
    }
  }

  // Rule-based analysis when no API key
  return buildRuleBasedAnalysis(result);
}

function buildRuleBasedAnalysis(r) {
  const lines = [];
  const { totalReturnPct: ret, winRate: wr, maxDrawdownPct: dd, sharpeRatio: sh, avgRR, totalTrades, strategy, capital, leverage } = r;
  const monthly = (ret / (r.days / 30)).toFixed(1);

  // Viability
  if (ret > 0 && sh > 0.5 && wr > 45) {
    lines.push(`✅ **Viable** — ${strategy} shows positive edge with ${wr}% win rate and +${ret}% return over ${r.days} days.`);
  } else if (ret > 0 && wr < 45) {
    lines.push(`⚠️ **Borderline** — Profitable but low win rate (${wr}%). Works only if R:R stays above ${avgRR}. One bad streak can wipe gains.`);
  } else {
    lines.push(`❌ **Not viable as-is** — Negative return (${ret}%). Strategy loses more on losers than it gains on winners.`);
  }

  // Biggest risk
  if (dd > 50) lines.push(`🔴 **Critical risk** — Max drawdown of ${dd}% would require a ${(100/(1-dd/100)-100).toFixed(0)}% recovery. With ${leverage}x leverage this is account-ending.`);
  else if (dd > 20) lines.push(`⚠️ **High drawdown** — ${dd}% max DD is painful but recoverable. Use max 2-3x leverage to survive drawdown periods.`);
  else lines.push(`✅ **Controlled drawdown** — ${dd}% max DD is acceptable. Strategy has good capital preservation.`);

  // Improvement
  if (wr < 50 && avgRR < 1.5) lines.push(`💡 **Improvement** — Tighten stop losses to 1 ATR and target 2.5x ATR take profit. This should raise R:R above 2.0 and let winners run.`);
  else if (wr > 60) lines.push(`💡 **Improvement** — High win rate but check if you're cutting winners too early. Try trailing stop at 1 ATR after 1.5R profit.`);
  else lines.push(`💡 **Improvement** — Add volume confirmation: only take signals when volume is 1.3x the 20-period average.`);

  // Monthly expectation
  lines.push(`📊 **Monthly estimate** — ~${monthly}%/month on $${capital} = ~$${(capital * parseFloat(monthly) / 100).toFixed(0)}/month. Scale to $${(capital*10).toLocaleString()} for meaningful income.`);

  // Verdict
  if (ret > 15 && dd < 30 && sh > 0.8) lines.push(`🏆 **Verdict: Ready for paper trading.** Run 30 more days live paper, then go live with 0.5x your planned size.`);
  else if (ret > 0) lines.push(`🔬 **Verdict: Needs optimization.** Backtest with ADX filter (only trade when ADX > 25) and compare results.`);
  else lines.push(`🔬 **Verdict: Reject this config.** Try EMA Ribbon strategy or increase the period to 2 years for more signal quality.`);

  return lines.join('\n\n');
}

function parseDays(period) {
  const match = String(period).match(/^(\d+)\s*(d|m|y|days?|months?|years?)$/i);
  if (!match) return 365;
  const n = parseInt(match[1]);
  const u = match[2][0].toLowerCase();
  return u === 'y' ? n * 365 : u === 'm' ? n * 30 : n;
}

module.exports = { register };
