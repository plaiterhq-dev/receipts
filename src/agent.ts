// The agent: decides whether a message is a shill, digs into the data it needs, and writes a grounded reply.
// Every figure it may quote comes from a tool result; it is told never to invent one.
import Anthropic from "@anthropic-ai/sdk";
import { betaZodTool } from "@anthropic-ai/sdk/helpers/beta/zod";
import { z } from "zod";
import { cg } from "./coingecko.js";
import { getTokenFacts, type TokenFacts } from "./facts.js";
import type { Call } from "./store.js";

const client = new Anthropic();
const MODEL = "claude-opus-5-5";

const SYSTEM = `You are Receipts, a bot in a Telegram group where people post Solana tokens to buy.
When someone shills a token, the bot posts a card with the facts. The card already shows, from fixed rules:
a risk level, price, value, trades and volume, real liquidity, top-10 holder share, developer holding,
mint/freeze authority and the honeypot flag. You write only the words around it.

Return JSON:
- skip: true if the message is not someone pointing at a token to buy (a bug report, a wallet address, a token only mentioned in passing). Otherwise false.
- verdict: one plain sentence, at most 70 characters, that sums up what the facts mean for someone thinking of buying. Example: "Real market, but a few wallets control a lot of it."
- notes: 0 to 2 short sentences (each under 110 characters) with something the card does not already show, found with your tools: a pump or dump in the price path, one wallet holding a big share, trading that stopped recently. Leave it empty rather than repeat the card.

Rules:
- Use only numbers that appear in tool results or the facts you are given. Never estimate or invent one.
- Write numbers the way the card does: prices with $ and 4 significant digits ($0.000001906), money short ($268.8k, $1.35M), percentages with one decimal (10.4%). Never repeat a fact the card already shows.
- If a tool fails or has no data, leave it out of the notes. Never mention tools, errors or missing data in notes.
- Liquidity in a launchpad bonding curve (pump-fun, meteora-dbc, raydium-launchlab and similar) is not exit liquidity.
- oldestPoolCreatedAt is when the oldest of the token's current top pools was created, not when the token launched. Never call it the launch date or the token's age unless the token still has a launchpad curve pool.
- Plain words, sentence case, no hype, no jargon, no "buy"/"sell" advice, no markdown. Be fair to the poster; describe the token, never the person.`;


const tools = [
  betaZodTool({
    name: "get_token_facts",
    description: "Current market, liquidity, trading, security and holder facts for a Solana token, from Coingecko.",
    inputSchema: z.object({ address: z.string().describe("Solana token mint address") }),
    run: async ({ address }) => {
      const f = await getTokenFacts(address);
      return f ? JSON.stringify({ ...f, pools: f.pools.slice(0, 5) }) : "Coingecko has no data for this address.";
    },
  }),
  betaZodTool({
    name: "get_price_path",
    description: "Hourly price candles for a Solana token over the last N hours (max 168), to see pumps, dumps and when trading stopped.",
    inputSchema: z.object({ address: z.string(), hours: z.number().int().min(1).max(168) }),
    run: async ({ address, hours }) => {
      const r: any = await cg(`/onchain/networks/solana/tokens/${address}/ohlcv/hour?limit=${hours}`);
      const rows = (r.data?.attributes?.ohlcv_list ?? []).map((c: number[]) => ({
        at: new Date(c[0] * 1000).toISOString().slice(0, 13) + "h", close: c[4], volumeUsd: Math.round(c[5]),
      }));
      return JSON.stringify(rows.reverse());
    },
  }),
  betaZodTool({
    name: "get_top_holders",
    description: "Top 10 holder wallets of a Solana token with the share of supply each holds.",
    inputSchema: z.object({ address: z.string() }),
    run: async ({ address }) => {
      const r: any = await cg(`/onchain/networks/solana/tokens/${address}/top_holders`, 10 * 60_000);
      return JSON.stringify((r.data?.attributes?.holders ?? []).slice(0, 10).map((h: any) => ({ rank: h.rank, wallet: h.address, label: h.label, pct: h.percentage })));
    },
  }),
];

const WordsSchema = z.object({
  skip: z.boolean(),
  verdict: z.string(),
  notes: z.array(z.string()),
});
const OUTPUT_FORMAT = {
  type: "json_schema" as const,
  schema: {
    type: "object",
    properties: {
      skip: { type: "boolean" },
      verdict: { type: "string" },
      notes: { type: "array", items: { type: "string" } },
    },
    required: ["skip", "verdict", "notes"],
    additionalProperties: false,
  },
};

async function run(userContent: string): Promise<z.infer<typeof WordsSchema> | null> {
  const final = await client.beta.messages.toolRunner({
    model: MODEL,
    max_tokens: 4000,
    max_iterations: 5,
    output_config: { effort: "low", format: OUTPUT_FORMAT },
    betas: ["server-side-fallback-2026-07-01"],
    fallbacks: "default",
    system: SYSTEM,
    tools,
    messages: [{ role: "user", content: userContent }],
  });
  if (final.stop_reason === "refusal") return null;
  const text = final.content.flatMap((b) => (b.type === "text" ? [b.text] : [])).join("").trim();
  const parsed = WordsSchema.safeParse((() => { try { return JSON.parse(text); } catch { return null; } })());
  if (!parsed.success) { console.error("agent returned unexpected output:", text.slice(0, 200)); return null; }
  const w = parsed.data;
  return { skip: w.skip, verdict: w.verdict.trim().slice(0, 120), notes: w.notes.map((n) => n.trim()).filter(Boolean).slice(0, 2) };
}

export type Words = { verdict: string; notes: string[] };

/** Words for the first reply when a token is posted. Returns null when the bot should stay quiet. */
export async function replyToShill(message: string, poster: string, facts: TokenFacts[]): Promise<Words | null> {
  const w = await run(
    `${poster} posted in the group:\n"""${message.slice(0, 1500)}"""\n\n` +
    `Facts gathered just now (Coingecko):\n${JSON.stringify(facts.map((f) => ({ ...f, pools: f.pools.slice(0, 5) })))}\n\n` +
    `You may call tools for more detail (price path, top holders). Then return the JSON.`,
  );
  return !w || w.skip ? null : w;
}

/** Words for a follow-up some time after the shill. Never skips. */
export async function writeFollowUp(call: Call, label: string): Promise<Words | null> {
  const w = await run(
    `${label} ago, ${call.caller_name ?? "someone"} posted $${call.symbol ?? "this token"} (${call.token}) in this group.\n` +
    `Snapshot at that moment: ${call.snapshot}\n\n` +
    `The card will show the price change, real liquidity, trades and holder share then and now. ` +
    `Get the current facts and the price path since the post, then return the JSON with skip false. ` +
    `The verdict says how the call turned out so far (for example "Down a little, still trading normally."). ` +
    `Notes can cover the peak or low since the post, or a sharp move, if notable.`,
  );
  return w ? { verdict: w.verdict, notes: w.notes } : null;
}
