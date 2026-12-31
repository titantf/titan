// Supply Store daily rotation, staff side: the settings, the drop pool with
// today's prices, the plans of the coming days and what each day put on
// sale with how much of it sold. Every change writes a staff log row.
import {
	SUPPLY_DROP_LIMITS,
	type SupplyDropAdmin,
	type SupplyDropDay,
	type SupplyDropItemRef,
	type SupplyDropPlanInput,
	type SupplyDropSettings,
	type SupplyDropSettingsSave,
	supplyDropSettingsSchema,
} from "@hype/contracts/supply-drop";
import {
	SUPPLY_MIN_DELIVERY_HOURS,
	type SupplyCurrency,
	type SupplyRotation,
} from "@hype/contracts/supply-limits";
import {
	StoreItemModel,
	SUPPLY_DROP_SETTINGS_KEY,
	SupplyDailyDropModel,
	SupplyDropPlanModel,
	SupplyDropPoolEntryModel,
	SupplyDropSettingsModel,
	SupplyOfferModel,
} from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";

import { logStaffAction, type StaffActor } from "../../admin/logs";
import { dayBounds, dayKey } from "../daily-sales-pick";
import { CommerceError } from "../errors";
import { cleanItemName, type StoreItemLean } from "../items";
import { assertPlanSeen, type StoredPlan } from "../plan-conflict";
import { mergeSettings } from "../settings-conflict";
import { sortBy } from "../sort";
import type { ObjectId } from "../types";
import { ensureDailyDrop } from "./daily-drop";
import {
	dealBlock,
	dropBlock,
	ITEM_FIELDS,
	loadPool,
	type PoolRow,
} from "./daily-drop-pool";
import {
	getDropSettings,
	nextRotationAt,
	withoutDeals,
} from "./daily-drop-settings";
import { dropSettingNow } from "./drop-setting-text";
import { soldCounts } from "./offer-list";

const DAY_MS = 86_400_000;
/** Days of history the editor shows (before today). */
const HISTORY_DAYS = 7;

interface PickRow {
	/** Missing on rotations written before gem prices: credits. */
	currency?: SupplyCurrency | null;
	discount?: number | null;
	itemId: ObjectId;
	kind?: SupplyRotation | null;
	offerId: ObjectId;
	price: number;
	stock: number;
}
interface DayRow {
	day: string;
	endsAt: Date;
	picks: PickRow[];
	startsAt: Date;
}
interface OfferRow {
	_id: ObjectId;
	compareAtPrice?: number | null;
	deliveryHours?: number | null;
	stockRemaining?: number | null;
	stockTotal?: number | null;
}

const addDays = (day: string, days: number): string =>
	dayKey(new Date(dayBounds(day).startsAt.getTime() + days * DAY_MS));

const itemRef = (
	id: ObjectId | string,
	item: StoreItemLean | undefined
): SupplyDropItemRef => ({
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

/** Rotations of today and the days before, with their offers' sales. */
async function loadDays(today: string): Promise<SupplyDropDay[]> {
	const rows = await SupplyDailyDropModel.find({
		day: { $gte: addDays(today, -HISTORY_DAYS), $lte: today },
	})
		.sort(sortBy(["day", -1]))
		.lean<DayRow[]>();
	const picks = rows.flatMap((row) => row.picks);
	const offerIds = picks.map((pick) => pick.offerId);
	const [items, offers, sold] = await Promise.all([
		itemsById(picks.map((pick) => pick.itemId)),
		SupplyOfferModel.find(
			{ _id: { $in: offerIds } },
			"compareAtPrice deliveryHours stockRemaining stockTotal"
		).lean<OfferRow[]>(),
		soldCounts(offerIds),
	]);
	const offerById = new Map(offers.map((offer) => [String(offer._id), offer]));
	return rows.map((row) => ({
		day: row.day,
		endsAt: new Date(row.endsAt).toISOString(),
		picks: row.picks.map((pick) => {
			const offer = offerById.get(String(pick.offerId));
			return {
				...itemRef(pick.itemId, items.get(String(pick.itemId))),
				compareAtPrice: offer?.compareAtPrice ?? null,
				currency: pick.currency ?? "credits",
				deliveryDays: Math.ceil(
					Math.max(
						SUPPLY_MIN_DELIVERY_HOURS,
						offer?.deliveryHours ?? SUPPLY_MIN_DELIVERY_HOURS
					) / 24
				),
				discount: pick.discount ?? null,
				kind: pick.kind ?? "drop",
				offerId: String(pick.offerId),
				price: pick.price,
				sold: sold.get(String(pick.offerId)) ?? 0,
				stockRemaining: Math.max(0, offer?.stockRemaining ?? 0),
				stockTotal: offer?.stockTotal ?? pick.stock,
			};
		}),
		startsAt: new Date(row.startsAt).toISOString(),
	}));
}

/** Last day each pool item was in a drop. */
async function lastDropDays(itemIds: ObjectId[]): Promise<Map<string, string>> {
	if (itemIds.length === 0) {
		return new Map();
	}
	const rows = await SupplyDailyDropModel.aggregate<{
		_id: ObjectId;
		day: string;
	}>([
		{ $match: { "picks.itemId": { $in: itemIds } } },
		{ $unwind: "$picks" },
		{ $match: { "picks.itemId": { $in: itemIds } } },
		{ $group: { _id: "$picks.itemId", day: { $max: "$day" } } },
	]);
	return new Map(rows.map((row) => [String(row._id), row.day]));
}

function poolDto(pool: PoolRow[], lastDays: Map<string, string>) {
	return pool.map((row) => ({
		...itemRef(row.itemId, row.item),
		addedAt: new Date(row.addedAt).toISOString(),
		blocked: row.blocked,
		currency: row.currency,
		lastDropDay: lastDays.get(String(row.itemId)) ?? null,
		marketValue: row.marketValue,
		price: row.price,
		weight: row.weight,
	}));
}

/** Plans of today and later, soonest first. */
async function loadPlans(today: string) {
	const plans = await SupplyDropPlanModel.find({ day: { $gte: today } })
		.sort(sortBy(["day", 1]))
		.lean<{ day: string; pins?: ObjectId[]; skips?: ObjectId[] }[]>();
	const items = await itemsById(
		plans.flatMap((plan) => [...(plan.pins ?? []), ...(plan.skips ?? [])])
	);
	return plans.map((plan) => ({
		day: plan.day,
		pins: (plan.pins ?? []).map((id) => itemRef(id, items.get(String(id)))),
		skips: (plan.skips ?? []).map((id) => itemRef(id, items.get(String(id)))),
	}));
}

/** GET /commerce/admin/supply/daily-drop */
export async function getDropAdmin(now = new Date()): Promise<SupplyDropAdmin> {
	const today = dayKey(now);
	const settings = await getDropSettings();
	const [pool, days, plans] = await Promise.all([
		loadPool(settings, now),
		loadDays(today),
		loadPlans(today),
	]);
	const lastDays = await lastDropDays(pool.map((row) => row.itemId));
	return {
		current: days.find((day) => day.day === today) ?? null,
		history: days.filter((day) => day.day !== today),
		nextAt: nextRotationAt(now).toISOString(),
		now: now.toISOString(),
		plans,
		pool: poolDto(pool, lastDays),
		settings,
		today,
	};
}

/* -------------------------------- settings -------------------------------- */

/** "maxCount 6 → 5, deals.topPercent 30 → 25" */
function describeChange(
	before: Record<string, unknown>,
	after: Record<string, unknown>,
	prefix = ""
): string[] {
	return Object.keys(after).flatMap((key) => {
		const a = before[key];
		const b = after[key];
		if (JSON.stringify(a) === JSON.stringify(b)) {
			return [];
		}
		if (b && typeof b === "object" && a && typeof a === "object") {
			return describeChange(
				a as Record<string, unknown>,
				b as Record<string, unknown>,
				`${prefix}${key}.`
			);
		}
		return [`${prefix}${key} ${JSON.stringify(a)} → ${JSON.stringify(b)}`];
	});
}

/**
 * PUT /commerce/admin/supply/daily-drop/settings. Applies from the next
 * rotation; a shelf turned on today while today has no rotation yet fills
 * now. Turning a shelf off leaves today's offers on sale. The deals shelf
 * stays off whatever is sent. With `seen` a setting that somebody else changed
 * meanwhile refuses the save, and the others stay as they are stored (#5850).
 */
export async function updateDropSettings(
	actor: StaffActor,
	{ seen, ...sent }: SupplyDropSettingsSave,
	now = new Date()
): Promise<SupplyDropAdmin> {
	const saved = await withTransaction(async (session) => {
		const before = await getDropSettings(session);
		const next = withoutDeals(
			mergeSettings<SupplyDropSettings>({
				contract: supplyDropSettingsSchema,
				nowText: dropSettingNow,
				seen,
				sent,
				stored: before,
			})
		);
		await SupplyDropSettingsModel.updateOne(
			{ key: SUPPLY_DROP_SETTINGS_KEY },
			{ $set: next, $setOnInsert: { key: SUPPLY_DROP_SETTINGS_KEY } },
			{ session, upsert: true }
		);
		const changes = describeChange(before, next);
		await logStaffAction(
			actor,
			`changed the Supply Store daily rotation: ${changes.join(", ") || "no change"}`,
			{ session }
		);
		return next;
	});
	if (saved.enabled || saved.deals.enabled) {
		await ensureDailyDrop({ now });
	}
	return getDropAdmin(now);
}

/* ---------------------------------- plans --------------------------------- */

/** Why `itemId` cannot be pinned, or null: a drop pool item or a deal item. */
function pinBlock(
	itemId: string,
	settings: SupplyDropSettings,
	items: Map<string, StoreItemLean>,
	inPool: ReadonlySet<string>
): string | null {
	const item = items.get(itemId);
	if (inPool.has(itemId) && settings.enabled && dropBlock(item) === null) {
		return null;
	}
	const deal = dealBlock(item, settings.deals.maxItemPrice);
	if (settings.deals.enabled && deal === null) {
		return null;
	}
	const name = item ? cleanItemName(item.name) : "(deleted item)";
	if (inPool.has(itemId) && !settings.enabled) {
		return `${name}: the daily drop is off`;
	}
	if (!inPool.has(itemId) && dropBlock(item) === null) {
		return `${name}: add it to the drop pool first`;
	}
	return `${name}: ${deal ?? "plan it on the shop's daily deals page"}`;
}

/**
 * PUT /commerce/admin/supply/daily-drop/plans/:day: pins and skips of one
 * day from today to 14 days ahead. Empty lists clear the day. Today can
 * only be planned until its rotation ran (00:00 UTC, or later when nothing
 * could be picked then).
 */
export async function putDropPlan(
	actor: StaffActor,
	day: string,
	input: SupplyDropPlanInput,
	now = new Date()
): Promise<SupplyDropAdmin> {
	const today = dayKey(now);
	const start = dayBounds(day).startsAt;
	if (Number.isNaN(start.getTime()) || dayKey(start) !== day) {
		throw new CommerceError(400, "INVALID_DAY", "Invalid day");
	}
	if (day < today || day > addDays(today, SUPPLY_DROP_LIMITS.planDays)) {
		throw new CommerceError(
			400,
			"PLAN_DAY_OUT_OF_RANGE",
			`Plan a day from today to ${SUPPLY_DROP_LIMITS.planDays} days ahead`
		);
	}
	const pins = [...new Set(input.pins.map((id) => id.toLowerCase()))];
	const skips = [...new Set(input.skips.map((id) => id.toLowerCase()))];
	if (pins.some((id) => skips.includes(id))) {
		throw new CommerceError(
			400,
			"PIN_AND_SKIP",
			"An item cannot be pinned and skipped on the same day"
		);
	}
	const settings = await getDropSettings();
	const [items, poolRows] = await Promise.all([
		itemsById([...pins, ...skips]),
		SupplyDropPoolEntryModel.find({ itemId: { $in: pins } }, "itemId").lean<
			{ itemId: ObjectId }[]
		>(),
	]);
	const inPool = new Set(poolRows.map((row) => String(row.itemId)));
	for (const id of pins) {
		const block = pinBlock(id, settings, items, inPool);
		if (block) {
			throw new CommerceError(400, "NOT_PINNABLE", block);
		}
	}
	const missing = skips.filter((id) => !items.has(id));
	if (missing.length > 0) {
		throw new CommerceError(404, "ITEM_NOT_FOUND", "An item does not exist");
	}
	await withTransaction(async (session) => {
		if (
			day === today &&
			(await SupplyDailyDropModel.exists({ day }).session(session))
		) {
			throw new CommerceError(
				409,
				"ROTATION_DONE",
				"Today's rotation is already on sale. Plan a later day."
			);
		}
		await assertPlanSeen({
			day,
			itemsById,
			seen: input.seen,
			sent: { pins, skips },
			stored: await SupplyDropPlanModel.findOne({ day })
				.session(session)
				.lean<StoredPlan>(),
		});
		if (pins.length + skips.length === 0) {
			await SupplyDropPlanModel.deleteOne({ day }, { session });
		} else {
			await SupplyDropPlanModel.updateOne(
				{ day },
				{ $set: { pins, skips, updatedById: actor.id } },
				{ session, upsert: true }
			);
		}
		const names = (ids: string[]) =>
			ids.map((id) => itemRef(id, items.get(id)).name).join(", ") || "none";
		await logStaffAction(
			actor,
			`planned the Supply Store rotation of ${day}: pins ${names(pins)}; skips ${names(skips)}`,
			{ session }
		);
	});
	return getDropAdmin(now);
}
