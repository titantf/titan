// Query and response shapes of the ledger reads, shared by the player's own
// routes (./hub.ts, /api/commerce/ledger) and the staff view of any player
// (../admin/ledger.ts, /api/admin/ledger/:userId), the whole economy's
// ledger (../admin/economy.ts), and of the item ledger next to them
// (…/ledger/items).
import { isoDateTimeSchema } from "@hype/contracts/dates";
import {
	historyEventSchema,
	historyItemSchema,
} from "@hype/contracts/item-history";
import {
	ITEM_LEDGER_DIRECTIONS,
	ITEM_LEDGER_GROUPS,
} from "@hype/contracts/item-ledger";
import { LEDGER_CURRENCIES, LEDGER_GROUPS } from "@hype/contracts/ledger";
import { cursorQuerySchema } from "@hype/db/lib/pagination";
import { z } from "zod";

import { timezoneQuery } from "../../services/core/zone-days";

const currency = z.enum(LEDGER_CURRENCIES);

/** GET …/ledger?currency&kind&from&to&cursor&limit */
export const ledgerQuerySchema = cursorQuerySchema.extend({
	currency: currency.optional(),
	from: isoDateTimeSchema.optional(),
	kind: z.enum(LEDGER_GROUPS).optional(),
	to: isoDateTimeSchema.optional(),
});

export const ledgerResponse = z.object({
	items: z.array(
		z.object({
			balanceAfter: z.number(),
			createdAt: z.string(),
			currency,
			delta: z.number(),
			group: z.enum(LEDGER_GROUPS),
			href: z.string().nullable(),
			id: z.string(),
			/** Only on the whole economy's ledger. */
			player: z
				.object({
					avatar: z.string(),
					country: z.string(),
					id: z.string(),
					name: z.string(),
				})
				.optional(),
			reason: z.string(),
			text: z.string(),
		})
	),
	nextCursor: z.string().nullable(),
});

/** GET …/ledger/chart?currency&from&to&timezone */
export const ledgerChartQuerySchema = z.object({
	currency: currency.default("credits"),
	from: isoDateTimeSchema.optional(),
	timezone: timezoneQuery,
	to: isoDateTimeSchema.optional(),
});

const checkLine = z.object({
	balance: z.number(),
	currency,
	last: z.number().nullable(),
	ledger: z.number(),
	ok: z.boolean(),
	opening: z.number(),
	rows: z.number(),
});

/** GET /api/admin/ledger/:id/check */
export const ledgerCheckResponse = z.object({
	checkedAt: z.string(),
	lines: z.array(checkLine),
	ok: z.boolean(),
});

/** GET /api/admin/ledger-check, POST /api/admin/ledger-check/run */
export const ledgerCheckRunResponse = z.object({
	checked: z.number(),
	flagged: z.array(
		z.object({
			balance: z.number(),
			currency,
			last: z.number().nullable(),
			ledger: z.number(),
			name: z.string(),
			userId: z.string(),
		})
	),
	flaggedCount: z.number(),
	ranAt: z.string().nullable(),
});

export const ledgerChartResponse = z.object({
	currency,
	days: z.array(
		z.object({
			balance: z.number(),
			date: z.string(),
			in: z.number(),
			out: z.number(),
		})
	),
});

/** GET …/ledger/items?kind&from&to&cursor&limit */
export const itemLedgerQuerySchema = cursorQuerySchema.extend({
	from: isoDateTimeSchema.optional(),
	kind: z.enum(ITEM_LEDGER_GROUPS).optional(),
	to: isoDateTimeSchema.optional(),
});

export const itemLedgerResponse = z.object({
	items: z.array(
		historyEventSchema.extend({
			direction: z.enum(ITEM_LEDGER_DIRECTIONS),
			group: z.enum(ITEM_LEDGER_GROUPS),
			item: historyItemSchema,
			serial: z.number(),
			tradeId: z.string().nullable(),
		})
	),
	nextCursor: z.string().nullable(),
});
