// Indexes of the two ledgers (`ledger_entries` in ./core.ts, `xp_entries` in
// ./game-economy.ts), kept here because core.ts is on the file-length list
// and may only shrink.
import type { Schema } from "mongoose";

/** Declares the lookup and sort indexes of LedgerEntry. */
export function indexLedgerEntrySchema(schema: Schema): void {
	// A player's own history pages by (createdAt, _id); the currency and reason
	// variants serve the history filters and the profit / sparkline aggregations.
	schema.index({ userId: 1, createdAt: -1, _id: -1 });
	schema.index({ userId: 1, currency: 1, createdAt: -1, _id: -1 });
	schema.index({ userId: 1, reason: 1, createdAt: -1, _id: -1 });
	schema.index({ refType: 1, refId: 1 });
	indexWholeLedger(schema, true);
}

/** Declares the lookup and sort indexes of XpEntry. */
export function indexXpEntrySchema(schema: Schema): void {
	schema.index({ userId: 1, createdAt: -1, _id: -1 });
	schema.index({ userId: 1, reason: 1, createdAt: -1, _id: -1 });
	indexWholeLedger(schema, false);
}

/**
 * The whole economy's ledger (/admin/commerce/economy): every player's rows
 * newest first, and a date range of every row, without a user id.
 */
function indexWholeLedger(schema: Schema, byCurrency: boolean): void {
	schema.index({ createdAt: -1, _id: -1 });
	if (byCurrency) {
		schema.index({ currency: 1, createdAt: -1, _id: -1 });
	}
}
