// Work package: casino
//
// Casino hub, lottery, break the safe, giveaways. Mounted at /api/casino.
// Business logic lives in ../services/casino/*; this file validates input,
// enforces auth / rate limits / idempotency and shapes responses. Domain
// errors (CasinoError extends DomainError) are rendered by the global onError.
import { isMinor } from "@hype/contracts/age";
import {
	casinoStakeGroupsSchema,
	casinoStakeItemsSchema,
	type GiveawayDetail,
	LOTTERY_BATCH_MAX,
	lotteryBatchResultSchema,
	SAFE_BATCH_MAX,
	safeBatchResultSchema,
} from "@hype/contracts/casino";
import { SAFE_OUTCOMES, WON_WHO } from "@hype/contracts/casino-history";
import { optionValues } from "@hype/contracts/list-options";
import { ITEM_IDS_MAX } from "@hype/contracts/market-limits";
import { GIVEAWAY_RULES, LOTTERY_RULES } from "@hype/db";
import { cursorQuerySchema } from "@hype/db/lib/pagination";
import { Hono } from "hono";
import { z } from "zod";
import { ageBracketOf } from "../lib/age-gate";
import {
	type AppContext,
	type AppEnv,
	cacheFor,
	currentUser,
	notFound,
	objectId,
	rateLimit,
	requireUser,
	validate,
} from "../lib/http";
import { idempotent } from "../lib/idempotency";
import { historySort, listFilter } from "../lib/list-options-query";
import { listSearchQ } from "../lib/list-search-query";
import { describe } from "../lib/route-meta";
import { arcadeOverview } from "../services/arcade/overview";
import { createGiveaway } from "../services/casino/giveaway";
import { joinGiveaway } from "../services/casino/giveaway-join";
import {
	giveawayDetail,
	giveawayEntries,
	giveawayStatuses,
	listActiveGiveaways,
	listEndedGiveaways,
} from "../services/casino/giveaway-reads";
import { giveawaysFor } from "../services/casino/giveaway-viewer";
import { casinoLeaderboard } from "../services/casino/hub";
import { buyRandomTickets } from "../services/casino/lottery-batch";
import { buyTickets, contributeItems } from "../services/casino/lottery-play";
import {
	currentLotteryView,
	lotteryHistory,
	myTickets,
	ticketStatus,
	verifyLottery,
} from "../services/casino/lottery-reads";
import { tryCode } from "../services/casino/safe";
import { tryBatch } from "../services/casino/safe-batch";
import {
	currentSafeView,
	listAttempts,
	safeHistory,
	verifySafe,
} from "../services/casino/safe-reads";
import { stakeableGroups, stakeablePage } from "../services/casino/stake-list";
import { guildPoolRoutes } from "./casino-guild-pool";
import { safeAdminRoutes } from "./casino-safe-admin";

const hashSchema = z.object({
	hash: z
		.string()
		.trim()
		.regex(/^[a-f0-9]{64}$/iu, "Invalid hash"),
});
const historySchema = cursorQuerySchema.extend({
	limit: z.coerce.number().int().min(1).max(50).default(15),
});
const idParam = z.object({ id: objectId });
/** Search and order of a round history (unknown values fall back). */
const roundHistorySchema = historySchema.extend({
	q: listSearchQ,
	sort: historySort,
});
const safeHistorySchema = roundHistorySchema.extend({
	outcome: listFilter(optionValues(SAFE_OUTCOMES)),
});
const lotteryHistorySchema = roundHistorySchema.extend({
	who: listFilter(optionValues(WON_WHO)),
});

/**
 * One rate limit for a single action and its batch (#1199, #1226): a batch is
 * one request.
 */
const SAFE_TRY_LIMIT = { key: "casino.safe.try", max: 120, windowMs: 60_000 };
const LOTTERY_BUY_LIMIT = {
	key: "casino.lottery.buy",
	max: 60,
	windowMs: 60_000,
};

const stakeSearch = z.object({ search: z.string().max(100).optional() });

const viewerOf = (c: AppContext) => {
	const u = c.get("user");
	return u ? { id: u.id, role: u.role } : null;
};
const actor = (c: AppContext) => {
	const u = currentUser(c);
	return { id: u.id, steamId: (u.steamId as string | undefined) ?? null };
};

export const casinoRoutes = new Hono<AppEnv>()
	/* ---------------------------------- hub ---------------------------------- */
	/** GET /api/casino/overview: what the arcade page's cards show live. */
	.get("/overview", async (c) => {
		const user = c.get("user");
		return c.json(
			await arcadeOverview(
				user && {
					id: user.id,
					minor: isMinor(ageBracketOf(user)),
				}
			)
		);
	})
	/** GET /api/casino/leaderboard — casino.php (top 25 by arcade wins), cached 60 s. */
	.get("/leaderboard", async (c) => {
		const items = await casinoLeaderboard();
		cacheFor(c, 60);
		return c.json({ items });
	})
	/** GET /api/casino/stake-items?search=&cursor=&limit=: the caller's inventory items a game can take (pickers), in pages. */
	.get(
		"/stake-items",
		describe({
			response: casinoStakeItemsSchema,
			summary: "Inventory items for the lottery pot or a giveaway",
		}),
		requireUser,
		validate("query", cursorQuerySchema.extend(stakeSearch.shape)),
		async (c) =>
			c.json(await stakeablePage(currentUser(c).id, c.req.valid("query")))
	)
	/** GET /api/casino/stake-items/all?search=: every match as ids per item ("Select all"). */
	.get(
		"/stake-items/all",
		describe({
			response: casinoStakeGroupsSchema,
			summary: "All inventory items that match, for picking them at once",
		}),
		requireUser,
		validate("query", stakeSearch),
		async (c) =>
			c.json(
				await stakeableGroups(currentUser(c).id, c.req.valid("query").search)
			)
	)

	/* ----------------------------- break the safe ---------------------------- */
	/** GET /api/casino/safe — current safe, previous result, tried codes, my lucky coins. */
	.get("/safe", async (c) => {
		const view = await currentSafeView(viewerOf(c));
		return c.json({
			...view,
			luckycoins: c.get("profile")?.luckycoins ?? null,
		});
	})
	/** GET /api/casino/safe/attempts?safeId=&after=&limit= — attempts feed (poll with `after`). */
	.get(
		"/safe/attempts",
		validate(
			"query",
			z.object({
				after: objectId.optional(),
				limit: z.coerce.number().int().min(1).max(100).default(30),
				safeId: objectId,
			})
		),
		async (c) => {
			const { safeId, after, limit } = c.req.valid("query");
			return c.json({ items: await listAttempts(safeId, { after, limit }) });
		}
	)
	/** POST /api/casino/safe/try { code, safeId? } — costs 5 lucky coins. */
	.post(
		"/safe/try",
		describe({ summary: "Try a Break the Safe code (5 lucky coins)" }),
		requireUser,
		rateLimit(SAFE_TRY_LIMIT),
		idempotent(),
		validate(
			"json",
			z.object({
				code: z.number().int().min(0).max(9999),
				safeId: objectId.optional(),
			})
		),
		async (c) => {
			const { code, safeId } = c.req.valid("json");
			return c.json(await tryCode(actor(c), code, safeId));
		}
	)
	/**
	 * POST /api/casino/safe/try-batch { count | codes, safeId? }: up to
	 * SAFE_BATCH_MAX codes in one transaction, 5 lucky coins each; stops at the
	 * first winning code. Shares the single try's rate limit as one request.
	 */
	.post(
		"/safe/try-batch",
		describe({
			response: safeBatchResultSchema,
			summary: `Try up to ${SAFE_BATCH_MAX} Break the Safe codes at once (5 lucky coins each)`,
		}),
		requireUser,
		rateLimit(SAFE_TRY_LIMIT),
		idempotent(),
		validate(
			"json",
			z.object({
				codes: z
					.array(z.number().int().min(0).max(9999))
					.min(1)
					.max(SAFE_BATCH_MAX)
					.optional(),
				count: z.number().int().min(1).max(SAFE_BATCH_MAX).optional(),
				safeId: objectId.optional(),
			})
		),
		async (c) => {
			const { codes, count, safeId } = c.req.valid("json");
			return c.json(await tryBatch(actor(c), { codes, count }, safeId));
		}
	)
	/**
	 * GET /api/casino/safe/history?cursor=&limit=&q=&sort=&outcome=: ended
	 * safes with revealed seeds (CursorPage; `total` while searching).
	 */
	.get("/safe/history", validate("query", safeHistorySchema), async (c) =>
		c.json(await safeHistory(c.req.valid("query")))
	)
	/** GET /api/casino/safe/verify?hash= — provably-fair verification. */
	.get("/safe/verify", validate("query", hashSchema), async (c) =>
		c.json(await verifySafe(c.req.valid("query").hash))
	)

	/* -------------------------------- lottery -------------------------------- */
	/** GET /api/casino/lottery — open lottery, items, chance, ticket grid. */
	.get("/lottery", async (c) => {
		const view = await currentLotteryView(viewerOf(c));
		return c.json({
			...view,
			luckycoins: c.get("profile")?.luckycoins ?? null,
		});
	})
	/**
	 * GET /api/casino/lottery/history?cursor=&limit=&q=&sort=&who=: drawn
	 * lotteries (CursorPage; `total` while searching; who=won needs sign-in).
	 */
	.get("/lottery/history", validate("query", lotteryHistorySchema), async (c) =>
		c.json(await lotteryHistory(c.req.valid("query"), viewerOf(c)))
	)
	/** GET /api/casino/lottery/verify?hash= */
	.get("/lottery/verify", validate("query", hashSchema), async (c) =>
		c.json(await verifyLottery(c.req.valid("query").hash, viewerOf(c)))
	)
	/** GET /api/casino/lottery/:id/tickets?from=&to= — taken numbers in a range (poll). */
	.get(
		"/lottery/:id/tickets",
		validate("param", idParam),
		validate(
			"query",
			z
				.object({
					from: z.coerce.number().int().min(1),
					to: z.coerce.number().int().min(1),
				})
				.refine((v) => v.to >= v.from && v.to - v.from < 5000, {
					message: "Range too large",
				})
		),
		async (c) => {
			const { id } = c.req.valid("param");
			const { from, to } = c.req.valid("query");
			return c.json({
				items: await ticketStatus(id, from, to, viewerOf(c)?.id),
			});
		}
	)
	/** GET /api/casino/lottery/:id/mine — my ticket numbers. */
	.get(
		"/lottery/:id/mine",
		requireUser,
		validate("param", idParam),
		async (c) =>
			c.json({
				items: await myTickets(c.req.valid("param").id, currentUser(c).id),
			})
	)
	/** POST /api/casino/lottery/:id/tickets { start, amount } — 1 lucky coin per ticket. */
	.post(
		"/lottery/:id/tickets",
		describe({ summary: "Buy lottery tickets with lucky coins" }),
		requireUser,
		rateLimit(LOTTERY_BUY_LIMIT),
		idempotent(),
		validate("param", idParam),
		validate(
			"json",
			z.object({
				amount: z.number().int().min(1).max(LOTTERY_RULES.maxBatch),
				start: z.number().int().min(0).max(LOTTERY_RULES.maxTicket),
			})
		),
		async (c) => {
			const { id } = c.req.valid("param");
			const { start, amount } = c.req.valid("json");
			return c.json(
				await buyTickets(actor(c), { amount, lotteryId: id, start })
			);
		}
	)
	/**
	 * POST /api/casino/lottery/:id/tickets/random { count } (#1226): up to
	 * LOTTERY_BATCH_MAX random free tickets in one transaction, 1 lucky coin
	 * each; buys what the coins pay for. Shares the ticket rate limit as one
	 * request.
	 */
	.post(
		"/lottery/:id/tickets/random",
		describe({
			response: lotteryBatchResultSchema,
			summary: `Auto buy: up to ${LOTTERY_BATCH_MAX} random lottery tickets at once (1 lucky coin each)`,
		}),
		requireUser,
		rateLimit(LOTTERY_BUY_LIMIT),
		idempotent(),
		validate("param", idParam),
		validate(
			"json",
			z.object({ count: z.number().int().min(1).max(LOTTERY_BATCH_MAX) })
		),
		async (c) =>
			c.json(
				await buyRandomTickets(actor(c), {
					count: c.req.valid("json").count,
					lotteryId: c.req.valid("param").id,
				})
			)
	)
	/** POST /api/casino/lottery/:id/contribute { itemIds }: pool inventory items. */
	.post(
		"/lottery/:id/contribute",
		describe({ summary: "Contribute inventory items to the lottery pot" }),
		requireUser,
		rateLimit({ key: "casino.lottery.contribute", max: 20, windowMs: 60_000 }),
		idempotent(),
		validate("param", idParam),
		validate(
			"json",
			z.object({
				// More than LOTTERY_RULES.maxItems is refused by the service, with a
				// message that names the limit.
				itemIds: z.array(objectId).min(1).max(ITEM_IDS_MAX),
			})
		),
		async (c) => {
			const { id } = c.req.valid("param");
			const { itemIds } = c.req.valid("json");
			return c.json(
				await contributeItems(actor(c), { itemIds, lotteryId: id })
			);
		}
	)

	/* ------------------------------- giveaways ------------------------------- */
	/** GET /api/casino/giveaways/options — allowed lengths / limits for the create form. */
	.get("/giveaways/options", (c) => {
		cacheFor(c, 3600);
		return c.json(GIVEAWAY_RULES);
	})
	/** GET /api/casino/giveaways?after=<number> — active giveaways (poll with `after`). */
	.get(
		"/giveaways",
		validate(
			"query",
			z.object({ after: z.coerce.number().int().min(0).optional() })
		),
		async (c) => {
			const { after } = c.req.valid("query");
			const viewer = viewerOf(c);
			const rows = await listActiveGiveaways({ afterNumber: after, viewer });
			return c.json({ items: await giveawaysFor(rows, viewer) });
		}
	)
	/** GET /api/casino/giveaways/ended?cursor=&limit= — history, 15 per page (CursorPage). */
	.get("/giveaways/ended", validate("query", historySchema), async (c) =>
		c.json(
			await listEndedGiveaways({ ...c.req.valid("query"), viewer: viewerOf(c) })
		)
	)
	/** GET /api/casino/giveaways/status?ids=a,b — status / end time / entries. */
	.get(
		"/giveaways/status",
		validate(
			"query",
			z.object({
				ids: z
					.string()
					.max(2600)
					.transform((s) => s.split(",").filter(Boolean))
					.pipe(z.array(objectId).max(100)),
			})
		),
		async (c) =>
			c.json({
				items: await giveawayStatuses(c.req.valid("query").ids, viewerOf(c)),
			})
	)
	/** POST /api/casino/giveaways: host a giveaway with inventory items. */
	.post(
		"/giveaways",
		describe({ status: 201, summary: "Host a giveaway with inventory items" }),
		requireUser,
		rateLimit({ key: "casino.giveaway.create", max: 10, windowMs: 60_000 }),
		idempotent(),
		validate(
			"json",
			z.object({
				// The count (none, or above GIVEAWAY_RULES.maxItems) is checked by
				// createGiveaway, which names the limit; the body limit bounds it here.
				itemIds: z.array(objectId),
				durationSec: z.number().int().positive(),
				// True: only members of the host's guild see and enter it (#6337).
				guildOnly: z.boolean().default(false),
				// True: the items are from the prize pool of the guild (#6339).
				fromPool: z.boolean().default(false),
				maxEntries: z.number().int().min(0).max(GIVEAWAY_RULES.maxEntries),
				message: z.string().max(GIVEAWAY_RULES.maxMessage).default(""),
				title: z.string().trim().min(1).max(GIVEAWAY_RULES.maxTitle),
			})
		),
		async (c) =>
			c.json(await createGiveaway(actor(c), c.req.valid("json")), 201)
	)
	/** GET /api/casino/giveaways/:id — detail (ObjectId or giveaway number). */
	.get(
		"/giveaways/:id",
		validate(
			"param",
			z.object({ id: z.union([objectId, z.string().regex(/^\d{1,9}$/u)]) })
		),
		async (c) => {
			const detail = await giveawayDetail(c.req.valid("param").id, viewerOf(c));
			if (!detail) {
				throw notFound("Giveaway not found");
			}
			return c.json(detail satisfies GiveawayDetail);
		}
	)
	/** GET /api/casino/giveaways/:id/entries */
	.get("/giveaways/:id/entries", validate("param", idParam), async (c) => {
		const items = await giveawayEntries(c.req.valid("param").id, viewerOf(c));
		if (!items) {
			throw notFound("Giveaway not found");
		}
		return c.json({ items });
	})
	/** POST /api/casino/giveaways/:id/join */
	.post(
		"/giveaways/:id/join",
		describe({ summary: "Enter a giveaway" }),
		requireUser,
		rateLimit({ key: "casino.giveaway.join", max: 30, windowMs: 60_000 }),
		idempotent(),
		validate("param", idParam),
		async (c) => c.json(await joinGiveaway(actor(c), c.req.valid("param").id))
	)
	.route("/guild-pool", guildPoolRoutes)
	.route("/admin/safe", safeAdminRoutes);
