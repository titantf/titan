// Supply Store daily rotation. Every UTC day at 00:00 the shelf fills up for
// 24 hours, each pick an ordinary SupplyOffer (`rotation`):
//
// - the daily drop: a few rare items of the staff pool (./daily-drop-pool),
//   weighted by rarity, priced from the Marketplace, stock per rarity, 1 per
//   player, exclusive; the rarest sell for gems;
// - the daily deals: off, the shop has the daily deals (../daily-sales). The
//   settings always read them as off; deals already on sale run to their end.
//
// Rarer picks take longer to arrive (./delivery-times).
//
// The offers and the day's SupplyDailyDrop row are written in one
// transaction, and the row's `day` is unique, so a rotation happens once even
// when every replica runs the job at the same minute. Turning a shelf off
// stops the next rotations; today's offers stay on sale (staff can end one
// in the offers table).
import { randomInt } from "node:crypto";

import { SUPPLY_TITLE_MAX } from "@hype/contracts/supply";
import {
	SUPPLY_DROP_NO_REPEAT_DAYS,
	type SupplyDropQuality,
	type SupplyDropSettings,
} from "@hype/contracts/supply-drop";
import type {
	SupplyCurrency,
	SupplyRotation,
} from "@hype/contracts/supply-limits";
import {
	SUPPLY_DROP_SETTINGS_KEY,
	SupplyDailyDropModel,
	SupplyDropPlanModel,
	SupplyDropSettingsModel,
	SupplyOfferModel,
} from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";
import { Types } from "mongoose";

import { dayBounds, dayKey, type RandomInt } from "../daily-sales-pick";
import { isDuplicateKey } from "../errors";
import { cleanItemName, type StoreItemLean } from "../items";
import type { ClientSession, ObjectId } from "../types";
import { dealTier, pickDeals, pickDrop, rollCount } from "./daily-drop-pick";
import { dealCandidates, loadPool, seedPool } from "./daily-drop-pool";
import { getDropSettings } from "./daily-drop-settings";
import {
	dealDeliveryDays,
	deliveryHoursOf,
	dropDeliveryDays,
} from "./delivery-times";

const DAY_MS = 86_400_000;

export interface DailyDropOptions {
	now?: Date;
	random?: RandomInt;
}

export interface DailyDropResult {
	/** This call wrote the day's rotation. */
	created: boolean;
	day: string;
	deals: number;
	drops: number;
}

/** One pick before it becomes an offer. */
interface PlannedPick {
	compareAtPrice: number | null;
	currency: SupplyCurrency;
	deliveryHours: number;
	discount: number | null;
	item: StoreItemLean;
	kind: SupplyRotation;
	/** Credit cents or gems (`currency`). */
	price: number;
	stock: number;
}

interface DayPlan {
	pins: string[];
	skips: Set<string>;
}

/** Staff pins and skips of `day` (none when no plan). */
export async function planOf(
	day: string,
	session?: ClientSession | null
): Promise<DayPlan> {
	const plan = await SupplyDropPlanModel.findOne({ day }, "pins skips", {
		session,
	}).lean<{ pins?: ObjectId[]; skips?: ObjectId[] }>();
	return {
		pins: (plan?.pins ?? []).map(String),
		skips: new Set((plan?.skips ?? []).map(String)),
	};
}

/** Items of the rotations of the days before `today` (drop and deals). */
async function recentPicks(
	today: string,
	session: ClientSession
): Promise<Set<string>> {
	const from = dayKey(
		new Date(
			dayBounds(today).startsAt.getTime() - SUPPLY_DROP_NO_REPEAT_DAYS * DAY_MS
		)
	);
	const rows = await SupplyDailyDropModel.find(
		{ day: { $gte: from, $lt: today } },
		"picks.itemId",
		{ session }
	).lean<{ picks: { itemId: ObjectId }[] }[]>();
	return new Set(rows.flatMap((r) => r.picks.map((p) => String(p.itemId))));
}

/** The first run with the drop on fills the empty pool with the starting set. */
async function seedOnce(now: Date, session: ClientSession) {
	const row = await SupplyDropSettingsModel.findOne(
		{ key: SUPPLY_DROP_SETTINGS_KEY },
		"seededAt",
		{ session }
	).lean<{ seededAt?: Date | null }>();
	if (row?.seededAt) {
		return;
	}
	await SupplyDropSettingsModel.updateOne(
		{ key: SUPPLY_DROP_SETTINGS_KEY },
		{
			$set: { seededAt: now },
			$setOnInsert: { key: SUPPLY_DROP_SETTINGS_KEY },
		},
		{ session, upsert: true }
	);
	await seedPool(session);
}

async function chooseDrops(
	settings: SupplyDropSettings,
	plan: DayPlan,
	recent: ReadonlySet<string>,
	{ now, random }: Required<DailyDropOptions>,
	session: ClientSession
): Promise<PlannedPick[]> {
	if (!settings.enabled) {
		return [];
	}
	const pool = (await loadPool(settings, now, session)).filter(
		(row) => row.item && row.price !== null
	);
	const choice = pickDrop(
		pool.map((row) => ({
			id: String(row.itemId),
			price: row.price,
			weight: row.usedWeight,
		})),
		{
			count: rollCount(settings, random),
			pins: plan.pins,
			recent,
			skips: plan.skips,
		},
		random
	);
	const byId = new Map(pool.map((row) => [String(row.itemId), row]));
	return choice.ids.flatMap((id) => {
		const row = byId.get(id);
		const rarity =
			settings.rarities[(row?.item?.quality ?? "") as SupplyDropQuality];
		if (!(row?.item && row.price !== null && rarity)) {
			return [];
		}
		return [
			{
				compareAtPrice: null,
				currency: row.currency,
				deliveryHours: deliveryHoursOf(
					dropDeliveryDays(row.item.quality ?? "", settings.rarities)
				),
				discount: null,
				item: row.item,
				kind: "drop" as const,
				price: row.price,
				stock: rarity.stock,
			},
		];
	});
}

async function chooseDeals(
	settings: SupplyDropSettings,
	plan: DayPlan,
	recent: ReadonlySet<string>,
	random: RandomInt,
	session: ClientSession
): Promise<PlannedPick[]> {
	const { deals } = settings;
	if (!deals.enabled) {
		return [];
	}
	const items = await dealCandidates(deals.maxItemPrice, session);
	const byId = new Map(items.map((item) => [String(item._id), item]));
	const candidates = items.map((item) => ({
		id: String(item._id),
		price: item.price ?? 0,
	}));
	const pinned = plan.pins.flatMap((id) => {
		const item = byId.get(id);
		return item ? [{ id, price: item.price ?? 0 }] : [];
	});
	const picks = pickDeals(
		dealTier(candidates, deals.topPercent),
		deals,
		{ pinned, recent, skips: plan.skips },
		random
	);
	return picks.flatMap((pick) => {
		const item = byId.get(pick.id);
		return item
			? [
					{
						compareAtPrice: pick.compareAtPrice,
						currency: "credits" as const,
						deliveryHours: deliveryHoursOf(
							dealDeliveryDays(item.quality ?? "", deals)
						),
						discount: pick.discount,
						item,
						kind: "deal" as const,
						price: pick.price,
						stock: pick.stock,
					},
				]
			: [];
	});
}

const pitchOf = (pick: PlannedPick): string =>
	pick.kind === "drop"
		? `Today's daily drop: ${pick.stock} units, not sold in the shop.`
		: `${pick.discount}% off the shop price, today only.`;

/** The offers of one rotation and the day's record, in `session`. */
async function writeRotation(
	day: string,
	picks: PlannedPick[],
	settings: SupplyDropSettings,
	session: ClientSession
) {
	const { endsAt, startsAt } = dayBounds(day);
	const offers = picks.map((pick, index) => ({
		_id: new Types.ObjectId(),
		compareAtPrice: pick.compareAtPrice,
		currency: pick.currency,
		deliveryHours: pick.deliveryHours,
		endsAt,
		exclusive: pick.kind === "drop",
		items: [{ itemId: pick.item._id, quantity: 1 }],
		limitPeriod: "offer" as const,
		perPlayerLimit:
			pick.kind === "drop"
				? settings.perPlayerLimit
				: settings.deals.perPlayerLimit,
		pitch: pitchOf(pick),
		price: pick.price,
		rotation: pick.kind,
		sort: index,
		startsAt,
		stockRemaining: pick.stock,
		stockTotal: pick.stock,
		title: cleanItemName(pick.item.name).slice(0, SUPPLY_TITLE_MAX),
		valueItems: false,
	}));
	await SupplyOfferModel.insertMany(offers, { session });
	await SupplyDailyDropModel.create(
		[
			{
				day,
				endsAt,
				picks: picks.map((pick, index) => ({
					currency: pick.currency,
					discount: pick.discount,
					itemId: pick.item._id,
					kind: pick.kind,
					offerId: offers[index]?._id,
					price: pick.price,
					stock: pick.stock,
				})),
				startsAt,
			},
		],
		{ session }
	);
}

async function rotate(
	day: string,
	settings: SupplyDropSettings,
	opts: Required<DailyDropOptions>,
	session: ClientSession
): Promise<DailyDropResult> {
	const none = { created: false, day, deals: 0, drops: 0 };
	if (await SupplyDailyDropModel.exists({ day }).session(session)) {
		return none;
	}
	if (settings.enabled) {
		await seedOnce(opts.now, session);
	}
	const [plan, recent] = await Promise.all([
		planOf(day, session),
		recentPicks(day, session),
	]);
	const drops = await chooseDrops(settings, plan, recent, opts, session);
	const deals = await chooseDeals(settings, plan, recent, opts.random, session);
	const picks = [...drops, ...deals];
	if (picks.length === 0) {
		// Nothing to sell (empty pool, no deal candidates): no row, so a later
		// run of the same day tries again.
		return none;
	}
	await writeRotation(day, picks, settings, session);
	return { created: true, day, deals: deals.length, drops: drops.length };
}

/**
 * The scheduled job: put today's rotation on sale when the day has none yet.
 * Safe to call at any time and from every replica; a call for a day that
 * already has its rotation costs one index lookup.
 */
export async function ensureDailyDrop(
	options: DailyDropOptions = {}
): Promise<DailyDropResult> {
	const opts = {
		now: options.now ?? new Date(),
		random: options.random ?? randomInt,
	};
	const day = dayKey(opts.now);
	const none = { created: false, day, deals: 0, drops: 0 };
	if (await SupplyDailyDropModel.exists({ day })) {
		return none;
	}
	const settings = await getDropSettings();
	if (!(settings.enabled || settings.deals.enabled)) {
		return none;
	}
	try {
		return await withTransaction((session) =>
			rotate(day, settings, opts, session)
		);
	} catch (error) {
		// Another replica wrote the day's rotation first.
		if (isDuplicateKey(error)) {
			return none;
		}
		throw error;
	}
}
