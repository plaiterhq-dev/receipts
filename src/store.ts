// Every shill the bot sees, with a snapshot at the moment it was posted, so follow-ups can compare.
import { DatabaseSync } from "node:sqlite";
import type { TokenFacts } from "./facts.js";

const db = new DatabaseSync(process.env.RECEIPTS_DB ?? "receipts.db");
db.exec(`
  CREATE TABLE IF NOT EXISTS calls (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    chat_id INTEGER NOT NULL,
    message_id INTEGER NOT NULL,
    caller_id INTEGER,
    caller_name TEXT,
    token TEXT NOT NULL,
    symbol TEXT,
    called_at TEXT NOT NULL,
    price_usd REAL,
    fdv_usd REAL,
    real_liquidity_usd REAL,
    trades_24h INTEGER,
    snapshot TEXT NOT NULL,
    followups_done TEXT NOT NULL DEFAULT ''
  );
  CREATE INDEX IF NOT EXISTS calls_chat ON calls(chat_id, called_at);
`);
// Onchain receipt signature for the call (added after first release, so migrate in place).
try { db.exec(`ALTER TABLE calls ADD COLUMN receipt_sig TEXT`); } catch {}

export interface Call {
  id: number; chat_id: number; message_id: number; caller_id: number | null; caller_name: string | null;
  token: string; symbol: string | null; called_at: string; price_usd: number | null; fdv_usd: number | null;
  real_liquidity_usd: number | null; trades_24h: number | null; snapshot: string; followups_done: string;
  receipt_sig: string | null;
}

export function saveCall(c: { chatId: number; messageId: number; callerId?: number; callerName?: string; facts: TokenFacts }): number {
  const f = c.facts;
  const r = db.prepare(`INSERT INTO calls (chat_id, message_id, caller_id, caller_name, token, symbol, called_at, price_usd, fdv_usd, real_liquidity_usd, trades_24h, snapshot)
              VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
    .run(c.chatId, c.messageId, c.callerId ?? null, c.callerName ?? null, f.address, f.symbol, f.checkedAt,
      f.priceUsd, f.fdvUsd, f.realLiquidityUsd, f.trades24h, JSON.stringify({ ...f, pools: undefined }));
  return Number(r.lastInsertRowid);
}

export function setReceipt(id: number, sig: string) {
  db.prepare(`UPDATE calls SET receipt_sig = ? WHERE id = ?`).run(sig, id);
}

/** Same token already shilled in this chat recently? Then the bot keeps quiet or points back. */
export function recentCallOf(chatId: number, token: string, withinHours: number): Call | undefined {
  const since = new Date(Date.now() - withinHours * 3.6e6).toISOString();
  return db.prepare(`SELECT * FROM calls WHERE chat_id = ? AND token = ? AND called_at > ? ORDER BY called_at DESC LIMIT 1`)
    .get(chatId, token, since) as Call | undefined;
}

export function dueFollowUps(label: string, afterMs: number, limit = 20): Call[] {
  const before = new Date(Date.now() - afterMs).toISOString();
  return (db.prepare(`SELECT * FROM calls WHERE called_at <= ? AND (',' || followups_done || ',') NOT LIKE ? ORDER BY called_at LIMIT ?`)
    .all(before, `%,${label},%`, limit) as unknown) as Call[];
}

export function markFollowUp(id: number, label: string) {
  db.prepare(`UPDATE calls SET followups_done = CASE WHEN followups_done = '' THEN ? ELSE followups_done || ',' || ? END WHERE id = ?`)
    .run(label, label, id);
}

export function chatCalls(chatId: number, sinceDays: number, limit = 15): Call[] {
  const since = new Date(Date.now() - sinceDays * 864e5).toISOString();
  return (db.prepare(`SELECT * FROM calls WHERE chat_id = ? AND called_at > ? ORDER BY called_at DESC LIMIT ?`)
    .all(chatId, since, limit) as unknown) as Call[];
}
