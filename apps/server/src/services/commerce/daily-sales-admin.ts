// Daily shop deals, staff side: the settings, the plans of the coming days
// (pin or skip an item), a new set for today and what each day had on sale.
// Every change writes a staff log row in the same transaction. The rotation
// itself lives in ./daily-sales.
import {
	DAILY_SALE_LIMITS,
	type DailySaleDay,
	type DailySaleItemRef,
	type DailySaleItemSearch,
	type DailySalePlan,
	type DailySalePlanInput,
	type DailySaleSettings,
	type DailySaleSettingsSave,
	type DailySalesAdmin,
	dailySaleSettingsSchema,
} from "@hype/contracts/daily-sales";
import { itemTypeName } from "@hype/contracts/item-type-names";
import {
	DAILY_SALE_SETTINGS_KEY,
	itemSearchFilter,
	ShopDailySaleModel,
	ShopDailySalePlanModel,
	ShopSaleSettingsModel,
	StoreItemModel,
} from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";

import { nowText } from "../../lib/unseen-changes";
import { logStaffAction, type StaffActor } from "../admin/logs";
import { invalidateItemCaches } from "../inventory/staff-items/audit";
import { medalItemIds } from "../medals/locked";
import { SHOP_CATEGORIES } from "./constants";
import {
	getDailySaleSettings,
	getDailySales,
	type RotateOptions,
	type RotationRow,
	rotate,
	saleBlock,
	withDefaults,
} from "./daily-sales";
import { dayBounds, dayKey } from "./daily-sales-pick";
import { CommerceError } from "./errors";
import { cleanItemName, isShopItem, type StoreItemLean } from "./items";
import { assertPlanSeen, type StoredPlan } from "./plan-conflict";
import { mergeSettings } from "./settings-conflict";
import { sortBy } from "./sort";
import type { ObjectId } from "./types";

/** Days before today the editor shows. */
const HISTORY_DAYS = 7;
const DAY_MS = 86_400_000;
const ITEM_FIELDS = "function image name price quality retiredAt sale type";

/** Shop categories staff can leave out of the daily sales. */
export const DAILY_SALE_CATEGORIES = SHOP_CATEGORIES.filter((c) => c !== "Any");

const addDays = (day: string, days: number): string =>
	dayKey(new Date(dayBounds(day).startsAt.getTime() + days * DAY_MS));

const itemRef = (
	id: ObjectId | string,
	item: StoreItemLean | undefined
): DailySaleItemRef => ({
	id: String(id),
	image: item?.image ?? "",
	name: item ? cleanItemName(item.name) : "(deleted item)",
	quality: item?.quality ?? "Common",
	type: item?.type ?? "",
});

async function itemsById(
	ids: (ObjectId | string)[]
): Promise<Map<string, StoreItemLean>> {
	if (ids.length === 0) {
		return new Map();
	}
	const items = await StoreItemModel.find(
		{ _id: { $in: ids } },
		ITEM_FIELDS
	).lean<StoreItemLean[]>();
	return new Map(items.map((item) => [String(item._id), item]));
}

/* ---------------------------------- read ---------------------------------- */

/** What was on sale on the last days (also items that changed since). */
async function recentRotations(today: string): Promise<DailySaleDay[]> {
	const rotations = await ShopDailySaleModel.find({
		day: { $gte: addDays(today, -HISTORY_DAYS) },
	})
		.sort({ day: -1 })
		.lean<RotationRow[]>();
	const items = await itemsById(
		rotations.flatMap((r) => r.picks.map((p) => p.itemId))
	);
	return rotations.map((r) => ({
		day: r.day,
		ended: r.endedAt !== null,
		picks: r.picks.map((p) => ({
			...itemRef(p.itemId, items.get(String(p.itemId))),
			percent: Math.round(p.sale * 100),
			pinned: Boolean(p.pinned),
		})),
		rolls: r.rolls,
	}));
}

/** Plans of today and later, soonest first. */
async function comingPlans(today: string): Promise<DailySalePlan[]> {
	const plans = await ShopDailySalePlanModel.find({ day: { $gte: today } })
		.sort({ day: 1 })
		.lean<{ day: string; pins?: ObjectId[]; skips?: ObjectId[] }[]>();
	const items = await itemsById(
		plans.flatMap((plan) => [...(plan.pins ?? []), ...(plan.skips ?? [])])
	);
	const refs = (ids: ObjectId[] | undefined) =>
		(ids ?? []).map((id) => itemRef(id, items.get(String(id))));
	return plans.map((plan) => ({
		day: plan.day,
		pins: refs(plan.pins),
		skips: refs(plan.skips),
	}));
}

/** GET /admin/daily-sales: settings, plans, today's deals and the last days. */
export async function getDailySalesAdmin(
	now = new Date()
): Promise<DailySalesAdmin> {
	const today = dayKey(now);
	const [settings, deals, history, plans] = await Promise.all([
		getDailySaleSettings(),
		getDailySales(now),
		recentRotations(today),
		comingPlans(today),
	]);
	return {
		categories: DAILY_SALE_CATEGORIES,
		history,
		plans,
		settings,
		today: deals,
	};
}

/** Why staff cannot pin an item, or null: what can never be a deal. */
async function pinBlocks(): Promise<
	(item: StoreItemLean | undefined) => string | null
> {
	const medals = new Set((await medalItemIds()).map(String));
	return (item) =>
		item && medals.has(String(item._id))
			? "Medals and looks earned in a season are never deals"
			: saleBlock(item);
}

/** GET /admin/daily-sales/items: search (3+ characters) with why not. */
export async function searchSaleItems(
	query: string
): Promise<DailySaleItemSearch> {
	const q = query.trim();
	if (q.length < 3) {
		return { items: [] };
	}
	const blockOf = await pinBlocks();
	const rows = await StoreItemModel.find(itemSearchFilter(q), ITEM_FIELDS)
		.sort(sortBy(["name", 1], ["_id", 1]))
		.limit(30)
		.lean<StoreItemLean[]>();
	return {
		items: rows.map((item) => ({
			...itemRef(item._id, item),
			blocked: blockOf(item),
			price: isShopItem(item) ? (item.price ?? null) : null,
		})),
	};
}

/* -------------------------------- settings -------------------------------- */

const describeChange = (before: DailySaleSettings, after: DailySaleSettings) =>
	(Object.keys(after) as (keyof DailySaleSettings)[])
		.filter((k) => JSON.stringify(before[k]) !== JSON.stringify(after[k]))
		.map(
			(k) => `${k} ${JSON.stringify(before[k])} → ${JSON.stringify(after[k])}`
		)
		.join(", ");

/** The settings as the form names them. */
const SETTING_LABELS: Record<keyof DailySaleSettings, string> = {
	count: "Deals a day",
	enabled: "New deals every day",
	excludedQualities: "The list of left out rarities",
	excludedTypes: "The list of left out categories",
	maxPercent: "Largest discount",
	minPercent: "Smallest discount",
};

/** "Deals a day is now 10": what a refused save says of a setting. */
function settingNow(path: string, value: unknown): string {
	const key = path as keyof DailySaleSettings;
	const say = (text: string) => nowText(SETTING_LABELS[key], text);
	if (Array.isArray(value)) {
		return say(value.map((name) => itemTypeName(name)).join(", ") || "none");
	}
	if (typeof value === "boolean") {
		return say(value ? "on" : "off");
	}
	return say(key === "count" ? String(value) : `${value}% off`);
}

/**
 * PUT /admin/daily-sales/settings. Turning sales off takes today's discounts
 * off at once, turning them on rolls today's at once; a new count or range
 * applies from the next roll. With `seen` a setting that somebody else changed
 * meanwhile refuses the save, and the others stay as they are stored (#5850).
 */
export async function updateDailySaleSettings(
	actor: StaffActor,
	{ seen, ...sent }: DailySaleSettingsSave,
	options: RotateOptions = {}
): Promise<DailySalesAdmin> {
	const unknown = sent.excludedTypes.filter(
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
		const next = mergeSettings<DailySaleSettings>({
			contract: dailySaleSettingsSchema,
			nowText: settingNow,
			seen,
			sent,
			stored: before,
		});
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
		invalidateItemCaches();
	}
	return getDailySalesAdmin(opts.now);
}

/** POST /admin/daily-sales/reroll: replace today's deals with new ones. */
export async function rerollDailySales(
	actor: StaffActor,
	options: RotateOptions = {}
): Promise<DailySalesAdmin> {
	const opts = withDefaults(options);
	const result = await withTransaction(async (session) => {
		const settings = await getDailySaleSettings(session);
		if (!settings.enabled) {
			throw new CommerceError(
				409,
				"DAILY_SALES_OFF",
				"Daily deals are turned off"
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
		invalidateItemCaches();
	}
	return getDailySalesAdmin(opts.now);
}

/* ---------------------------------- plans --------------------------------- */

function assertPlanDay(day: string, today: string) {
	const start = dayBounds(day).startsAt;
	if (Number.isNaN(start.getTime()) || dayKey(start) !== day) {
		throw new CommerceError(400, "INVALID_DAY", "Invalid day");
	}
	if (day < today || day > addDays(today, DAILY_SALE_LIMITS.planDays)) {
		throw new CommerceError(
			400,
			"PLAN_DAY_OUT_OF_RANGE",
			`Plan a day from today to ${DAILY_SALE_LIMITS.planDays} days ahead`
		);
	}
}

/**
 * PUT /admin/daily-sales/plans/:day: pins and skips of one day from today to
 * 14 days ahead. Empty lists clear the day. A plan for today applies when
 * staff roll a new set (the deals on sale stay as they are until then).
 */
export async function putSalePlan(
	actor: StaffActor,
	day: string,
	input: DailySalePlanInput,
	now = new Date()
): Promise<DailySalesAdmin> {
	assertPlanDay(day, dayKey(now));
	const pins = [...new Set(input.pins.map((id) => id.toLowerCase()))];
	const skips = [...new Set(input.skips.map((id) => id.toLowerCase()))];
	if (pins.some((id) => skips.includes(id))) {
		throw new CommerceError(
			400,
			"PIN_AND_SKIP",
			"An item cannot be pinned and skipped on the same day"
		);
	}
	const items = await itemsById([...pins, ...skips]);
	if ([...pins, ...skips].some((id) => !items.has(id))) {
		throw new CommerceError(404, "ITEM_NOT_FOUND", "An item does not exist");
	}
	const blockOf = await pinBlocks();
	for (const id of pins) {
		const block = blockOf(items.get(id));
		if (block) {
			const { name } = itemRef(id, items.get(id));
			throw new CommerceError(400, "NOT_PINNABLE", `${name}: ${block}`);
		}
	}
	await withTransaction(async (session) => {
		await assertPlanSeen({
			day,
			itemsById,
			seen: input.seen,
			sent: { pins, skips },
			stored: await ShopDailySalePlanModel.findOne({ day })
				.session(session)
				.lean<StoredPlan>(),
		});
		if (pins.length + skips.length === 0) {
			await ShopDailySalePlanModel.deleteOne({ day }, { session });
		} else {
			await ShopDailySalePlanModel.updateOne(
				{ day },
				{ $set: { pins, skips, updatedById: actor.id } },
				{ session, upsert: true }
			);
		}
		const names = (ids: string[]) =>
			ids.map((id) => itemRef(id, items.get(id)).name).join(", ") || "none";
		await logStaffAction(
			actor,
			`planned the daily shop sales of ${day}: pins ${names(pins)}; skips ${names(skips)}`,
			{ session }
		);
	});
	return getDailySalesAdmin(now);
}
