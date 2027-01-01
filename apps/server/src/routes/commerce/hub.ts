// Exchange dashboard ("hub") routes, mounted at /api/commerce:
//
// GET  /wallets                     balances, 24 hour change, 30 day line
// GET  /ledger?currency&kind&from&to&cursor&limit   the caller's own history
// GET  /ledger/csv?currency&kind&from&to          the same as one CSV file
// GET  /ledger/chart?currency&from&to&timezone   daily balance, in and out (own)
// GET  /ledger/items?kind&from&to&cursor&limit   own item history entries
// GET  /profit?range=7d|30d|all     the caller's own profit report
// GET  /gift-setting                "let anyone send me gifts" (own)
// PUT  /gift-setting { openGifts }
// GET  /gift-setting/:userId        does that player take gifts from anyone
// GET  /exchange/metal              metal order desk (rates + own order)
// POST /exchange/metal { refined, want }       record a waiting metal order
// POST /exchange/metal/:id/cancel   take the own waiting order back
//
// Every route is for the signed-in player's own data. Nothing here moves a
// balance: the reads are reads, the gift setting is a preference and a metal
// order is only a record until staff confirm it (./admin-metal.ts).
import type {
	GiftAccess,
	GiftSetting,
	MetalDesk,
} from "@hype/contracts/exchange-hub";
import {
	giftSettingSchema,
	hubIdSchema,
	metalOrderRequestSchema,
} from "@hype/contracts/exchange-hub";
import type { ItemLedgerRow } from "@hype/contracts/item-ledger";
import {
	LEDGER_GROUPS,
	type LedgerChart,
	type LedgerItem,
	PROFIT_RANGES,
	type ProfitReport,
	WALLET_CURRENCIES,
	type WalletsOverview,
} from "@hype/contracts/ledger";
import type { CursorPage } from "@hype/contracts/pagination";
import { Hono } from "hono";
import { z } from "zod";

import {
	type AppEnv,
	currentUser,
	rateLimit,
	requireUser,
	validate,
} from "../../lib/http";
import { idempotent } from "../../lib/idempotency";
import { describe } from "../../lib/route-meta";
import { listItemLedger } from "../../services/commerce/item-ledger";
import { listLedger, walletsOverview } from "../../services/commerce/ledger";
import { ledgerChart } from "../../services/commerce/ledger-chart";
import {
	cancelMetalOrder,
	createMetalOrder,
	metalDesk,
} from "../../services/commerce/metal-orders";
import { profitReport } from "../../services/commerce/profit";
import {
	getGiftSetting,
	giftAccess,
	setGiftSetting,
} from "../../services/market/gift-partner";
import { purchaseLimit, requestKey } from "./common";
import {
	describeLedgerCsv,
	ledgerCsvQuerySchema,
	sendLedgerCsv,
} from "./ledger-csv";
import {
	itemLedgerQuerySchema,
	itemLedgerResponse,
	ledgerChartQuerySchema,
	ledgerChartResponse,
	ledgerQuerySchema,
	ledgerResponse,
} from "./ledger-schemas";

const currency = z.enum(WALLET_CURRENCIES);
const group = z.enum(LEDGER_GROUPS);

const walletsResponse = z.object({
	days: z.number().int(),
	wallets: z.array(
		z.object({
			balance: z.number(),
			change24h: z.number(),
			currency,
			series: z.array(z.number()),
		})
	),
});

const profitResponse = z.object({
	currencies: z.array(
		z.object({
			currency,
			groups: z.array(
				z.object({
					group,
					in: z.number(),
					net: z.number(),
					out: z.number(),
				})
			),
			in: z.number(),
			net: z.number(),
			out: z.number(),
			previousNet: z.number().nullable(),
			trading: z.object({
				marketPurchases: z.number(),
				marketSales: z.number(),
				net: z.number(),
				tradesPaid: z.number(),
				tradesReceived: z.number(),
			}),
		})
	),
	entries: z.number().int(),
	from: z.string().nullable(),
	range: z.enum(PROFIT_RANGES),
	to: z.string(),
});

const giftSettingResponse = z.object({ openGifts: z.boolean() });
const giftAccessResponse = z.object({
	needsLink: z.boolean(),
	...giftSettingResponse.shape,
});

const metalOrderResponse = z.object({
	amount: z.number().int(),
	createdAt: z.string(),
	expiresAt: z.string(),
	id: z.string(),
	note: z.string(),
	refined: z.number().int(),
	state: z.enum(["waiting", "confirmed", "closed"]),
	want: z.enum(["gems", "credits"]),
});
export const metalOrderResultSchema = z.object({ order: metalOrderResponse });

const metalDeskResponse = z.object({
	creditPackages: z.array(
		z.object({ creditsCents: z.number().int(), refined: z.number().int() })
	),
	gemsPerRefined: z.number().int(),
	last: metalOrderResponse.nullable(),
	maxRefined: z.number().int(),
	order: metalOrderResponse.nullable(),
	tradeUrl: z.string().nullable(),
	ttlHours: z.number().int(),
});

/** History pages and the chart share this limit. */
const readLimit = rateLimit({
	key: "commerce.ledger",
	max: 120,
	store: "memory",
	windowMs: 60_000,
});

/** One file reads up to 5,000 rows. */
const csvLimit = rateLimit({
	key: "commerce.ledger-csv",
	max: 10,
	store: "memory",
	windowMs: 60_000,
});

export const hubRoutes = new Hono<AppEnv>()
	.get(
		"/wallets",
		describe({
			response: walletsResponse,
			summary: "The caller's wallets: balance, 24 hour change, 30 day line",
			tags: ["commerce"],
		}),
		requireUser,
		async (c) => {
			const body: WalletsOverview = await walletsOverview(currentUser(c).id);
			return c.json(body);
		}
	)
	.get(
		"/ledger",
		describe({
			response: ledgerResponse,
			summary: "The caller's own XP and wallet history, newest first",
			tags: ["commerce"],
		}),
		requireUser,
		readLimit,
		validate("query", ledgerQuerySchema),
		async (c) => {
			const body: CursorPage<LedgerItem> = await listLedger(
				currentUser(c).id,
				c.req.valid("query")
			);
			return c.json(body);
		}
	)
	.get(
		"/ledger/csv",
		describeLedgerCsv("The caller's own XP and wallet history as CSV", [
			"commerce",
		]),
		requireUser,
		csvLimit,
		validate("query", ledgerCsvQuerySchema),
		(c) => {
			const { id } = currentUser(c);
			return sendLedgerCsv(c, c.req.valid("query"), (query) =>
				listLedger(id, query)
			);
		}
	)
	.get(
		"/ledger/chart",
		describe({
			errors: [{ code: "INVALID_RANGE", status: 400 }],
			response: ledgerChartResponse,
			summary: "The caller's balance, in and out per day for one currency",
			tags: ["commerce"],
		}),
		requireUser,
		readLimit,
		validate("query", ledgerChartQuerySchema),
		async (c) => {
			const body: LedgerChart = await ledgerChart(
				currentUser(c).id,
				c.req.valid("query")
			);
			return c.json(body);
		}
	)
	.get(
		"/ledger/items",
		describe({
			errors: [{ code: "INVALID_RANGE", status: 400 }],
			response: itemLedgerResponse,
			summary: "The caller's own item history entries, newest first",
			tags: ["commerce"],
		}),
		requireUser,
		readLimit,
		validate("query", itemLedgerQuerySchema),
		async (c) => {
			// The caller's own moves only, every counterpart masked as the
			// caller may see them (a private player stays "A private player"),
			// like the trade and market pages already show them.
			const user = currentUser(c);
			const body: CursorPage<ItemLedgerRow> = await listItemLedger(
				user.id,
				c.req.valid("query"),
				{ id: user.id, role: user.role }
			);
			return c.json(body);
		}
	)
	.get(
		"/profit",
		describe({
			response: profitResponse,
			summary: "The caller's own profit by currency and group",
			tags: ["commerce"],
		}),
		requireUser,
		readLimit,
		validate("query", z.object({ range: z.enum(PROFIT_RANGES).default("7d") })),
		async (c) => {
			const body: ProfitReport = await profitReport(
				currentUser(c).id,
				c.req.valid("query").range
			);
			return c.json(body);
		}
	)
	/* ------------------------------ gift setting ----------------------------- */
	.get(
		"/gift-setting",
		describe({
			response: giftSettingResponse,
			summary: "Whether anyone may send the caller gift-only trade offers",
			tags: ["commerce"],
		}),
		requireUser,
		async (c) => {
			const body: GiftSetting = await getGiftSetting(currentUser(c).id);
			return c.json(body);
		}
	)
	.put(
		"/gift-setting",
		describe({
			response: giftSettingResponse,
			summary: "Let anyone send the caller gift-only trade offers, or not",
			tags: ["commerce"],
		}),
		requireUser,
		rateLimit({ key: "commerce.gift-setting", max: 20, windowMs: 60_000 }),
		idempotent({ required: false }),
		validate("json", giftSettingSchema),
		async (c) => {
			const body: GiftSetting = await setGiftSetting(
				currentUser(c).id,
				c.req.valid("json").openGifts
			);
			return c.json(body);
		}
	)
	.get(
		"/gift-setting/:userId",
		describe({
			response: giftAccessResponse,
			summary:
				"Whether a player takes gift-only trade offers from anyone, and if the caller needs their trade URL",
			tags: ["commerce"],
		}),
		requireUser,
		rateLimit({
			key: "commerce.gift-lookup",
			max: 60,
			store: "memory",
			windowMs: 60_000,
		}),
		validate("param", z.object({ userId: hubIdSchema })),
		async (c) => {
			const body: GiftAccess = await giftAccess(
				c.req.valid("param").userId,
				currentUser(c).id
			);
			return c.json(body);
		}
	)
	/* ------------------------------ metal orders ----------------------------- */
	.get(
		"/exchange/metal",
		describe({
			response: metalDeskResponse,
			summary: "Metal order rates and the caller's waiting order",
			tags: ["commerce"],
		}),
		requireUser,
		async (c) => {
			const body: MetalDesk = await metalDesk(currentUser(c).id);
			return c.json(body);
		}
	)
	.post(
		"/exchange/metal",
		describe({
			errors: [
				{ code: "TRADE_URL_REQUIRED", status: 400 },
				{ code: "METAL_ORDER_WAITING", status: 409 },
				{ code: "INVALID_PACKAGE", status: 400 },
			],
			response: metalOrderResultSchema.extend({ replayed: z.boolean() }),
			summary:
				"Record a metal order that waits for staff to confirm the Steam trade (no balance changes)",
			tags: ["commerce"],
		}),
		requireUser,
		purchaseLimit,
		idempotent(),
		validate("json", metalOrderRequestSchema),
		async (c) =>
			c.json(
				await createMetalOrder(
					currentUser(c).id,
					c.req.valid("json"),
					requestKey(c)
				)
			)
	)
	.post(
		"/exchange/metal/:id/cancel",
		describe({
			errors: [{ code: "NO_WAITING_ORDER", status: 404 }],
			response: metalOrderResultSchema,
			summary: "Cancel the caller's own waiting metal order",
			tags: ["commerce"],
		}),
		requireUser,
		purchaseLimit,
		idempotent(),
		validate("param", z.object({ id: hubIdSchema })),
		async (c) =>
			c.json(await cancelMetalOrder(currentUser(c).id, c.req.valid("param").id))
	);
