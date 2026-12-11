// Daily shop sales. Once a UTC day a few random shop items get a discount in
// `StoreItem.sale`, the field every price already reads: the website shop and
// cart, the in-game shop (its catalog `rev` follows `updatedAt`) and the 60%
// sell-back, which is capped at the price paid, so a deal cannot be sold back
// for a profit.
//
// `ShopDailySale` records the items of each day. A rotation takes a discount
// off again only while the item still carries exactly that discount, and only
// puts one on items that have none, so a sale staff set by hand is never
// touched. The unique `day` and the transaction make a rotation happen once.
import { randomInt } from "node:crypto";
import type { DailySaleSettings } from "@hype/contracts/daily-sales";
import {
	DAILY_SALE_DEFAULTS,
	dailySaleSettingsSchema,
} from "@hype/contracts/daily-sales";
import {
	DAILY_SALE_SETTINGS_KEY,
	ShopDailySaleModel,
	ShopSaleSettingsModel,
	StoreItemModel,
} from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";
import type { StaffActor } from "../admin/logs";
import { logStaffAction } from "../admin/logs";
import { invalidateStoreCatalog } from "../inventory/catalog-cache";
import { SHOP_CATEGORIES } from "./constants";
import type { RandomInt } from "./daily-sales-pick";
import { dayBounds, dayKey, pickDailySales } from "./daily-sales-pick";
import { CommerceError } from "./errors";
import type { StoreItemLean } from "./items";
import {
	cleanItemName,
	isShopItem,
	serializeItem,
	shopCatalogFilter,
} from "./items";
import type { ClientSession, ObjectId } from "./types";

/** Items on sale in the last days are picked again only when nothing else is left. */
const NO_REPEAT_DAYS = 7;
const HISTORY_DAYS = 7;
const DAY_MS = 86_400_000;
/** No discount at all: 0, null or a missing field. */
const NOT_ON_SALE = { $not: { $gt: 0 } };

/** Shop categories staff can leave out of the daily sales. */
export const DAILY_SALE_CATEGORIES = SHOP_CATEGORIES.filter((c) => c !== "Any");

interface PickRow {
	itemId: ObjectId;
	sale: number;
}
interface RotationRow {
	_id: ObjectId;
	day: string;
	endedAt: Date | null;
	picks: PickRow[];
	rolls: number;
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
	const parsed = dailySaleSettingsSchema.safeParse({
		count: row.count,
		enabled: row.enabled,
		excludedQualities: row.excludedQualities,
		excludedTypes: row.excludedTypes,
		maxPercent: row.maxPercent,
		minPercent: row.minPercent,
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

/** Random picks among the shop items that are not on sale and not left out. */
async function choosePicks(
	now: Date,
	settings: DailySaleSettings,
	random: RandomInt,
	session: ClientSession
): Promise<PickRow[]> {
	const filter: Record<string, unknown> = {
		...shopCatalogFilter,
		sale: NOT_ON_SALE,
	};
	if (settings.excludedQualities.length) {
		filter.quality = { $nin: settings.excludedQualities };
	}
	if (settings.excludedTypes.length) {
		filter.type = { $nin: settings.excludedTypes };
	}
	const [candidates, recentRows] = await Promise.all([
		StoreItemModel.find(filter, { type: 1 }, { session }).lean<
			{ _id: ObjectId; type?: string | null }[]
		>(),
		ShopDailySaleModel.find(
			{
				day: {
					$gte: dayKey(new Date(now.getTime() - NO_REPEAT_DAYS * DAY_MS)),
				},
			},
			{ picks: 1 },
			{ session }
		).lean<{ picks: PickRow[] }[]>(),
	]);
	const recent = new Set(
		recentRows.flatMap((r) => r.picks.map((p) => String(p.itemId)))
	);
	const byId = new Map(candidates.map((c) => [String(c._id), c._id]));
	const picks = pickDailySales(
		candidates.map((c) => ({ id: String(c._id), type: c.type ?? "" })),
		settings,
		random,
		recent
	);
	return picks.flatMap((pick) => {
		const itemId = byId.get(pick.id);
		return itemId ? [{ itemId, sale: pick.percent / 100 }] : [];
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
async function rotate(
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
			{
				session,
			}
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

const withDefaults = (options: RotateOptions): Required<RotateOptions> => ({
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
	const result = await withTransaction((session) =>
		rotate(session, settings, { ...opts, reroll: false })
	);
	if (result.changed) {
		invalidateStoreCatalog();
	}
	return result;
}

/* ------------------------------- public read ------------------------------ */

type NamedPick = ReturnType<typeof serializeItem>;

/** The picks that are still shop items carrying their daily discount, best deal first. */
async function itemsOnSale(picks: PickRow[]): Promise<NamedPick[]> {
	if (!picks.length) {
		return [];
	}
	const items = await StoreItemModel.find({
		_id: { $in: picks.map((p) => p.itemId) },
	}).lean<StoreItemLean[]>();
	const saleOf = new Map(picks.map((p) => [String(p.itemId), p.sale]));
	return items
		.filter((i) => isShopItem(i) && i.sale === saleOf.get(String(i._id)))
		.map(serializeItem)
		.sort((a, b) => b.sale - a.sale || a.name.localeCompare(b.name));
}

/** GET /shop/daily-sales: today's deals and when they end. */
export async function getDailySales(now = new Date()) {
	const day = dayKey(now);
	const rotation = await ShopDailySaleModel.findOne(
		{ day, endedAt: null },
		{ picks: 1 }
	).lean<{ picks: PickRow[] }>();
	return {
		day,
		endsAt: dayBounds(day).endsAt.toISOString(),
		items: await itemsOnSale(rotation?.picks ?? []),
	};
}

/* ---------------------------------- staff --------------------------------- */

/** What was on sale on the last days (also items that changed since). */
async function recentRotations(now: Date) {
	const rotations = await ShopDailySaleModel.find({
		day: { $gte: dayKey(new Date(now.getTime() - HISTORY_DAYS * DAY_MS)) },
	})
		.sort({ day: -1 })
		.lean<RotationRow[]>();
	const items = await StoreItemModel.find(
		{ _id: { $in: rotations.flatMap((r) => r.picks.map((p) => p.itemId)) } },
		{ name: 1, quality: 1 }
	).lean<{ _id: ObjectId; name: string; quality?: string | null }[]>();
	const byId = new Map(items.map((i) => [String(i._id), i]));
	return rotations.map((r) => ({
		day: r.day,
		ended: r.endedAt !== null,
		picks: r.picks.map((p) => {
			const item = byId.get(String(p.itemId));
			return {
				id: String(p.itemId),
				name: item ? cleanItemName(item.name) : "(deleted item)",
				percent: Math.round(p.sale * 100),
				quality: item?.quality ?? "",
			};
		}),
		rolls: r.rolls,
	}));
}

/** GET /admin/daily-sales: settings, today's deals and the last days. */
export async function getDailySalesAdmin(now = new Date()) {
	const [settings, today, history] = await Promise.all([
		getDailySaleSettings(),
		getDailySales(now),
		recentRotations(now),
	]);
	return { categories: DAILY_SALE_CATEGORIES, history, settings, today };
}

const describeChange = (before: DailySaleSettings, after: DailySaleSettings) =>
	(Object.keys(after) as (keyof DailySaleSettings)[])
		.filter((k) => JSON.stringify(before[k]) !== JSON.stringify(after[k]))
		.map(
			(k) => `${k} ${JSON.stringify(before[k])} → ${JSON.stringify(after[k])}`
		)
		.join(", ");

/**
 * PUT /admin/daily-sales/settings. Turning sales off takes today's discounts
 * off at once, turning them on rolls today's at once; a new count or range
 * applies from the next roll.
 */
export async function updateDailySaleSettings(
	actor: StaffActor,
	next: DailySaleSettings,
	options: RotateOptions = {}
) {
	const unknown = next.excludedTypes.filter(
		(t) => !(DAILY_SALE_CATEGORIES as readonly string[]).includes(t)
	);
	if (unknown.length) {
		throw new CommerceError(
			400,
			"UNKNOWN_CATEGORY",
			`Unknown shop category: ${unknown.join(", ")}`
		);
	}
	const opts = withDefaults(options);
	const result = await withTransaction(async (session) => {
		const before = await getDailySaleSettings(session);
		await ShopSaleSettingsModel.updateOne(
			{ key: DAILY_SALE_SETTINGS_KEY },
			{ $set: next, $setOnInsert: { key: DAILY_SALE_SETTINGS_KEY } },
			{ session, upsert: true }
		);
		await logStaffAction(
			actor,
			`changed the daily shop sales: ${describeChange(before, next) || "no change"}`,
			{ session }
		);
		return rotate(session, next, { ...opts, reroll: false });
	});
	if (result.changed) {
		invalidateStoreCatalog();
	}
	return getDailySalesAdmin(opts.now);
}

/** POST /admin/daily-sales/reroll: replace today's deals with new random ones. */
export async function rerollDailySales(
	actor: StaffActor,
	options: RotateOptions = {}
) {
	const opts = withDefaults(options);
	const result = await withTransaction(async (session) => {
		const settings = await getDailySaleSettings(session);
		if (!settings.enabled) {
			throw new CommerceError(
				409,
				"DAILY_SALES_OFF",
				"Daily sales are turned off"
			);
		}
		const rolled = await rotate(session, settings, { ...opts, reroll: true });
		await logStaffAction(
			actor,
			`rerolled the daily shop sales of ${rolled.day} (${rolled.applied} items)`,
			{ session }
		);
		return rolled;
	});
	if (result.changed) {
		invalidateStoreCatalog();
	}
	return getDailySalesAdmin(opts.now);
}
