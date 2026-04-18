'use strict';
const cfg        = require('../../config/default');
const paperTrader = require('./paperTrader');

let exchange = null;

function getExchange() {
  if (exchange) return exchange;
  if (cfg.mockBinance) return null;
  const ccxt = require('ccxt');
  exchange = new ccxt.binanceusdm({
    apiKey         : cfg.binance.apiKey,
    secret         : cfg.binance.secret,
    enableRateLimit: true,
    options        : { defaultType: 'future' },
  });
  return exchange;
}

async function setLeverage(pair, leverage) {
  if (cfg.mockBinance) return;
  const ex = getExchange();
  const symbol = pair.replace('/', '');
  await ex.setLeverage(leverage, symbol);
}

async function placeMarketOrder(pair, side, sizeUsd, leverage, price) {
  if (cfg.mockBinance) {
    return paperTrader.placeOrder(pair, side.toLowerCase(), sizeUsd, leverage, price);
  }
  const ex     = getExchange();
  const symbol = pair.replace('/', '');
  await ex.setLeverage(leverage, symbol);
  const amount = sizeUsd / price;
  const order  = await ex.createOrder(symbol, 'market', side, amount);
  return { id: order.id, pair, side, entryPrice: order.average || price, size: amount, paper: false };
}

async function placeStopOrder(pair, side, size, stopPrice) {
  if (cfg.mockBinance) return { id: `STOP-${Date.now()}`, paper: true };
  const ex     = getExchange();
  const symbol = pair.replace('/', '');
  const closeSide = side === 'LONG' ? 'sell' : 'buy';
  const order = await ex.createOrder(symbol, 'stop_market', closeSide, size, stopPrice, {
    stopPrice,
    reduceOnly: true,
  });
  return order;
}

async function cancelOrder(orderId, pair) {
  if (cfg.mockBinance) return;
  const ex     = getExchange();
  const symbol = pair.replace('/', '');
  await ex.cancelOrder(orderId, symbol);
}

async function fetchPositions(pair) {
  if (cfg.mockBinance) return [];
  const ex     = getExchange();
  const symbol = pair.replace('/', '');
  return ex.fetchPositions([symbol]);
}

async function fetchBalance() {
  if (cfg.mockBinance) return { total: { USDT: 10000 }, free: { USDT: 7000 } };
  const ex = getExchange();
  return ex.fetchBalance();
}

async function closePosition(pair, side, size) {
  if (cfg.mockBinance) {
    const { taEngine } = require('../signals/taEngine');
    const price = await taEngine.getPrice(pair);
    return { closePrice: price, paper: true };
  }
  const closeSide = side === 'LONG' ? 'sell' : 'buy';
  return placeMarketOrder(pair, closeSide, size, 1, 0);
}

module.exports = { setLeverage, placeMarketOrder, placeStopOrder, cancelOrder, fetchPositions, fetchBalance, closePosition };
