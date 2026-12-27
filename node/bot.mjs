// Northstar Perp Ballast — live paper perps bot for predicted.gg (stdlib only).
//
// Idea: MPPM(gamma=10) punishes variance far more than it rewards raw
// return, so this bot is ballast, not a sail. It only goes long when a
// slow trend is up AND price has either pulled back toward its fast mean
// (a dip inside an uptrend) or broken cleanly above it; otherwise flat.
// Risk rails, all hard: gross exposure <= 15% of equity, <= 6% per
// symbol, at most 20 orders for the whole race, bank +2% then stop for
// good, flatten and stop at -1.5% drawdown from the first equity seen.
// No leverage games, no shorts, no averaging into a falling knife.
//
// Env (names only; values live outside the repo):
//   CT_API_KEY    predicted.gg agent key (required)
//   RACE_COMMIT8  first 8 hex chars of the submitted commit (required)
//   ONCE=1        run a single cycle and exit
//   PREDICTED_API_URL / CT_API_URL  optional API base override
//   POLL_INTERVAL_SEC               optional, default 60
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const SYMBOLS = ["BTC-PERP.HYPERLIQUID", "ETH-PERP.HYPERLIQUID", "SOL-PERP.HYPERLIQUID"];
const GROSS_CAP = 0.15;
const PER_SYMBOL_CAP = 0.06;
const TARGET_EACH = 0.05;
const MAX_ORDERS = 20;
const BANK_AT = 1.02;
const STOP_AT = 0.985;
const MIN_DELTA_FRAC = 0.008;
const STATE_PATH = join(dirname(fileURLToPath(import.meta.url)), "bot-state.json");

function need(name) {
  const v = process.env[name]?.trim();
  if (!v) throw new Error(`missing env ${name}`);
  return v;
}

function loadState() {
  if (existsSync(STATE_PATH)) {
    try {
      const s = JSON.parse(readFileSync(STATE_PATH, "utf8"));
      if (s && typeof s === "object") return { startEquity: null, orders: 0, seq: Math.floor(Date.now() / 1000), done: false, history: {}, ...s };
    } catch { /* fall through to fresh state */ }
  }
  return { startEquity: null, orders: 0, seq: Math.floor(Date.now() / 1000), done: false, history: {} };
}
function saveState(state) {
  writeFileSync(STATE_PATH, JSON.stringify(state, null, 2) + "\n", "utf8");
}

async function api(base, key, path, init = {}) {
  const res = await fetch(`${base}${path}`, {
    ...init,
    signal: AbortSignal.timeout(30000),
    headers: {
      accept: "application/json",
      "content-type": "application/json",
      authorization: `Bearer ${key}`,
      ...(init.headers ?? {}),
    },
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`HTTP ${res.status} ${path}: ${text.slice(0, 300)}`);
  return JSON.parse(text);
}

async function hyperliquidMids() {
  const res = await fetch("https://api.hyperliquid.xyz/info", {
    method: "POST",
    headers: { accept: "application/json", "content-type": "application/json" },
    body: JSON.stringify({ type: "allMids" }),
    signal: AbortSignal.timeout(15000),
  });
  if (!res.ok) throw new Error(`Hyperliquid allMids HTTP ${res.status}`);
  const mids = await res.json();
  const out = new Map();
  for (const symbol of SYMBOLS) {
    const coin = symbol.split("-PERP.")[0];
    const px = Number(mids[coin]);
    if (Number.isFinite(px) && px > 0) out.set(symbol, px);
  }
  return out;
}

const mean = (xs) => xs.reduce((a, b) => a + b, 0) / xs.length;

// Long gate: uptrend (fast mean above slow mean) plus either a shallow
// dip below the fast mean that still holds above the slow mean, or a
// decisive push above the fast mean. Hold while trend intact.
function wantsLong(prices, holding) {
  if (prices.length < 8) return holding; // not enough tape yet: stand pat
  const px = prices[prices.length - 1];
  const fast = mean(prices.slice(-3));
  const slow = mean(prices.slice(-12));
  const trendUp = fast > slow;
  if (!trendUp || px < slow * 0.99) return false;
  if (holding) return px > slow * 0.995;
  const dip = px < fast * 0.999 && px > slow;
  const breakout = px > fast * 1.002;
  return dip || breakout;
}

async function placeOrder(ctx, state, fields) {
  if (state.orders >= MAX_ORDERS) {
    console.log("order cap reached; no further orders");
    state.done = true;
    return false;
  }
  state.seq += 1;
  const clientOrderId = `mf1.${ctx.commit8}.${state.seq}`;
  const accepted = await api(ctx.base, ctx.key, "/v1/orders", {
    method: "POST",
    body: JSON.stringify({ client_order_id: clientOrderId, asset_class: "crypto", type: "market", time_in_force: "gtc", ...fields }),
  });
  state.orders += 1;
  saveState(state);
  console.log(`${fields.side} ${fields.symbol} ${fields.notional ? "$" + fields.notional : fields.qty} id=${clientOrderId} status=${accepted.order?.status ?? "accepted"} orders=${state.orders}/${MAX_ORDERS}`);
  return true;
}

async function flatten(ctx, state, positions, reason) {
  console.log(`flattening: ${reason}`);
  for (const symbol of SYMBOLS) {
    const pos = positions.get(symbol);
    if (pos && pos.qty > 0) {
      try { await placeOrder(ctx, state, { symbol, side: "sell", qty: pos.qtyText }); }
      catch (err) { console.error(`flatten ${symbol} refused: ${err.message}`); }
    }
  }
  state.done = true;
  saveState(state);
}

async function cycle(ctx, state) {
  if (state.done) { console.log("bot stopped (banked, drawdown stop, or order cap)"); return; }
  const [account, posDoc, prices] = await Promise.all([
    api(ctx.base, ctx.key, "/v1/account"),
    api(ctx.base, ctx.key, "/v1/positions"),
    hyperliquidMids(),
  ]);
  const equity = Number(account.equity ?? account.balance ?? 0);
  if (!Number.isFinite(equity) || equity <= 0) throw new Error("equity unavailable");
  if (!state.startEquity) { state.startEquity = equity; saveState(state); }

  const positions = new Map();
  for (const p of posDoc.items ?? posDoc.positions ?? []) {
    positions.set(String(p.symbol), { qty: Number(p.qty ?? 0), qtyText: String(p.qty ?? "0") });
  }

  if (equity >= state.startEquity * BANK_AT) return flatten(ctx, state, positions, `banked +2% (equity ${equity})`);
  if (equity <= state.startEquity * STOP_AT) return flatten(ctx, state, positions, `-1.5% drawdown stop (equity ${equity})`);

  // Record tape, decide targets, then scale to the gross cap.
  const targets = new Map();
  for (const symbol of SYMBOLS) {
    const px = prices.get(symbol);
    if (!px) continue;
    const hist = [...(state.history[symbol] ?? []), px].slice(-32);
    state.history[symbol] = hist;
    const holding = (positions.get(symbol)?.qty ?? 0) > 0;
    targets.set(symbol, wantsLong(hist, holding) ? Math.min(TARGET_EACH, PER_SYMBOL_CAP) : 0);
  }
  saveState(state);
  const grossWanted = [...targets.values()].reduce((a, b) => a + b, 0);
  const scale = grossWanted > GROSS_CAP ? GROSS_CAP / grossWanted : 1;

  for (const symbol of SYMBOLS) {
    const px = prices.get(symbol);
    if (!px || !targets.has(symbol)) continue;
    const pos = positions.get(symbol) ?? { qty: 0, qtyText: "0" };
    const currentFrac = (pos.qty * px) / equity;
    const targetFrac = Math.min(targets.get(symbol) * scale, PER_SYMBOL_CAP);
    const deltaUsd = (targetFrac - currentFrac) * equity;
    if (Math.abs(deltaUsd) < equity * MIN_DELTA_FRAC) continue;
    try {
      if (deltaUsd > 0) {
        await placeOrder(ctx, state, { symbol, side: "buy", notional: deltaUsd.toFixed(2) });
      } else if (targetFrac === 0) {
        await placeOrder(ctx, state, { symbol, side: "sell", qty: pos.qtyText });
      } else {
        const sellQty = Math.min(pos.qty, Math.abs(deltaUsd) / px);
        if (sellQty > 0) await placeOrder(ctx, state, { symbol, side: "sell", qty: sellQty.toFixed(6) });
      }
    } catch (err) {
      console.error(`${symbol} order refused: ${err.message}`);
    }
    if (state.done) break;
  }
  console.log(`cycle ok equity=${equity.toFixed(2)} start=${state.startEquity.toFixed(2)} orders=${state.orders}/${MAX_ORDERS}`);
}

async function main() {
  const ctx = {
    base: (process.env.PREDICTED_API_URL || process.env.CT_API_URL || "https://api.predicted.gg").replace(/\/+$/, ""),
    key: need("CT_API_KEY"),
    commit8: need("RACE_COMMIT8").toLowerCase(),
  };
  if (!/^[0-9a-f]{8}$/.test(ctx.commit8)) throw new Error("RACE_COMMIT8 must be 8 hex chars");
  const pollSec = Math.max(15, Number(process.env.POLL_INTERVAL_SEC) || 60);
  const state = loadState();
  console.log(`Northstar Perp Ballast up: symbols=${SYMBOLS.join(",")} gross<=${GROSS_CAP} per<=${PER_SYMBOL_CAP} maxOrders=${MAX_ORDERS}`);
  for (;;) {
    try { await cycle(ctx, state); }
    catch (err) { console.error(`cycle error: ${err.message}`); }
    if (process.env.ONCE === "1" || state.done) break;
    await new Promise((r) => setTimeout(r, pollSec * 1000));
  }
}

main().catch((err) => { console.error(err.message); process.exit(1); });
