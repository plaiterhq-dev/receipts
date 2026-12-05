// Tamper-proof receipts: every call the bot makes, and every follow-up, is written to Solana as a memo
// from the bot's own wallet. Anyone can rebuild the bot's full track record from the chain alone,
// and nobody (us included) can quietly edit a bad call after the fact.
//
// Privacy: no usernames or group ids go onchain. A group appears only as a short keyed hash.
import { createHmac, webcrypto } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import {
  address, airdropFactory, appendTransactionMessageInstruction, createKeyPairSignerFromBytes, createSolanaRpc,
  createSolanaRpcSubscriptions, createTransactionMessage, getSignatureFromTransaction, lamports, pipe,
  sendAndConfirmTransactionFactory, setTransactionMessageFeePayerSigner, setTransactionMessageLifetimeUsingBlockhash,
  signTransactionMessageWithSigners, type KeyPairSigner,
} from "@solana/kit";
import { getAddMemoInstruction } from "@solana-program/memo";

export const CLUSTER = (process.env.SOLANA_CLUSTER ?? "devnet") as "devnet" | "mainnet-beta";
const RPC = process.env.SOLANA_RPC_URL ?? `https://api.${CLUSTER}.solana.com`;
const WS = RPC.replace(/^http/, "ws");
const WALLET_FILE = process.env.RECEIPTS_WALLET ?? "receipts-wallet.json";
const PREFIX = "receipts:v1 ";

export const rpc = createSolanaRpc(RPC);
const rpcSubscriptions = createSolanaRpcSubscriptions(WS);

export const explorerTx = (sig: string) => `https://explorer.solana.com/tx/${sig}${CLUSTER === "devnet" ? "?cluster=devnet" : ""}`;
export const explorerAccount = (a: string) => `https://explorer.solana.com/address/${a}${CLUSTER === "devnet" ? "?cluster=devnet" : ""}`;

// ---- Bot wallet (a local keypair file, never committed) ----

interface WalletFile { secretKey: number[]; groupSalt: string }

async function createWalletFile(): Promise<WalletFile> {
  const kp = (await webcrypto.subtle.generateKey({ name: "Ed25519" }, true, ["sign", "verify"])) as unknown as webcrypto.CryptoKeyPair;
  const pkcs8 = new Uint8Array(await webcrypto.subtle.exportKey("pkcs8", kp.privateKey));
  const pub = new Uint8Array(await webcrypto.subtle.exportKey("raw", kp.publicKey));
  const secret = [...pkcs8.slice(-32), ...pub]; // Solana CLI format: 32-byte seed + 32-byte public key
  const w = { secretKey: secret, groupSalt: Buffer.from(webcrypto.getRandomValues(new Uint8Array(16))).toString("hex") };
  writeFileSync(WALLET_FILE, JSON.stringify(w), { mode: 0o600 });
  return w;
}

let walletPromise: Promise<{ signer: KeyPairSigner; salt: string }> | undefined;
export function botWallet() {
  walletPromise ??= (async () => {
    const w: WalletFile = existsSync(WALLET_FILE) ? JSON.parse(readFileSync(WALLET_FILE, "utf8")) : await createWalletFile();
    return { signer: await createKeyPairSignerFromBytes(new Uint8Array(w.secretKey)), salt: w.groupSalt };
  })();
  return walletPromise;
}

export async function groupTag(chatId: number) {
  const { salt } = await botWallet();
  return createHmac("sha256", salt).update(String(chatId)).digest("hex").slice(0, 10);
}

export async function balanceSol() {
  const { signer } = await botWallet();
  const { value } = await rpc.getBalance(signer.address).send();
  return Number(value) / 1e9;
}

export async function airdrop(sol = 1) {
  if (CLUSTER !== "devnet") throw new Error("Airdrops only exist on devnet");
  const { signer } = await botWallet();
  return airdropFactory({ rpc, rpcSubscriptions })({
    recipientAddress: signer.address, lamports: lamports(BigInt(Math.round(sol * 1e9))), commitment: "confirmed",
  });
}

// ---- Writing receipts ----

export type Receipt =
  | { k: "call"; g: string; tok: string; sym: string; at: string; px: number | null; fdv: number | null; liq: number; tr24: number; v: string; lvl?: string }
  | { k: "follow"; g: string; tok: string; sym: string; at: string; ref: string | null; after: string; px: number | null; chg: number | null; tr24: number; lvl?: string };

const sendAndConfirm = sendAndConfirmTransactionFactory({ rpc, rpcSubscriptions });

/** Write one receipt as a memo. Returns the transaction signature. */
export async function writeReceipt(r: Receipt): Promise<string> {
  const memo = PREFIX + JSON.stringify(r);
  if (Buffer.byteLength(memo) > 560) throw new Error("Receipt too long for a memo");
  const { signer } = await botWallet();
  const { value: blockhash } = await rpc.getLatestBlockhash().send();
  const msg = pipe(
    createTransactionMessage({ version: 0 }),
    (m) => setTransactionMessageFeePayerSigner(signer, m),
    (m) => setTransactionMessageLifetimeUsingBlockhash(blockhash, m),
    (m) => appendTransactionMessageInstruction(getAddMemoInstruction({ memo, signers: [signer] }), m),
  );
  const tx = await signTransactionMessageWithSigners(msg);
  await sendAndConfirm(tx as Parameters<typeof sendAndConfirm>[0], { commitment: "confirmed" });
  return getSignatureFromTransaction(tx);
}

/** Never let a chain hiccup stop the bot from replying in the group. */
export async function tryWriteReceipt(r: Receipt): Promise<string | null> {
  if (process.env.RECEIPTS_ONCHAIN === "off") return null;
  try { return await writeReceipt(r); } catch (e) { console.error("onchain receipt failed:", (e as Error).message); return null; }
}

// ---- Reading the track record back from the chain alone ----

export async function readReceipts(walletAddress?: string, limit = 1000) {
  const who = walletAddress ? address(walletAddress) : (await botWallet()).signer.address;
  const sigs = await rpc.getSignaturesForAddress(who, { limit }).send();
  const out: (Receipt & { sig: string; blockTime: number | null })[] = [];
  for (const s of sigs) {
    if (s.err || !s.memo) continue;
    // RPC returns memos as "[length] text"
    const text = String(s.memo).replace(/^\[\d+\]\s*/, "");
    if (!text.startsWith(PREFIX)) continue;
    try { out.push({ ...JSON.parse(text.slice(PREFIX.length)), sig: s.signature, blockTime: s.blockTime == null ? null : Number(s.blockTime) }); } catch {}
  }
  return out.reverse(); // oldest first
}
