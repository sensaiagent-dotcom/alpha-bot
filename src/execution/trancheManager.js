'use strict';
const redis = require('../redis');

// Tranche sizes: T1=30%, T2=40%, T3=30%
const TRANCHES = [0.30, 0.40, 0.30];

/**
 * Returns size for tranche N (1-indexed) given total position size in USD.
 */
function getTrancheSize(totalSizeUsd, trancheNum) {
  return totalSizeUsd * TRANCHES[trancheNum - 1];
}

/**
 * T2 condition: price moved 0.5% in entry direction since T1
 */
function checkT2Condition(entryPrice, currentPrice, side) {
  const move = (currentPrice - entryPrice) / entryPrice;
  return side === 'LONG' ? move >= 0.005 : move <= -0.005;
}

/**
 * T3 condition: price moved 1.2% in entry direction since T1
 */
function checkT3Condition(entryPrice, currentPrice, side) {
  const move = (currentPrice - entryPrice) / entryPrice;
  return side === 'LONG' ? move >= 0.012 : move <= -0.012;
}

/**
 * TP1 price: 1:1 R:R relative to stop loss
 */
function getTP1Price(entryPrice, slPrice, side) {
  const risk = Math.abs(entryPrice - slPrice);
  return side === 'LONG' ? entryPrice + risk : entryPrice - risk;
}

/**
 * TP2 price: 1:2 R:R
 */
function getTP2Price(entryPrice, slPrice, side) {
  const risk = Math.abs(entryPrice - slPrice);
  return side === 'LONG' ? entryPrice + risk * 2 : entryPrice - risk * 2;
}

/**
 * Trailing stop: trails 1% behind the high-water mark.
 */
class TrailingStop {
  constructor(side, activationPrice) {
    this.side            = side;
    this.hwm             = activationPrice; // high-water mark
    this.trailPct        = 0.01;
    this.stopPrice       = side === 'LONG'
      ? activationPrice * (1 - this.trailPct)
      : activationPrice * (1 + this.trailPct);
  }

  update(currentPrice) {
    if (this.side === 'LONG' && currentPrice > this.hwm) {
      this.hwm       = currentPrice;
      this.stopPrice = currentPrice * (1 - this.trailPct);
    } else if (this.side === 'SHORT' && currentPrice < this.hwm) {
      this.hwm       = currentPrice;
      this.stopPrice = currentPrice * (1 + this.trailPct);
    }
  }

  isTriggered(currentPrice) {
    return this.side === 'LONG'
      ? currentPrice <= this.stopPrice
      : currentPrice >= this.stopPrice;
  }
}

async function getTrancheState(tradeId) {
  const raw = await redis.client.get(`alpha:trade:${tradeId}:tranches`);
  return raw ? JSON.parse(raw) : { t1: false, t2: false, t3: false };
}

async function setTrancheState(tradeId, state) {
  await redis.client.set(`alpha:trade:${tradeId}:tranches`, JSON.stringify(state));
}

module.exports = {
  TRANCHES, getTrancheSize, checkT2Condition, checkT3Condition,
  getTP1Price, getTP2Price, TrailingStop,
  getTrancheState, setTrancheState,
};
