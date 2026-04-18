'use strict';
const cfg = require('../../config/default');

// 5-step psychological filter prompt
const SYSTEM_PROMPT = `You are an expert crypto trading signal classifier. Analyze each tweet through exactly 5 steps:

Step 1 — CATALYST TEST: Does this tweet describe a real-world event that could move price? (Not opinion, not speculation)
Step 2 — SPECIFICITY TEST: Is the asset mentioned clearly? Is there a directional implication?
Step 3 — CREDIBILITY TEST: Does this match the influencer's known accuracy and domain expertise?
Step 4 — NOISE FILTER: Is this hype language, emoji spam, or sentiment without data?
Step 5 — PSYCHOLOGICAL INTEGRITY CHECK: Would a rational, experienced trader act on this?

Return ONLY valid JSON matching this exact schema:
{
  "impact": <0-100 integer>,
  "direction": "long" | "short" | "neutral",
  "catalyst": "listing" | "macro" | "onchain" | "news" | "opinion",
  "urgency": "immediate" | "hours" | "days",
  "noiseFlags": ["hype"|"vague"|"contradicts_price"|"emoji_spam"],
  "pair": "<SYMBOL>/USDT or null",
  "reasoning": "<one sentence>"
}`;

// Mock classification results keyed by handle tier
function mockClassify(tweet) {
  const tier = tweet.tier ?? 2;
  const baseScore = tier === 0 ? 85 : tier === 1 ? 72 : tier === 2 ? 58 : 40;
  const jitter     = Math.floor(Math.random() * 12) - 4;
  const impact     = Math.min(100, Math.max(20, baseScore + jitter));

  const lowerText  = (tweet.text || '').toLowerCase();
  const isBearish  = /exploit|hack|crash|dump|scam|alert|avoid/i.test(tweet.text);
  const direction  = isBearish ? 'short' : 'long';

  return {
    impact,
    direction,
    catalyst : tier <= 1 ? 'news' : 'opinion',
    urgency  : tier === 0 ? 'immediate' : tier === 1 ? 'hours' : 'days',
    noiseFlags: impact < 50 ? ['vague'] : [],
    pair     : tweet.pair || null,
    reasoning: `Mock classification for Tier ${tier} influencer.`,
  };
}

async function classify(tweet) {
  if (cfg.mockClaude) {
    return mockClassify(tweet);
  }

  try {
    const Anthropic = require('@anthropic-ai/sdk');
    const client    = new Anthropic.default({ apiKey: cfg.anthropic.apiKey });

    const message = await client.messages.create({
      model     : cfg.anthropic.model,
      max_tokens: 512,
      system    : SYSTEM_PROMPT,
      messages  : [{
        role   : 'user',
        content: `Influencer: @${tweet.handle} (Tier ${tweet.tier})
Tweet: "${tweet.text}"
Timestamp: ${tweet.timestamp}`,
      }],
    });

    const raw = message.content[0].text.trim();
    // Strip markdown code fences if present
    const json = raw.replace(/```json?\n?/g, '').replace(/```/g, '').trim();
    return JSON.parse(json);
  } catch (err) {
    console.error('[TweetClassifier] Claude error:', err.message, '— using mock');
    return mockClassify(tweet);
  }
}

/**
 * Classify a tweet for BEARISH signals (used by Layer 3 news stop-loss).
 * Returns a score 0-100 indicating how bearish the tweet is for the given pair.
 */
async function classifyBearish(tweet, pair) {
  if (cfg.mockClaude) {
    const isBearish = /exploit|hack|crash|dump|scam|alert|avoid|warning/i.test(tweet.text || '');
    return isBearish ? 70 + Math.floor(Math.random() * 20) : 10;
  }

  try {
    const Anthropic = require('@anthropic-ai/sdk');
    const client    = new Anthropic.default({ apiKey: cfg.anthropic.apiKey });

    const message = await client.messages.create({
      model     : cfg.anthropic.model,
      max_tokens: 256,
      messages  : [{
        role   : 'user',
        content: `Rate how BEARISH this tweet is specifically for ${pair} on a scale of 0-100. Return ONLY an integer.

Tweet: "${tweet.text}"
Author: @${tweet.handle} (Tier ${tweet.tier})`,
      }],
    });

    return Math.min(100, Math.max(0, parseInt(message.content[0].text.trim(), 10)));
  } catch {
    return 0;
  }
}

module.exports = { classify, classifyBearish };
