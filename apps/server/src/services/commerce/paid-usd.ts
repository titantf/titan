// What a stored payment (`Donation`) was worth in US cents, at the rate of the
// day it was paid. The old site took Singapore dollars, this one US dollars, so
// amounts are never added up as they are: donor levels (../titles) and the
// Titan+ page's top subscribers (./plus) both count with this.
import { FxRateModel } from "@hype/db";

import { dayOf } from "./fx-rates";

export interface PaymentRow {
	amountCents?: number;
	createdAt?: Date;
	currency?: string;
	date?: Date | null;
}

/** Units per USD by currency, each day's rates in day order. */
type RateTable = Map<string, { day: string; rate: number }[]>;

/** Past days' rates do not change: one read an hour is plenty. */
const RATE_CACHE_MS = 60 * 60_000;
let cached: { at: number; table: RateTable } | null = null;

/** Every stored day's rate of the currencies these payments were made in. */
export async function rateTable(
	payments: readonly PaymentRow[]
): Promise<RateTable> {
	const codes = new Set(
		payments.map((p) => (p.currency ?? "SGD").toUpperCase())
	);
	codes.delete("USD");
	if (codes.size === 0) {
		return new Map();
	}
	const now = Date.now();
	if (
		cached &&
		now - cached.at < RATE_CACHE_MS &&
		[...codes].every((code) => cached?.table.has(code))
	) {
		return cached.table;
	}
	const rows = await FxRateModel.find({}, { day: 1, perUsd: 1 })
		.sort({ day: 1 })
		.lean<{ day: string; perUsd?: Record<string, number> }[]>();
	const table: RateTable = new Map();
	for (const row of rows) {
		for (const [code, rate] of Object.entries(row.perUsd ?? {})) {
			if (rate > 0) {
				const list = table.get(code) ?? [];
				list.push({ day: row.day, rate });
				table.set(code, list);
			}
		}
	}
	cached = { at: now, table };
	return table;
}

/**
 * The rate on the stored day nearest `day`: the last on or before it, else
 * the first after it (as the medals' donor total reads it).
 */
function rateOn(table: RateTable, code: string, day: string): number | null {
	const rates = table.get(code) ?? [];
	let found: number | null = null;
	for (const row of rates) {
		if (row.day > day) {
			return found ?? row.rate;
		}
		found = row.rate;
	}
	return found;
}

/** The payment in US cents; 0 while its currency has no stored rate. */
export function paymentCents(row: PaymentRow, table: RateTable): number {
	const cents = row.amountCents ?? 0;
	const code = (row.currency ?? "SGD").toUpperCase();
	if (cents <= 0 || code === "USD") {
		return Math.max(0, cents);
	}
	// Legacy rows kept no date: their import day stands in.
	const day = dayOf(row.date ?? row.createdAt ?? new Date());
	const rate = rateOn(table, code, day);
	return rate ? Math.round(cents / rate) : 0;
}
