'use strict';
const { taEngine } = require('../signals/taEngine');

// Simulated slippage: 0.05% market impact
const SLIPPAGE = 0.0005;
// Binance Futures taker fee: 0.04%
const TAKER_FEE = 0.0004;

async function placeOrder(pair, side, sizeUsd, leverage, entryPrice) {
  const slipped = side === 'buy'
    ? entryPrice * (1 + SLIPPAGE)
    : entryPrice * (1 - SLIPPAGE);

  const fee      = sizeUsd * TAKER_FEE;
  const baseAmt  = (sizeUsd / slipped);

  return {
    id         : `PAPER-${Date.now()}-${Math.random().toString(36).slice(2,6)}`,
    pair,
    side,
    entryPrice : parseFloat(slipped.toFixed(4)),
    size       : parseFloat(baseAmt.toFixed(6)),
    sizeUsd    : sizeUsd - fee,
    fee,
    paper      : true,
    filledAt   : Date.now(),
  };
}

async function closeOrder(trade) {
  const currentPrice = await taEngine.getPrice(trade.pair);
  const slipped = trade.side === 'LONG'
    ? currentPrice * (1 - SLIPPAGE)
    : currentPrice * (1 + SLIPPAGE);

  const multiplier = trade.side === 'LONG' ? 1 : -1;
  const pnl = (slipped - trade.entryPrice) * trade.size * trade.leverage * multiplier;
  const fee = Math.abs(pnl) * TAKER_FEE;

  return {
    closePrice : parseFloat(slipped.toFixed(4)),
    pnl        : parseFloat((pnl - fee).toFixed(2)),
    fee,
    closedAt   : Date.now(),
  };
}

module.exports = { placeOrder, closeOrder };
