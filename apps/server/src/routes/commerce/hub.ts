// Exchange dashboard ("hub") routes, mounted at /api/commerce:
//
// GET  /wallets                     balances, 24 hour change, 30 day line
// GET  /ledger?currency&kind&from&to&cursor&limit   the caller's own history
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
import { isoDateTimeSchema } from "@hype/contracts/dates";
import type { GiftSetting, MetalDesk } from "@hype/contracts/exchange-hub";
import {
	giftSettingSchema,
	hubIdSchema,
	metalOrderRequestSchema,
} from "@hype/contracts/exchange-hub";
import type {
	LedgerItem,
	ProfitReport,
	WalletsOverview,
} from "@hype/contracts/ledger";
import {
	LEDGER_GROUPS,
	PROFIT_RANGES,
	WALLET_CURRENCIES,
} from "@hype/contracts/ledger";
import type { CursorPage } from "@hype/contracts/pagination";
import { cursorQuerySchema } from "@hype/db/lib/pagination";
import { Hono } from "hono";
import { z } from "zod";
import type { AppEnv } from "../../lib/http";
import { currentUser, rateLimit, requireUser, validate } from "../../lib/http";
import { idempotent } from "../../lib/idempotency";
import { describe } from "../../lib/route-meta";
import { listLedger, walletsOverview } from "../../services/commerce/ledger";
import {
	cancelMetalOrder,
	createMetalOrder,
	metalDesk,
} from "../../services/commerce/metal-orders";
import { profitReport } from "../../services/commerce/profit";
import {
	acceptsOpenGifts,
	getGiftSetting,
	setGiftSetting,
} from "../../services/market/gift-partner";
import { purchaseLimit, requestKey } from "./common";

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

const ledgerResponse = z.object({
	items: z.array(
		z.object({
			balanceAfter: z.number(),
			createdAt: z.string(),
			currency,
			delta: z.number(),
			group,
			id: z.string(),
			reason: z.string(),
			text: z.string(),
		})
	),
	nextCursor: z.string().nullable(),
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
	tradeUrl: z.string(),
	ttlHours: z.number().int(),
});

/** History pages and the CSV download (pages of 100) share this limit. */
const readLimit = rateLimit({
	key: "commerce.ledger",
	max: 120,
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
			summary: "The caller's own wallet history, newest first",
			tags: ["commerce"],
		}),
		requireUser,
		readLimit,
		validate(
			"query",
			cursorQuerySchema.extend({
				currency: currency.optional(),
				from: isoDateTimeSchema.optional(),
				kind: group.optional(),
				to: isoDateTimeSchema.optional(),
			})
		),
		async (c) => {
			const body: CursorPage<LedgerItem> = await listLedger(
				currentUser(c).id,
				c.req.valid("query")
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
			response: giftSettingResponse,
			summary: "Whether a player takes gift-only trade offers from anyone",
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
			const body: GiftSetting = await acceptsOpenGifts(
				c.req.valid("param").userId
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
