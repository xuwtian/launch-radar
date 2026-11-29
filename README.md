# Launch Radar

[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/xuwtian/launch-radar/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/xuwtian/launch-radar/reward.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)

Pre-token protocols, ranked by what a launch would be worth — and how to farm each one. Every figure comes from a sealed DefiLlama snapshot (2026-11-14); nothing here is fetched live, and the page makes no network requests.

## Run it

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input kit/input/snapshot.json
node serve.ts --dir out --port 8080
```

Then open http://localhost:8080/dashboard/. The dashboard is plain static files; serve the `out/` folder with `dashboard/index.html` at its root and `data.js` beside it.

## What it does

- **Board** — 200 protocols ranked by implied value: the snapshot's 40-protocol watchlist plus the 160 pre-token protocols below its $50m floor with the most TVL. Sortable (rank, TVL, growth, age, launch odds, score), and filterable by category, chain, TVL range, scope, tier and search. Each row shows its launch odds, its 0–100 score and its tier, with a five-bar signal meter beside the score.
- **Scope** — the whole board as one radar screen: every protocol is a blip, grouped by category around the dial. Distance from the centre is the signal — the closer a blip, the higher its score. Colour is the tier, bigger blips are Worth, and a sweep line circles the screen. Range by score or by implied value; hover to read a blip, click it to open its detail.
- **Detail view** — click any row: the protocol's facts, its launch odds, score and rank range, the exact regression arithmetic behind its implied value, the comp cross-check, and a 9-step farm plan with costs and times, netted to the dollar. A what-if lab lets you move TVL, growth, years on record and chain count and watch the same fitted regression re-price the protocol — a sandbox; the board never changes.
- **Live tokens** — the protocols that already trade, kept apart with the market's own values, never mixed into the ranked board.
- **How the model works** — the fitted regression with its coefficients, the validation results, the launch-odds formula, the score and tiers, the rank ranges, the full comp table, and what the model does not claim.

## The model (radar-3-regression)

```
log(mcap) = 4.5001 + 0.7263·log(TVL) + 0.5184·growth − 0.0531·record years − 0.1268·log(1 + chains)
```

An ordinary-least-squares regression, fitted at runtime from the 60 tokenized protocols in the snapshot whose market cap / TVL sits between 0.1× and 20×. A new snapshot re-fits the coefficients, so the board re-prices itself. `log(TVL)` is the natural log of TVL in dollars; `growth` is the 7-day TVL change as a fraction, clamped to [-0.6, 1.2]; `record years` is the years from first listing to the snapshot date (unknown listing counts as 0); `log(1 + chains)` is the natural log of one plus the chain count. The TVL coefficient below 1 means market cap grows more slowly than TVL: doubling TVL lifts implied value by about 2^0.73 ≈ 1.66×, not 2×.

**How well it fits** (against the snapshot's own launched protocols; "within 3×" means the predicted market cap landed within a factor of three of the actual one):

| Check | n | Within 3× | Median miss |
|---|---|---|---|
| Leave-one-out | 60 | 56.7% | ×2.53 |
| Blind test (earliest-listed fit, 32 most recent predicted) | 32 | 68.8% | ×2.13 |
| Walk-forward (first 16 listed fit, each next one predicted) | 44 | 61.4% | ×2.19 |

**Launch odds** are a logistic of the same features: `odds = 100 / (1 + exp(−z))` with `z = 0.72·log(implied / 1m) − 3.25 + 0.7·growth + 0.10·record years − 0.20·log(1 + chains)`. It is the model's estimate, not a measured probability — no protocol on this board has launched, so there is no launch rate to fit against. The calibration puts the board's largest implied value near two-in-three and its smallest near one-in-ten.

**Score and tiers**: the 0–100 score is half a row's implied-value percentile and half its launch odds. Worth is 72 or more, Marginal is 50–71, Skip is below 50. **Rank range**: each row's rank across 50 bootstrap refits of the regression (comps resampled with replacement, model re-fitted, row re-ranked).

**Comp cross-check**: the previous category-median model is kept for comparison. For each category, the median market-cap / TVL of its tokenized peers, shrunk toward the global median (0.169×, 143 tokenized protocols) with 3 pseudo-peers, clamped to [0.03, 1.5]. A category with no tokenized peers takes the global median. The two models disagree by design — the regression is usually the more conservative — and a large disagreement means the rank is less certain.

**Farm plans** have nine steps, each with an estimated cost and time. Capital is sized from the protocol's own TVL ($50–$250) and comes back on exit; gas is a generic public estimate ($3 first transaction, $4–$8 setup, $2 a week, $3 to claim), not a quote. The net step weighs the odds against the implied value and subtracts the gas. Where a protocol has no deposit of its own to farm — a chain, or an uncollateralized lender whose pools are usually permissioned — the plan says so plainly and farms the closest route instead of inventing a deposit.

No protocol name is special-cased. Implied values, launch odds and net figures are model estimates, not predictions that a token will launch or what it would trade at, and "records no token" is DefiLlama's record, not proof there is none.
