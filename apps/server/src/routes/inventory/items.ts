// Inventory grid, inspect, item actions, chests, trading cards and the public
// catalog lookup (load_inventory_items.php, sell_item.php, use_chest.php, …).
import { CRAFT_BATCH_MAX, type InventoryPage } from "@hype/contracts/inventory";
import {
	chestReelSchema,
	craftBatchResultSchema,
	fragmentOpenSchema,
} from "@hype/contracts/inventory-schemas";
import { INVENTORY_ITEM_TYPES } from "@hype/contracts/inventory-types";
import { MAX_PAGE } from "@hype/contracts/pagination";
import { ProfileModel, StoreItemModel } from "@hype/db";
import { type Context, Hono } from "hono";
import { z } from "zod";

import {
	type AppEnv,
	currentProfile,
	currentUser,
	HttpError,
	notFound,
	objectId,
	type ProfileDoc,
	rateLimit,
	requireUser,
	validate,
} from "../../lib/http";
import { idempotent } from "../../lib/idempotency";
import { describe } from "../../lib/route-meta";
import { payChestOpens } from "../../services/arcade/play-reward";
import { fillRandomSlotsFromWebsite } from "../../services/game/items/rolls";
import { openFragmentOnSite } from "../../services/game/store/fragment-site";
import {
	applyItem,
	CARD_SERIES,
	chestReel,
	craftSet,
	deleteItem,
	INVENTORY_MODES,
	INVENTORY_ORDERS,
	InventoryError,
	inspectItem,
	inventorySummary,
	LOADOUT_PRESETS,
	LOADOUT_SLOTS,
	listCardSeries,
	listChests,
	listInventory,
	markCopiesSeen,
	nextChestIds,
	openChest,
	sellItem,
	setFavourite,
	setFavouriteForItem,
	slotIntoCollection,
	toItemDefView,
} from "../../services/inventory";
import { craftBatch } from "../../services/inventory/craft-batch";
import { refreshMedalItems } from "../../services/medals/items";
import { updatedResponse } from "../core/schemas";
import {
	findProfile,
	idParam,
	itemActionLimit,
	me,
	ownerView,
	visibleInventoryOwner,
} from "./shared";

/** Chests one `POST /chests/open` opens at most (the web sends batches). */
const CHESTS_PER_OPEN = 100;
/** One rate limit for single crafts and auto crafts: a batch is one request. */
const CRAFT_LIMIT = { key: "inventory.craft", max: 20, windowMs: 60_000 };
/** Largest page of `GET /chests` (the web asks for CHEST_PAGE_SIZE). */
const CHEST_LIST_MAX = 500;
/** Copies one `POST /items/seen` names at most; without ids it clears all. */
const SEEN_MAX = 200;

/** Who is looking, for the giver of a gift (#1053): masked like the item history. */
const viewerOf = (c: Context<AppEnv>) => {
	const user = c.get("user");
	return user ? { id: user.id, role: user.role } : null;
};

export const itemRoutes = new Hono<AppEnv>()
	/** Static metadata: categories, sort orders, modes, loadout slots, card series. */
	.get("/meta", (c) =>
		c.json({
			cardSeries: CARD_SERIES.map(({ id, title }) => ({ id, title })),
			categories: INVENTORY_ITEM_TYPES,
			loadoutPresets: LOADOUT_PRESETS,
			loadoutSlots: LOADOUT_SLOTS,
			modes: INVENTORY_MODES,
			orders: INVENTORY_ORDERS,
		})
	)

	/** inventory.php search form: resolve a user id / SteamID / username to a SteamID64. */
	.get(
		"/resolve",
		validate("query", z.object({ q: z.string().trim().min(1).max(64) })),
		async (c) => {
			const { q } = c.req.valid("query");
			const profile = q === "me" ? null : await findProfile(c, q);
			if (!profile) {
				throw notFound("This inventory does not exist.");
			}
			return c.json({ name: profile.name, steamId: profile.steamId });
		}
	)

	/** load_inventory_items.php — `user` = "me" | SteamID (any format) | legacy user id. */
	.get(
		"/users/:user/items",
		validate(
			"query",
			z.object({
				category: z.string().max(64).optional(),
				limit: z.coerce.number().int().min(1).max(500).default(200),
				mode: z.enum(INVENTORY_MODES).default("inspect"),
				order: z.coerce.number().int().min(1).max(8).default(1),
				page: z.coerce.number().int().min(1).max(10_000).default(1),
				quality: z.string().max(32).optional(),
				search: z.string().max(100).optional(),
				// Only what may be listed or traded.
				tradable: z.enum(["1"]).optional(),
				// Only the copies you have not looked at yet (#226).
				unseen: z.enum(["1"]).optional(),
			})
		),
		async (c) => {
			const { owner, profile } = await visibleInventoryOwner(
				c,
				c.req.param("user")
			);
			const query = c.req.valid("query");
			// Quick modes only apply to your own inventory.
			const mode = owner.isOwner ? query.mode : "inspect";
			// Medals as items (#769): the owner's first page grants the medals they
			// earned since the last look (throttled, bounded wait, never throws).
			if (owner.isOwner && query.page === 1) {
				await refreshMedalItems(profile.userId);
			}
			const [page, summary] = await Promise.all([
				listInventory(
					profile.userId,
					{
						...query,
						facets: query.page === 1,
						mode,
						tradable: query.tradable === "1",
						unseen: owner.isOwner && query.unseen === "1",
					},
					viewerOf(c)
				),
				inventorySummary(profile.userId),
			]);
			const body: InventoryPage = { ...page, mode, owner, summary };
			return c.json(body);
		}
	)

	/** load_inventory_item.php — inspect one item (owner gets action metadata). */
	.get("/items/:id", validate("param", idParam), async (c) => {
		const result = await inspectItem(c.req.valid("param").id, viewerOf(c));
		if (!result) {
			throw notFound("This item does not exist.");
		}
		const profile = await ProfileModel.findOne({
			userId: result.ownerId,
		}).lean<ProfileDoc>();
		if (!profile) {
			throw notFound("This item does not exist.");
		}
		const owner = ownerView(profile, c.get("profile"));
		if (owner.privateInventory && !owner.isOwner) {
			throw notFound("This item does not exist.");
		}
		return c.json({
			actions: owner.isOwner ? result.actions : null,
			item: result.item,
			owner,
			serial: result.item.serial,
		});
	})

	/** sell_item.php */
	.post(
		"/items/:id/sell",
		describe({ summary: "Sell an item back to the shop (60%)" }),
		requireUser,
		itemActionLimit,
		idempotent(),
		validate("param", idParam),
		async (c) => c.json(await sellItem(me(c), c.req.valid("param").id))
	)

	/** delete_item.php */
	.delete(
		"/items/:id",
		describe({ summary: "Permanently delete an item" }),
		requireUser,
		itemActionLimit,
		idempotent(),
		validate("param", idParam),
		async (c) => c.json(await deleteItem(me(c), c.req.valid("param").id))
	)

	/** favourite_item.php (one copy). Naturally idempotent (sets a flag). */
	.post(
		"/items/:id/favourite",
		requireUser,
		itemActionLimit,
		validate("param", idParam),
		validate("json", z.object({ favourite: z.boolean() })),
		async (c) => {
			const owner = me(c);
			const { favourite } = c.req.valid("json");
			const result = await setFavourite(
				owner,
				c.req.valid("param").id,
				favourite
			);
			await fillRandomSlotsFromWebsite(owner);
			return c.json(result);
		}
	)

	/** Speed favourite: every copy of an item definition. */
	.post(
		"/items/favourite",
		requireUser,
		itemActionLimit,
		validate("json", z.object({ favourite: z.boolean(), itemId: objectId })),
		async (c) => {
			const owner = me(c);
			const { favourite, itemId } = c.req.valid("json");
			const result = await setFavouriteForItem(owner, itemId, favourite);
			await fillRandomSlotsFromWebsite(owner);
			return c.json(result);
		}
	)

	/** Clear the "new" marker (#226): of the named copies, or of every copy. */
	.post(
		"/items/seen",
		describe({
			response: updatedResponse,
			summary: "Mark new items as seen",
		}),
		requireUser,
		itemActionLimit,
		validate(
			"json",
			z.object({ ids: z.array(objectId).min(1).max(SEEN_MAX).optional() })
		),
		async (c) => {
			const { ids } = c.req.valid("json");
			return c.json({ updated: await markCopiesSeen(me(c).userId, ids) });
		}
	)

	/** use_item.php */
	.post(
		"/items/:id/use",
		describe({ summary: "Use a consumable item" }),
		requireUser,
		itemActionLimit,
		idempotent(),
		validate("param", idParam),
		async (c) => c.json(await applyItem(me(c), c.req.valid("param").id))
	)

	/** slot_item.php — move into the collection book. */
	.post(
		"/items/:id/slot",
		describe({ summary: "Slot an item into the collection book" }),
		requireUser,
		itemActionLimit,
		idempotent(),
		validate("param", idParam),
		async (c) =>
			c.json(await slotIntoCollection(me(c), c.req.valid("param").id))
	)

	/** load_chests.php: one page of the caller's chests (all without `limit`). */
	.get(
		"/chests",
		requireUser,
		validate(
			"query",
			z.object({
				limit: z.coerce.number().int().min(1).max(CHEST_LIST_MAX).optional(),
				page: z.coerce.number().int().min(1).max(MAX_PAGE).default(1),
			})
		),
		async (c) => {
			const profile = currentProfile(c);
			return c.json(await listChests(profile.userId, c.req.valid("query")));
		}
	)

	/**
	 * Filler tiles for the rolling reel of one of the caller's chests (what it
	 * can contain, sampled like the chest draws). Read-only decoration: the
	 * result comes from POST /chests/open.
	 */
	.get(
		"/chests/:id/reel",
		describe({
			response: chestReelSchema,
			summary: "Items for the rolling reel of one of your chests",
		}),
		requireUser,
		rateLimit({ key: "inventory.chests.reel", max: 120, windowMs: 60_000 }),
		validate("param", idParam),
		async (c) => c.json(await chestReel(me(c), c.req.valid("param").id))
	)

	/** use_chest.php (bulk "Unbox N chests" in one request, opened sequentially). */
	.post(
		"/chests/open",
		describe({ summary: "Open one or more chests" }),
		requireUser,
		rateLimit({ key: "inventory.chests", max: 60, windowMs: 60_000 }),
		idempotent(),
		validate(
			"json",
			z.union([
				z.object({ ids: z.array(objectId).min(1).max(CHESTS_PER_OPEN) }),
				z.object({
					count: z.number().int().min(1).max(CHESTS_PER_OPEN),
					// One kind only: "open N of this chest" (#1077).
					itemId: objectId.optional(),
					skip: z.number().int().min(0).default(0),
				}),
			])
		),
		async (c) => {
			const owner = me(c);
			const body = c.req.valid("json");
			const ids =
				"ids" in body
					? [...new Set(body.ids)]
					: await nextChestIds(
							owner.userId,
							body.count,
							body.skip,
							body.itemId
						);
			if (ids.length === 0) {
				throw new HttpError(400, "NO_CHESTS", "You do not have any chests.");
			}
			const results: Awaited<ReturnType<typeof openChest>>[] = [];
			const errors: { id: string; code: string; message: string }[] = [];
			for (const id of ids) {
				try {
					// biome-ignore lint/performance/noAwaitInLoops: each chest is its own transaction, opened in order
					results.push(await openChest(owner, id));
				} catch (error) {
					if (!(error instanceof InventoryError)) {
						throw error;
					}
					errors.push({ code: error.code, id, message: error.message });
				}
			}
			const [first] = errors;
			if (results.length === 0 && first) {
				throw new HttpError(400, first.code, first.message, errors);
			}
			// Per-play XP for the chests that opened (#989), under the daily cap.
			const play = await payChestOpens(owner.userId, results.length);
			return c.json({ errors, play, results });
		}
	)

	/** Open a Supply Drop / Supply Chest Fragment: the in-game `store.use` roll (#922). */
	.post(
		"/fragments/open",
		describe({
			response: fragmentOpenSchema,
			summary: "Open a Supply Drop or Supply Chest Fragment",
		}),
		requireUser,
		rateLimit({ key: "inventory.fragments", max: 60, windowMs: 60_000 }),
		idempotent(),
		validate("json", z.object({ id: objectId })),
		async (c) =>
			c.json(
				await openFragmentOnSite(currentUser(c).id, c.req.valid("json").id)
			)
	)

	/** load_trading_cards.php */
	.get("/cards", requireUser, async (c) => {
		const profile = currentProfile(c);
		return c.json({ series: await listCardSeries(profile.userId) });
	})

	/** craft_set.php */
	.post(
		"/cards/craft",
		describe({ summary: "Craft a complete trading-card set" }),
		requireUser,
		rateLimit(CRAFT_LIMIT),
		idempotent(),
		validate("json", z.object({ series: z.number().int().min(1) })),
		async (c) => {
			const rewards = await craftSet(me(c), c.req.valid("json").series);
			return c.json({ rewards });
		}
	)
	/**
	 * POST /api/inventory/cards/craft-batch { series, count? } (#1223): as many
	 * sets as the cards allow (or `count`), at most CRAFT_BATCH_MAX, in one
	 * transaction. Shares the single craft's rate limit as one request.
	 */
	.post(
		"/cards/craft-batch",
		describe({
			response: craftBatchResultSchema,
			summary: `Auto craft: up to ${CRAFT_BATCH_MAX} trading-card sets at once`,
		}),
		requireUser,
		rateLimit(CRAFT_LIMIT),
		idempotent(),
		validate(
			"json",
			z.object({
				count: z.number().int().min(1).max(CRAFT_BATCH_MAX).optional(),
				series: z.number().int().min(1),
			})
		),
		async (c) => {
			const { count, series } = c.req.valid("json");
			return c.json(await craftBatch(me(c), series, count));
		}
	)

	/** reveal_item.php — public item definition. */
	.get("/catalog/:id", validate("param", idParam), async (c) => {
		const item = await StoreItemModel.findById(c.req.valid("param").id).lean();
		if (!item) {
			throw notFound("Item not found.");
		}
		return c.json({ item: toItemDefView(item) });
	});
