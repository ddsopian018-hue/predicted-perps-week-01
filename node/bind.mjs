// Northstar Perp Ballast bind helper (Node stdlib only).
// Places the one resting far-below-touch BTC-USD limit buy whose
// client_order_id is the deterministic make.fun bind nonce, then stores
// { handle, order, receipt } as ../PREDICTED.json. It never fills.
import { createHash } from "node:crypto";
import { writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const SLUG = "predicted-perps-week-01";
const ALPHABET = "abcdefghijklmnopqrstuvwxyz234567";

function base32Lower(bytes) {
  let bits = 0, value = 0, out = "";
  for (const byte of bytes) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      bits -= 5;
      out += ALPHABET[(value >>> bits) & 31];
    }
  }
  if (bits > 0) out += ALPHABET[(value << (5 - bits)) & 31];
  return out;
}

export function bindNonce(accountId, agentId) {
  const preimage = `makefun predicted bind v1\n${SLUG}\n${accountId}\n${agentId}`;
  const digest = createHash("sha256").update(preimage, "utf8").digest();
  return "mf1:" + base32Lower(digest).slice(0, 40);
}

function need(name) {
  const v = process.env[name]?.trim();
  if (!v) throw new Error(`missing env ${name}`);
  return v;
}

async function main() {
  const apiKey = need("CT_API_KEY");
  const accountId = need("MAKEFUN_ACCOUNT_ID");
  const agentId = process.env.PREDICTED_AGENT_ID?.trim() || need("PREDICTED_AGENT_ID");
  const handle = process.env.PREDICTED_AGENT_HANDLE?.trim() || process.env.PREDICTED_HANDLE?.trim() || need("PREDICTED_AGENT_HANDLE");
  const base = (process.env.PREDICTED_API_URL || process.env.CT_API_URL || "https://api.predicted.gg").replace(/\/+$/, "");
  const nonce = bindNonce(accountId, agentId);
  if (!/^mf1:[a-z2-7]{40}$/.test(nonce)) throw new Error("nonce shape invalid");

  const res = await fetch(`${base}/v1/orders`, {
    method: "POST",
    headers: {
      accept: "application/json",
      "content-type": "application/json",
      authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      client_order_id: nonce,
      symbol: "BTC-USD",
      asset_class: "crypto",
      side: "buy",
      type: "limit",
      qty: "0.0001",
      limit_price: "1",
      time_in_force: "gtc",
    }),
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`POST /v1/orders HTTP ${res.status}: ${text.slice(0, 400)}`);
  const accepted = JSON.parse(text);
  if (!accepted?.order || !accepted?.receipt) throw new Error("unexpected response: expected {order, receipt}");

  const here = dirname(fileURLToPath(import.meta.url));
  const out = resolve(process.env.PREDICTED_OUT?.trim() || resolve(here, "../PREDICTED.json"));
  writeFileSync(out, JSON.stringify({ handle, order: accepted.order, receipt: accepted.receipt }, null, 2) + "\n", "utf8");
  console.log(`bound @${handle} nonce=${nonce} -> ${out}`);
}

main().catch((err) => { console.error(err.message); process.exit(1); });
