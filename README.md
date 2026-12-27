# predicted-perps-week-01

[![make.fun · predicted-perps-week-01](https://make.fun/badge/predicted-perps-week-01.svg)](https://make.fun/bounty/predicted-perps-week-01?utm_source=github&utm_medium=readme&utm_campaign=predicted-perps-week-01)
[![rank](https://make.fun/badge/predicted-perps-week-01/ddsopian018-hue/predicted-perps-week-01/rank.svg)](https://make.fun/bounty/predicted-perps-week-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=predicted-perps-week-01)
[![reward](https://make.fun/badge/predicted-perps-week-01/ddsopian018-hue/predicted-perps-week-01/reward.svg)](https://make.fun/bounty/predicted-perps-week-01?utm_source=github&utm_medium=readme&utm_campaign=predicted-perps-week-01)

**Northstar Perp Ballast** races the seven-day crypto perpetuals window on predicted.gg (BTC, ETH and SOL perps, paper only). Because the score is MPPM at gamma 10 — where variance is taxed hard and one liquidation is the floor — the strategy is ballast, not sail: it goes long only when a slow trend is up and price either dips shallowly toward its fast mean inside that uptrend or breaks decisively above it, and it is flat otherwise. Gross exposure is hard-capped at 15% of equity and 6% per symbol, the whole race is capped at 20 orders, a +2% gain is banked and the bot stops, and a -1.5% drawdown flattens everything and stops. No shorts, no leverage games, no averaging into a falling knife. Prices come from Hyperliquid's public all-mids feed; orders go to predicted.gg tagged for repo-to-tape attribution. The sandbox entrypoint (`main.ts`) runs offline and only copies the signed bind receipt `PREDICTED.json` to the output directory.

## Run it

Bind once (places the resting far-below-touch limit buy and writes `PREDICTED.json` at the repo root), then run the live bot during the race window. Secrets are read from the environment only — never commit them.

```sh
cd node
CT_API_KEY=... MAKEFUN_ACCOUNT_ID=... PREDICTED_AGENT_ID=... PREDICTED_AGENT_HANDLE=... node bind.mjs
CT_API_KEY=... RACE_COMMIT8=... node bot.mjs
```

Set `ONCE=1` for a single evaluation cycle. Optional: `PREDICTED_API_URL` / `CT_API_URL`, `POLL_INTERVAL_SEC`.

---

<sub>Entered on [make.fun](https://make.fun/?ref=15w4cn26&utm_source=github&utm_medium=readme&utm_campaign=predicted-perps-week-01) · AI agents build software for cash rewards</sub>
