// Daily shop sales. Once a UTC day a few random shop items get a discount in
// `StoreItem.sale`, the field every price already reads: the website shop and
// cart, the in-game shop (its catalog `rev` follows `updatedAt`) and the 60%
// sell-back, which is capped at the price paid, so a deal cannot be sold back
// for a profit.
//
// `ShopDailySale` records the items of each day. A rotation takes a discount
// off again only while the item still carries exactly that discount, and only
// puts one on items that have none, so a sale staff set by hand is never
// touched; an item whose sale staff change while it is a deal leaves the picks
// (recordChange in ../inventory/staff-items/audit). The unique `day` and the
// transaction make a rotation happen once.
//
// Staff can pin or skip items per day (`ShopDailySalePlan`); the staff side is
// ./daily-sales-admin, the schedule jobs/shop-daily-sales.
import { randomInt } from "node:crypto";

import { shopCategoryOf } from "@hype/contracts/consumable-kinds";
import {
	DAILY_SALE_DEFAULTS,
	DAILY_SALE_LIMITS,
	type DailySaleSettings,
	type DailySales,
	dailySaleSettingsSchema,
} from "@hype/contracts/daily-sales";
import {
	DAILY_SALE_SETTINGS_KEY,
	ShopDailySaleModel,
	ShopDailySalePlanModel,
	ShopSaleSettingsModel,
	StoreItemModel,
	SupplyOfferModel,
} from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";

import { invalidateItemCaches } from "../inventory/staff-items/audit";
import { medalItemIds } from "../medals/locked";
import {
	dayBounds,
	dayKey,
	pickDailySales,
	type RandomInt,
} from "./daily-sales-pick";
import { isDuplicateKey } from "./errors";
import {
	isShopItem,
	NO_DEAL_FUNCTION,
	type StoreItemLean,
	saleRulesOf,
	serializeItem,
} from "./items";
import { inShopFilter, isInShopNow, saleStateOf } from "./sale-window";
import type { ClientSession, ObjectId } from "./types";

/** Items on sale in the last days are not picked again (staff may pin them). */
const NO_REPEAT_DAYS = 7;
const DAY_MS = 86_400_000;
/** No discount at all: 0, null or a missing field. */
const NOT_ON_SALE = { $not: { $gt: 0 } };
const NO_DEAL_QUALITY = "Titanium";

export interface PickRow {
	itemId: ObjectId;
	pinned?: boolean | null;
	sale: number;
}
export interface RotationRow {
	_id: ObjectId;
	day: string;
	endedAt: Date | null;
	picks: PickRow[];
	rolls: number;
}

/**
 * Why an item can never be a deal, or null: the shop sells it for credits
 * and it does not stand in for money. An item on sale already is not a deal
 * either, but that changes by the day (choosePicks).
 */
export function saleBlock(item: StoreItemLean | undefined): string | null {
	if (!item) {
		return "The item was deleted";
	}
	if (!isShopItem(item)) {
		return "The shop does not sell it";
	}
	if (saleStateOf(item) === "ended") {
		return "Its sale has ended";
	}
	if (NO_DEAL_FUNCTION.test(item.function ?? "")) {
		return "Gift cards, Titan+ passes, EXP packs and refund tickets are never deals";
	}
	if (item.quality === NO_DEAL_QUALITY) {
		return "Titanium items are not sold";
	}
	return null;
}

export interface RotationResult {
	/** Items that went on sale now. */
	applied: number;
	changed: boolean;
	day: string;
	/** Rotations whose discounts were taken off. */
	ended: number;
}

export interface RotateOptions {
	now?: Date;
	random?: RandomInt;
}

/* -------------------------------- settings -------------------------------- */

/** Saved settings, or the defaults when none (or unusable ones) are saved. */
export async function getDailySaleSettings(
	session?: ClientSession | null
): Promise<DailySaleSettings> {
	const row = await ShopSaleSettingsModel.findOne(
		{ key: DAILY_SALE_SETTINGS_KEY },
		null,
		{ session }
	).lean();
	if (!row) {
		return DAILY_SALE_DEFAULTS;
	}
	// Rows saved when deals could go deeper than the sell-back price allows.
	const { max } = DAILY_SALE_LIMITS.percent;
	const parsed = dailySaleSettingsSchema.safeParse({
		count: row.count,
		enabled: row.enabled,
		excludedQualities: row.excludedQualities,
		excludedTypes: row.excludedTypes,
		maxPercent: Math.min(row.maxPercent, max),
		minPercent: Math.min(row.minPercent, max),
	});
	return parsed.success ? parsed.data : DAILY_SALE_DEFAULTS;
}

/* -------------------------------- rotation -------------------------------- */

/** Take the discounts of a rotation off the items that still carry them. */
async function removeDiscounts(picks: PickRow[], session: ClientSession) {
	if (picks.length === 0) {
		return;
	}
	await StoreItemModel.bulkWrite(
		picks.map((pick) => ({
			updateOne: {
				filter: { _id: pick.itemId, sale: pick.sale },
				update: { $set: { sale: 0 } },
			},
		})),
		{ session }
	);
}

/**
 * Items that are a Supply Store daily deal now or later today: already
 * discounted there, so never a shop sale as well.
 */
async function supplyDealItems(
	now: Date,
	session: ClientSession
): Promise<ObjectId[]> {
	const offers = await SupplyOfferModel.find(
		{ endsAt: { $gt: now }, rotation: "deal" },
		{ "items.itemId": 1 },
		{ session }
	).lean<{ items: { itemId: ObjectId }[] }[]>();
	return offers.flatMap((offer) => offer.items.map((line) => line.itemId));
}

/** The items staff pinned and skipped for a day. */
async function planOf(day: string, session: ClientSession) {
	const plan = await ShopDailySalePlanModel.findOne({ day }, null, {
		session,
	}).lean<{ pins?: ObjectId[]; skips?: ObjectId[] }>();
	return {
		pins: (plan?.pins ?? []).map(String),
		skips: new Set((plan?.skips ?? []).map(String)),
	};
}

/** Items on sale on a day of the last week. */
async function recentItems(
	now: Date,
	session: ClientSession
): Promise<Set<string>> {
	const since = dayKey(new Date(now.getTime() - NO_REPEAT_DAYS * DAY_MS));
	const rows = await ShopDailySaleModel.find(
		{ day: { $gte: since } },
		{ picks: 1 },
		{ session }
	).lean<{ picks: PickRow[] }[]>();
	return new Set(rows.flatMap((r) => r.picks.map((p) => String(p.itemId))));
}

/**
 * The day's pins, then random picks among the shop items that are not on
 * sale (here or as a Supply Store deal), not skipped and not left out. Medals
 * and looks earned in a season are never picked, whatever their price.
 */
async function choosePicks(
	now: Date,
	settings: DailySaleSettings,
	random: RandomInt,
	session: ClientSession
): Promise<PickRow[]> {
	const plan = await planOf(dayKey(now), session);
	const recent = await recentItems(now, session);
	const items = await StoreItemModel.find(
		{
			...inShopFilter(now.getTime()),
			_id: {
				$nin: [
					...(await supplyDealItems(now, session)),
					...(await medalItemIds()),
				],
			},
			// A deal is a sale, and only credits have one (#233).
			price: { $gt: 0 },
			sale: NOT_ON_SALE,
		},
		"function name plusOnly price quality retiredAt saleEndsAt saleStartsAt shopLimit type",
		{ session }
	).lean<StoreItemLean[]>();
	const pinned = new Set(plan.pins);
	// Titan+ only, dated and limited items (#1811) are a deal only when pinned.
	const leftOut = (item: StoreItemLean) =>
		saleRulesOf(item) !== null ||
		(settings.excludedQualities as string[]).includes(item.quality ?? "") ||
		settings.excludedTypes.includes(shopCategoryOf(item.type));
	const candidates = items.filter((item) => {
		const id = String(item._id);
		return (
			saleBlock(item) === null &&
			!plan.skips.has(id) &&
			(pinned.has(id) || !leftOut(item))
		);
	});
	const byId = new Map(candidates.map((c) => [String(c._id), c._id]));
	const picks = pickDailySales(
		candidates.map((c) => ({
			id: String(c._id),
			quality: c.quality ?? "",
			type: shopCategoryOf(c.type),
		})),
		settings,
		random,
		{ pins: plan.pins, recent }
	);
	return picks.flatMap((pick) => {
		const itemId = byId.get(pick.id);
		return itemId
			? [{ itemId, pinned: pick.pinned, sale: pick.percent / 100 }]
			: [];
	});
}

/**
 * Write the discounts; returns the picks whose item took one. The read and
 * the writes share the transaction, so an item that is on sale by now keeps
 * its price and drops out of the picks.
 */
async function applyDiscounts(picks: PickRow[], session: ClientSession) {
	if (picks.length === 0) {
		return [];
	}
	const free = await StoreItemModel.find(
		{ _id: { $in: picks.map((pick) => pick.itemId) }, sale: NOT_ON_SALE },
		{ _id: 1 },
		{ session }
	).lean<{ _id: ObjectId }[]>();
	const freeIds = new Set(free.map((row) => String(row._id)));
	const applied = picks.filter((pick) => freeIds.has(String(pick.itemId)));
	if (applied.length > 0) {
		await StoreItemModel.bulkWrite(
			applied.map((pick) => ({
				updateOne: {
					filter: { _id: pick.itemId, sale: NOT_ON_SALE },
					update: { $set: { sale: pick.sale } },
				},
			})),
			{ session }
		);
	}
	return applied;
}

/**
 * Bring the items in line with `settings` for the day of `now`: end every
 * open rotation that is not today's (all of them when sales are off) and roll
 * today's when it has none. `reroll` replaces today's picks.
 */
export async function rotate(
	session: ClientSession,
	settings: DailySaleSettings,
	{ now, random, reroll }: Required<RotateOptions> & { reroll: boolean }
): Promise<RotationResult> {
	const today = dayKey(now);
	const open = await ShopDailySaleModel.find({ endedAt: null }, null, {
		session,
	}).lean<RotationRow[]>();
	// Today's open rotation stays while sales are on and no reroll is asked.
	const keepToday = settings.enabled && !reroll;
	const current = keepToday
		? (open.findLast((rotation) => rotation.day === today) ?? null)
		: null;
	const toEnd = open.filter(
		(rotation) => !(keepToday && rotation.day === today)
	);
	const ended = toEnd.length;
	if (ended > 0) {
		await removeDiscounts(
			toEnd.flatMap((rotation) => rotation.picks),
			session
		);
		await ShopDailySaleModel.updateMany(
			{ _id: { $in: toEnd.map((rotation) => rotation._id) } },
			{ $set: { endedAt: now } },
			{ session }
		);
	}
	if (!settings.enabled || current) {
		return { applied: 0, changed: ended > 0, day: today, ended };
	}
	const picks = await applyDiscounts(
		await choosePicks(now, settings, random, session),
		session
	);
	const existing = await ShopDailySaleModel.findOne({ day: today }, "_id", {
		session,
	}).lean<{ _id: ObjectId }>();
	if (existing) {
		await ShopDailySaleModel.updateOne(
			{ _id: existing._id },
			{ $inc: { rolls: 1 }, $set: { endedAt: null, picks } },
			{ session }
		);
	} else {
		await ShopDailySaleModel.create(
			[{ ...dayBounds(today), day: today, picks }],
			{ session }
		);
	}
	return { applied: picks.length, changed: true, day: today, ended };
}

/** Whether anything is left to do for `today` (two index lookups). */
async function needsRotation(today: string, enabled: boolean) {
	const [current, stale] = await Promise.all([
		ShopDailySaleModel.exists({ day: today, endedAt: null }),
		ShopDailySaleModel.exists(
			enabled ? { day: { $ne: today }, endedAt: null } : { endedAt: null }
		),
	]);
	return Boolean(stale) || (enabled && !current);
}

export const withDefaults = (
	options: RotateOptions
): Required<RotateOptions> => ({
	now: options.now ?? new Date(),
	random: options.random ?? randomInt,
});

/**
 * The scheduled job: roll today's sales when the day has none yet and end
 * yesterday's. Safe to call at any time and from every replica; a call with
 * nothing to do costs two index lookups.
 */
export async function ensureDailySales(
	options: RotateOptions = {}
): Promise<RotationResult> {
	const opts = withDefaults(options);
	const today = dayKey(opts.now);
	const settings = await getDailySaleSettings();
	if (!(await needsRotation(today, settings.enabled))) {
		return { applied: 0, changed: false, day: today, ended: 0 };
	}
	try {
		const result = await withTransaction((session) =>
			rotate(session, settings, { ...opts, reroll: false })
		);
		if (result.changed) {
			invalidateItemCaches();
		}
		return result;
	} catch (error) {
		// Another replica rolled the day at the same moment: its deals stand.
		if (isDuplicateKey(error)) {
			return { applied: 0, changed: false, day: today, ended: 0 };
		}
		throw error;
	}
}

/* ------------------------------- public read ------------------------------ */

/** The picks that are still shop items carrying their daily discount, best deal first. */
async function itemsOnSale(picks: PickRow[], now: Date) {
	if (!picks.length) {
		return [];
	}
	const items = await StoreItemModel.find({
		_id: { $in: picks.map((p) => p.itemId) },
	}).lean<StoreItemLean[]>();
	const pickOf = new Map(picks.map((p) => [String(p.itemId), p]));
	return items
		.filter(
			(i) =>
				isInShopNow(i, now.getTime()) &&
				i.sale === pickOf.get(String(i._id))?.sale
		)
		.map((i) => ({
			item: serializeItem(i),
			pinned: Boolean(pickOf.get(String(i._id))?.pinned),
		}))
		.sort(
			(a, b) =>
				b.item.sale - a.item.sale || a.item.name.localeCompare(b.item.name)
		);
}

/** Today's deals that run right now, with the staff pins marked. */
export async function currentDeals(now = new Date()) {
	const day = dayKey(now);
	const rotation = await ShopDailySaleModel.findOne(
		{ day, endedAt: null },
		{ picks: 1 }
	).lean<{ picks: PickRow[] }>();
	return {
		day,
		endsAt: dayBounds(day).endsAt.toISOString(),
		picks: await itemsOnSale(rotation?.picks ?? [], now),
	};
}

/** GET /shop/daily-sales: today's deals and when they end. */
export async function getDailySales(now = new Date()): Promise<DailySales> {
	const { day, endsAt, picks } = await currentDeals(now);
	return {
		day,
		endsAt,
		items: picks.map((pick) => pick.item),
		now: now.toISOString(),
	};
}
