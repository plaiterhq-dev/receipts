# Receipts

A Telegram bot for crypto groups. When someone shills a Solana token, Receipts replies within seconds with the facts: is it still trading, how much real liquidity is there, who holds it, and what the developer did. Then, 24 hours and 7 days later, it comes back on its own and posts how the call turned out.

Every call and every follow-up is also written to Solana, so a group's track record can't be edited after the fact. Anyone can rebuild it from the chain.

Built for the Coingecko x Superteam "Long Tail" hackathon.

> Data by Coingecko API

## Why

Telegram groups are where most long-tail Solana tokens get shilled. The person posting rarely says that the token has $0 of real liquidity, that 10 wallets hold 80% of it, or that it stopped trading two days ago. Nobody checks back a week later either. Receipts does both, in the chat, without anyone having to leave it.

## What it does

- **Instant check.** Any message with a Solana token address gets a receipt card: an image with the token, its value and price, and a list of checks with the red flags first, over an illustration in the risk level's color. The caption under it has the colored level, a one-line verdict and up to two notes. Every number comes from the Coingecko API and is formatted by code, not written by the model, so it can't be made up.
- **Follow-ups on a schedule.** At 24h and 7d (configurable) it replies to the original message with the price change since the post, how real liquidity, trading and holder share moved, and whether the risk level changed.
- **`/receipts`.** Lists the tokens posted in the group in the last 30 days and how each one did since.
- **`/check <address>`.** Checks a token on request, even one checked recently.
- **Onchain receipts.** Each reply and follow-up gets a Solana transaction link. The bot's whole history can be read back from its wallet with `npm run ledger`.

It quietly skips messages that only mention a token in passing, wallet addresses, and tokens already checked in the same group in the last 6 hours.

### Reading a card

| Level | Means |
|---|---|
| 🟢 Lower risk | Every check passed |
| 🟡 Caution | At least one check is worth a look (⚠️) |
| 🔴 High risk | At least one red flag (❌) |
| ⚫ No market | No trades in the last 24 hours |

| Check | ✅ | ⚠️ | ❌ |
|---|---|---|---|
| Trading in 24h | 50 trades or more | under 50 | none |
| Real liquidity (bonding curves don't count) | $100k or more | $10k to $100k, or still on a launchpad curve | under $10k |
| Top 10 wallets' share | 30% or less | over 30% | over 50% |
| Developer's holding | 3% or less | over 3% | over 10% |
| Mint and freeze authority | both off | | either on |
| Honeypot flag | not flagged | | flagged |

❔ means Coingecko has no data for that check. The level comes from these fixed rules ([src/format.ts](src/format.ts)), so the same facts always give the same color. Claude only writes the verdict line and up to two 💬 notes, such as a sharp drop in the price path or one wallet holding a large share, using numbers from Coingecko tool results.

## Screenshots

| | |
|---|---|
| ![Receipt card for an established token: lower risk](docs/screenshots/lower-risk.jpg) | ![Receipt card for a minutes-old token: high risk](docs/screenshots/high-risk.jpg) |
| ![Follow-ups 2 and 5 minutes after the post (demo schedule)](docs/screenshots/follow-up.jpg) | ![Receipt on Solana Explorer](docs/screenshots/onchain-receipt.jpg) |

More cards, light and dark, are in [docs/cards/](docs/cards/).

## How Coingecko API is used

Coingecko is where every fact in a reply comes from. The bot uses the onchain (GeckoTerminal) endpoints of the Coingecko Pro API for the Solana network:

| Endpoint | What it gives the bot |
|---|---|
| `/onchain/networks/solana/tokens/{address}?include=top_pools` | Price, FDV, market cap, 24h volume, and every pool with its DEX, reserve and 24h buys and sells |
| `/onchain/networks/solana/tokens/{address}/info` | Mint and freeze authority, honeypot flag, GT score, holder count, top-10 share, developer address and holding |
| `/onchain/networks/solana/tokens/{address}/trades` | Time of the last trade, to tell a live token from a dead one |
| `/onchain/networks/solana/tokens/{address}/ohlcv/hour` | Hourly price path, for pumps, dumps and the peak since a call |
| `/onchain/networks/solana/tokens/{address}/top_holders` | The top 10 wallets and their share of supply |

The first three are gathered for every token posted ([src/facts.ts](src/facts.ts)). The last two are tools the agent calls when it wants more detail ([src/agent.ts](src/agent.ts)).

**Bonding curves aren't liquidity.** A dead Pump.fun token still shows about $1.5k "reserve", which is the curve's own pot and can't be sold into. Receipts uses the DEX id of each pool from Coingecko to split launchpad curves (pump-fun, meteora-dbc, raydium-launchlab and others) from real pools. It reports only the second as "real liquidity", and judges whether a token is alive by its trades, not its reserve.

Every reply and follow-up links to the token's GeckoTerminal page, so readers can check the numbers, and ends with "Data by Coingecko API". Responses are cached for 30 seconds (10 minutes for token info and holders), and rate-limited requests are retried with backoff ([src/coingecko.ts](src/coingecko.ts)).

## How Solana is used

- **Detecting tokens.** The bot finds Solana mint addresses (base58, 32 to 44 characters) in chat messages and ignores wrapped SOL, USDC, USDT and system programs ([src/detect.ts](src/detect.ts)).
- **Tamper-proof receipts.** For each check, the bot writes a memo transaction from its own wallet using `@solana/kit` and the SPL Memo program ([src/onchain.ts](src/onchain.ts)). A call receipt holds the token, the snapshot (price, FDV, real liquidity, 24h trades) and the one-line verdict. A follow-up receipt holds the change since the call and points to the call's transaction signature.
  ```
  receipts:v1 {"k":"call","g":"3d0420e33a","tok":"DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263","sym":"Bonk","at":"2026-12-05T19:24:22.135Z","px":0.000001704567351,"fdv":149992147.836749,"liq":394454,"tr24":30247,"v":"Real market, top 10 wallets hold 40.8%"}
  ```
- **Reading the record back.** `npm run ledger [-- <wallet>]` rebuilds every call and its follow-ups from `getSignaturesForAddress` alone, with no database. Anyone can run it against any Receipts wallet.
- **Privacy.** No usernames or Telegram group ids go onchain. A group appears only as a 10-character keyed hash, so the same group's calls can be linked without revealing which group it is.
- **Cost.** One receipt is one signature, about 0.000005 SOL. It runs on devnet by default; set `SOLANA_CLUSTER=mainnet-beta` for mainnet. The chain write comes just before the reply, so the receipt's signature can be printed on the card. It adds a second or two, and a failed write never stops a reply: the card then says the receipt wasn't written.

Demo bot wallet (devnet): [2QMyb9kENGSE5ETrBJseFDnRD2hkt3X6ydC7oAD7enoe](https://explorer.solana.com/address/2QMyb9kENGSE5ETrBJseFDnRD2hkt3X6ydC7oAD7enoe?cluster=devnet)

## How it works

```
Telegram message ──► find Solana addresses ──► Coingecko facts (market, info, trades)
                                                   │
                                                   ▼
                          Claude agent (can also pull price path, top holders)
                                                   │
                                                   ▼
                          fixed risk rules ──► memo transaction on Solana (call receipt)
                                                   │
                                                   ▼
                          receipt card image + caption, posted as a reply in the group
                                                   │
                                                   └──► saved in SQLite ──► 24h / 7d timer ──► follow-up reply + follow-up receipt
```

The card is built by code: the risk level and checks come from fixed rules, every number is formatted from Coingecko data, and the image is drawn locally with satori and resvg from a Figma design ([docs/design/](docs/design/)). Claude (`claude-opus-5-5`, through the Anthropic SDK's tool runner) returns JSON with only the verdict line and up to two notes. Its tools only return Coingecko data, and its instructions forbid any number that isn't in a tool result. It reports and never says buy or sell.

## Run it

Needs Node 22.5 or newer (for `node:sqlite`).

```bash
git clone <this repo> && cd receipts
npm install
cp .env.example .env   # then fill in the keys
```

| Variable | Where to get it |
|---|---|
| `COINGECKO_API_KEY` | A Coingecko Pro API key (onchain endpoints) |
| `TELEGRAM_BOT_TOKEN` | Create a bot with @BotFather, then send `/setprivacy` → Disable so it can see group messages |
| `ANTHROPIC_API_KEY` | Optional if you sign in with `ant auth login` (the Anthropic CLI); otherwise an API key from the Claude Console |
| `SOLANA_CLUSTER` | `devnet` (default) or `mainnet-beta`. Set `RECEIPTS_ONCHAIN=off` to skip receipts |
| `SOLANA_RPC_URL` | Optional; a public RPC is used by default |
| `CARD_THEME` | `dark` (default) or `light` receipt cards |

```bash
npm run wallet            # creates the bot wallet (receipts-wallet.json, gitignored) and shows its address
npm start                 # run the bot, follow-ups after 24h and 7d
npm run demo              # same, but follow-ups after 2 and 5 minutes
```

Fund the wallet with devnet SOL from [faucet.solana.com](https://faucet.solana.com) before the first receipt.

Dev helpers:

```bash
npm run check -- <token address>            # print the Coingecko facts for a token
npm run try -- "<a chat message>" [--followup]  # see the bot's reply without Telegram
npm run ledger [-- <wallet address>]          # rebuild a bot's track record from Solana
npm run card -- <token address>               # render light and dark receipt cards to docs/cards/
npm run card:assets                           # rebuild card backgrounds from the Figma exports in docs/design/
```

Then add the bot to a group and post a token address.

## Project layout

| File | Purpose |
|---|---|
| [src/bot.ts](src/bot.ts) | Telegram wiring, commands, follow-up timer |
| [src/agent.ts](src/agent.ts) | Claude agent, its tools and instructions |
| [src/facts.ts](src/facts.ts) | Gathers and shapes Coingecko data for a token |
| [src/coingecko.ts](src/coingecko.ts) | Coingecko client with auth, cache and retries |
| [src/detect.ts](src/detect.ts) | Finds Solana token addresses in text |
| [src/onchain.ts](src/onchain.ts) | Bot wallet, memo receipts, reading them back |
| [src/store.ts](src/store.ts) | SQLite store for calls and follow-ups |
| [src/card.ts](src/card.ts) | Draws the receipt card image (satori and resvg) |
| [src/card-assets.ts](src/card-assets.ts) | Builds card backgrounds and icons from the Figma exports |
| [docs/design/](docs/design/) | The card design, one SVG per risk level and theme |

## Not financial advice

Receipts reports what the data says. It doesn't tell anyone to buy or sell, and data can be missing or delayed.

Data by Coingecko API
