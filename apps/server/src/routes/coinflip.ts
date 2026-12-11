// Work package: coinflip — coinflips + super jackpot (provably fair).
// Mounted at /api/coinflip. Legacy → route mapping is documented per handler.
// Domain errors (CoinflipError extends DomainError) are rendered by the
// global onError; every spend route is idempotent (Idempotency-Key header).

import type { QuoteResult, StakeItemOption } from "@hype/contracts/coinflip";
import {
	createCoinflipSchema,
	jackpotDepositSchema,
	joinCoinflipSchema,
	quoteResultSchema,
	quoteStakeItemsSchema,
	stakeItemsSchema,
} from "@hype/contracts/coinflip";
import { itemImageUrl } from "@hype/contracts/items";
import { cursorQuerySchema } from "@hype/db/lib/pagination";
import { Hono } from "hono";
import { z } from "zod";
import type { AppContext, AppEnv } from "../lib/http";
import {
	cacheFor,
	currentProfile,
	currentUser,
	notFound,
	objectId,
	rateLimit,
	requireUser,
	validate,
} from "../lib/http";
import { idempotent } from "../lib/idempotency";
import { describe } from "../lib/route-meta";
import {
	getCoinflip,
	getHistory,
	getLatestNumber,
	getLobby,
	getOpenSince,
	getStatuses,
	verifyCoinflip,
} from "../services/coinflip/coinflip-queries";
import type { Actor } from "../services/coinflip/coinflips";
import {
	cancelCoinflip,
	createCoinflip,
	joinCoinflip,
} from "../services/coinflip/coinflips";
import { listStakeItems, quoteStakeItems } from "../services/coinflip/escrow";
import { depositToJackpot } from "../services/coinflip/jackpot";
import {
	getCurrentRound,
	getJackpotHistory,
	getRoundResult,
	getRoundUpdates,
	verifyJackpot,
} from "../services/coinflip/jackpot-queries";

const numberParam = z.object({ number: z.coerce.number().int().positive() });
const roundParam = z.object({ round: z.coerce.number().int().positive() });
const hashQuery = z.object({
	hash: z
		.string()
		.trim()
		.regex(/^[a-f0-9]{64}$/iu, "Invalid hash")
		.transform((h) => h.toLowerCase()),
});
const historyQuery = cursorQuerySchema.extend({
	limit: z.coerce.number().int().min(1).max(50).default(20),
});

function actorOf(c: AppContext): Actor {
	const user = currentUser(c);
	const profile = currentProfile(c);
	return {
		name: profile.name || user.name,
		steamId: profile.steamId,
		userId: user.id,
	};
}

const viewerId = (c: AppContext): string | null => c.get("user")?.id ?? null;

const spendLimit = (key: string) =>
	rateLimit({ key, max: 20, windowMs: 60_000 });

export const coinflipRoutes = new Hono<AppEnv>()
	/* ------------------------------- stake items ----------------------------- */
	/**
	 * GET /stake-items?search=&for=coinflip|jackpot: the viewer's inventory
	 * items a game can take (legacy load_inventory_items_for_coinflip /
	 * _join_coinflip / _superjackpot). `id` is the inventory row. Jackpot only
	 * lists items with a price above 0.
	 */
	.get(
		"/stake-items",
		describe({
			response: stakeItemsSchema,
			summary: "Inventory items for a coinflip or the Super Jackpot",
		}),
		requireUser,
		validate(
			"query",
			z.object({
				for: z.enum(["coinflip", "jackpot"]).default("coinflip"),
				search: z.string().trim().max(100).optional(),
			})
		),
		async (c) => {
			const user = currentUser(c);
			const q = c.req.valid("query");
			const items = await listStakeItems(user.id, {
				minPrice: q.for === "jackpot" ? 1 : 0,
				search: q.search,
			});
			return c.json({
				items: items.map(
					(i): StakeItemOption => ({
						description: i.description,
						id: String(i.id),
						// Resolved `/assets/...` form, like /api/casino/stake-items.
						image: itemImageUrl(i.image),
						name: i.name,
						price: i.price,
						quality: i.quality,
					})
				),
			});
		}
	)
	/**
	 * POST /stake-items/quote { ids } -> { available, total } (legacy
	 * update_new_coinflip_total; read-only). Prices only the given inventory
	 * rows the viewer still owns; `available` lists them.
	 */
	.post(
		"/stake-items/quote",
		describe({
			response: quoteResultSchema,
			summary: "Value of the picked inventory items",
		}),
		requireUser,
		validate("json", quoteStakeItemsSchema),
		async (c) => {
			const user = currentUser(c);
			const { ids } = c.req.valid("json");
			const { items, total } = await quoteStakeItems(user.id, ids);
			const result: QuoteResult = {
				available: items.map((i) => String(i.id)),
				total,
			};
			return c.json(result);
		}
	)

	/* -------------------------------- coinflips ------------------------------ */
	/** GET /coinflips — lobby: open flips + 5 most recent closed (legacy load_coinflips.php). */
	.get("/coinflips", async (c) => c.json(await getLobby()))
	/** GET /coinflips/new?after=N — open flips newer than N (legacy load_new_coinflips.php). */
	.get(
		"/coinflips/new",
		validate(
			"query",
			z.object({ after: z.coerce.number().int().min(0).default(0) })
		),
		async (c) => c.json(await getOpenSince(c.req.valid("query").after))
	)
	/** GET /coinflips/latest → { latest } (legacy get_latest_coinflipid.php). */
	.get("/coinflips/latest", async (c) =>
		c.json({ latest: await getLatestNumber() })
	)
	/** GET /coinflips/status?ids=1,2,3 (legacy get_coinflip_status.php). */
	.get(
		"/coinflips/status",
		validate(
			"query",
			z.object({
				ids: z
					.string()
					.max(2000)
					.transform((s) =>
						s
							.split(",")
							.map((x) => Number.parseInt(x, 10))
							.filter((n) => Number.isSafeInteger(n) && n > 0)
							.slice(0, 200)
					),
			})
		),
		async (c) => c.json({ items: await getStatuses(c.req.valid("query").ids) })
	)
	/** GET /coinflips/history?cursor=&limit= → CursorPage (legacy load_coinflips_history.php). */
	.get("/coinflips/history", validate("query", historyQuery), async (c) => {
		const { cursor, limit } = c.req.valid("query");
		return c.json(await getHistory(cursor, limit));
	})
	/** GET /coinflips/fair?hash= (legacy load_coinflips_fair.php). Ended flips never change. */
	.get("/coinflips/fair", validate("query", hashQuery), async (c) => {
		const result = await verifyCoinflip(c.req.valid("query").hash);
		if (!result) {
			throw notFound("The round has either not yet ended or does not exist.");
		}
		cacheFor(c, 300);
		return c.json(result);
	})
	/** GET /coinflips/:number (legacy view_coinflip.php). */
	.get("/coinflips/:number", validate("param", numberParam), async (c) => {
		const cf = await getCoinflip(c.req.valid("param").number);
		if (!cf) {
			throw notFound("Coinflip lobby not found.");
		}
		return c.json(cf);
	})
	/** POST /coinflips { side: 1|2, items: inventory row ids } (legacy new_coinflip.php). */
	.post(
		"/coinflips",
		describe({ status: 201, summary: "Create a coinflip" }),
		requireUser,
		spendLimit("coinflip.create"),
		idempotent(),
		validate("json", createCoinflipSchema),
		async (c) => {
			const { items, side } = c.req.valid("json");
			return c.json(await createCoinflip(actorOf(c), side, items), 201);
		}
	)
	/** POST /coinflips/:number/join { items } (legacy join_coinflip.php). */
	.post(
		"/coinflips/:number/join",
		describe({ summary: "Join a coinflip" }),
		requireUser,
		spendLimit("coinflip.join"),
		idempotent(),
		validate("param", numberParam),
		validate("json", joinCoinflipSchema),
		async (c) => {
			const { number } = c.req.valid("param");
			const { items } = c.req.valid("json");
			return c.json(await joinCoinflip(actorOf(c), number, items));
		}
	)
	/** POST /coinflips/:number/cancel — host only, while nobody joined (new). */
	.post(
		"/coinflips/:number/cancel",
		describe({ summary: "Cancel your unjoined coinflip" }),
		requireUser,
		spendLimit("coinflip.cancel"),
		idempotent(),
		validate("param", numberParam),
		async (c) =>
			c.json(await cancelCoinflip(actorOf(c), c.req.valid("param").number))
	)

	/* ------------------------------ super jackpot ---------------------------- */
	/** GET /jackpot/current (legacy load_superjackpot.php). */
	.get("/jackpot/current", async (c) =>
		c.json(await getCurrentRound(viewerId(c)))
	)
	/** GET /jackpot/history?cursor=&limit= → CursorPage (legacy load_superjackpot_history.php). */
	.get("/jackpot/history", validate("query", historyQuery), async (c) => {
		const { cursor, limit } = c.req.valid("query");
		return c.json(await getJackpotHistory(cursor, limit));
	})
	/** GET /jackpot/fair?hash= (legacy load_superjackpot_fair.php). Ended rounds never change. */
	.get("/jackpot/fair", validate("query", hashQuery), async (c) => {
		const result = await verifyJackpot(c.req.valid("query").hash);
		if (!result) {
			throw notFound("The round has either not yet ended or does not exist.");
		}
		cacheFor(c, 300);
		return c.json(result);
	})
	/** GET /jackpot/rounds/:round?after=<itemId> (legacy load_new_superjackpot_items.php + get_latest_superjackpot_itemid.php). */
	.get(
		"/jackpot/rounds/:round",
		validate("param", roundParam),
		validate("query", z.object({ after: objectId.optional() })),
		async (c) => {
			const result = await getRoundUpdates(
				c.req.valid("param").round,
				c.req.valid("query").after,
				viewerId(c)
			);
			if (!result) {
				throw notFound("Round not found.");
			}
			return c.json(result);
		}
	)
	/** GET /jackpot/rounds/:round/result (legacy find_superjackpot_winner.php). */
	.get(
		"/jackpot/rounds/:round/result",
		validate("param", roundParam),
		async (c) => {
			const result = await getRoundResult(
				c.req.valid("param").round,
				viewerId(c)
			);
			if (!result) {
				throw notFound("Round not found.");
			}
			return c.json(result);
		}
	)
	/** POST /jackpot/rounds/:round/deposit { items } (legacy deposit_items.php). */
	.post(
		"/jackpot/rounds/:round/deposit",
		describe({ status: 201, summary: "Deposit items into the Super Jackpot" }),
		requireUser,
		spendLimit("jackpot.deposit"),
		idempotent(),
		validate("param", roundParam),
		validate("json", jackpotDepositSchema),
		async (c) => {
			const { round } = c.req.valid("param");
			const { items } = c.req.valid("json");
			return c.json(await depositToJackpot(actorOf(c), round, items), 201);
		}
	);
