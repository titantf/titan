// Staff (root) tools of the advent calendar: read the whole calendar, change
// what a door holds until its UTC day begins, and set the streak keepsake
// until the last door's day begins. Every change is written to the staff log
// with the old and new reward and the reason, in the transaction of the
// change.
//
// A reward may hold: credits, gems, lucky coins (each once, within
// `ADVENT_REWARD_CAPS`), store items that exist (never the ones a chest can
// never drop either: gift cards, EXP packs, fragments, Titanium; nor one sold
// for gems, #233), and flair items of the catalogue (never a season's item: its
// challenge pack pays it; nor a look sold for gems).
import type {
	AdventAdminCalendar,
	AdventRewardPart,
} from "@hype/contracts/advent";
import { findFlairItem } from "@hype/contracts/flair-catalog";
import { siteItemLegacyId } from "@hype/contracts/site-items";
import { AdventCalendarModel, mongoose, StoreItemModel } from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";

import { logStaffAction, type StaffActor } from "../admin/logs";
import { DROP_EXCLUDED_FUNCTION_RE } from "../inventory/catalog";
import { isPricedInGems } from "../inventory/variants";
import { type CalendarDoc, calendarOfYear } from "./calendar";
import { adventNotFound, doorLocked, rewardInvalid } from "./errors";
import {
	dayStart,
	lastDoor,
	type PartLike,
	sortedDoors,
	utcDayKey,
} from "./rules";
import { describeReward, rewardViewer, rewardViews } from "./views";

/** `GET /api/advent/admin/calendars/:year`: every door with its reward. */
export async function adminCalendar(
	year: number,
	now = new Date()
): Promise<AdventAdminCalendar> {
	const cal = await calendarOfYear(year);
	if (!cal) {
		throw adventNotFound();
	}
	return await toAdminCalendar(cal, now);
}

async function toAdminCalendar(
	cal: CalendarDoc,
	now: Date
): Promise<AdventAdminCalendar> {
	const doors = sortedDoors(cal);
	const streak = cal.streakReward ?? [];
	const view = await rewardViewer([...doors.map((d) => d.reward), streak]);
	const last = lastDoor(cal);
	return {
		closesAt: cal.closesAt.toISOString(),
		doors: doors.map((door) => ({
			date: door.date,
			day: door.day,
			editable: now.getTime() < dayStart(door.date).getTime(),
			flavour: door.flavour ?? "",
			reward: view(door.reward),
		})),
		liveAt: cal.liveAt.toISOString(),
		streakReward: view(streak),
		streakRewardEditable:
			last !== undefined && now.getTime() < dayStart(last.date).getTime(),
		year: cal.year,
	};
}

/**
 * Check a reward staff sent and turn it into stored parts. Amounts and
 * quantities are already bounded by the request schema; this checks what the
 * schema cannot: one part per currency and per item, and that every item and
 * flair id names something that may be given.
 */
async function storedReward(parts: AdventRewardPart[]): Promise<PartLike[]> {
	const keys = parts.map(partKey);
	if (new Set(keys).size !== keys.length) {
		throw rewardInvalid("A reward can hold each thing only once");
	}
	return await Promise.all(parts.map(storedPart));
}

function partKey(part: AdventRewardPart): string {
	if (part.kind === "item") {
		return `item:${part.itemId.toLowerCase()}`;
	}
	return part.kind === "flair" ? `flair:${part.flairId}` : part.kind;
}

function storedPart(part: AdventRewardPart): Promise<PartLike> | PartLike {
	if (part.kind === "item") {
		return storedItem(part.itemId, part.quantity);
	}
	if (part.kind === "flair") {
		return storedFlair(part.flairId);
	}
	return { amount: part.amount, kind: part.kind };
}

async function storedItem(itemId: string, quantity: number): Promise<PartLike> {
	const item = await StoreItemModel.findById(itemId, {
		currency: 1,
		currencyPrice: 1,
		function: 1,
		quality: 1,
	}).lean<{
		currency?: string;
		currencyPrice?: number;
		function?: string;
		quality?: string;
	}>();
	if (!item) {
		throw rewardInvalid(`No store item ${itemId}`);
	}
	if (
		DROP_EXCLUDED_FUNCTION_RE.test(item.function ?? "") ||
		item.quality === "Titanium"
	) {
		throw rewardInvalid(
			"Gift cards, EXP packs, fragments and Titanium items cannot be in a door"
		);
	}
	if (isPricedInGems(item)) {
		throw rewardInvalid("An item sold for gems cannot be in a door");
	}
	return {
		itemId: new mongoose.Types.ObjectId(itemId),
		kind: "item",
		quantity,
	};
}

/** Whether the shop sells the item of this look for gems. */
async function isLookSoldForGems(id: string): Promise<boolean> {
	const legacyId = siteItemLegacyId({ id, source: "flair" });
	if (legacyId === null) {
		return false;
	}
	const item = await StoreItemModel.findOne(
		{ legacyId },
		{ currency: 1, currencyPrice: 1 }
	).lean<{ currency?: string; currencyPrice?: number }>();
	return item !== null && isPricedInGems(item);
}

async function storedFlair(flairId: string): Promise<PartLike> {
	const flair = findFlairItem(flairId);
	if (!flair) {
		throw rewardInvalid(`No flair item ${flairId}`);
	}
	// Its players get such a look as a store item, never as an unlock (#1630).
	if (flair.source.kind === "workshop") {
		throw rewardInvalid("A look players made cannot be in a door");
	}
	if (flair.season) {
		throw rewardInvalid(
			`${flair.name} is the reward of a season's Campaign contract and cannot be in a door`
		);
	}
	if (await isLookSoldForGems(flair.id)) {
		throw rewardInvalid("A look sold for gems cannot be in a door");
	}
	return { flairId: flair.id, kind: "flair" };
}

export interface DoorEditInput {
	flavour?: string;
	reason: string;
	reward: AdventRewardPart[];
}

/**
 * Replace what door `day` of `year` holds. Only until the door's UTC day
 * begins: the date check is part of the update's filter, so an edit cannot
 * land after players may have started opening the door.
 */
export async function editDoor(
	actor: StaffActor,
	year: number,
	day: number,
	input: DoorEditInput,
	now = new Date()
): Promise<AdventAdminCalendar> {
	const cal = await calendarOfYear(year);
	const door = cal?.doors.find((d) => d.day === day);
	if (!(cal && door)) {
		throw adventNotFound();
	}
	if (now.getTime() >= dayStart(door.date).getTime()) {
		throw doorLocked(day);
	}
	const reward = await storedReward(input.reward);
	const before = describeReward(await rewardViews(door.reward));
	const after = describeReward(await rewardViews(reward));
	const flavour = input.flavour ?? door.flavour ?? "";
	await withTransaction(async (session) => {
		const res = await AdventCalendarModel.updateOne(
			{
				_id: cal._id,
				doors: { $elemMatch: { date: { $gt: utcDayKey(now) }, day } },
			},
			{ $set: { "doors.$.flavour": flavour, "doors.$.reward": reward } },
			{ session }
		);
		if (res.matchedCount !== 1) {
			throw doorLocked(day);
		}
		await logStaffAction(
			actor,
			`edited advent calendar ${year} door ${day} (${door.date}): ${before} -> ${after}. Reason: ${input.reason}`,
			{ session }
		);
	});
	return await adminCalendar(year, now);
}

/**
 * Set (or with an empty list clear) the streak keepsake. Only until the last
 * door's UTC day begins, for the same reason as a door.
 */
export async function editStreakReward(
	actor: StaffActor,
	year: number,
	input: { reason: string; reward: AdventRewardPart[] },
	now = new Date()
): Promise<AdventAdminCalendar> {
	const cal = await calendarOfYear(year);
	const last = cal ? lastDoor(cal) : undefined;
	if (!(cal && last)) {
		throw adventNotFound();
	}
	if (now.getTime() >= dayStart(last.date).getTime()) {
		throw doorLocked(last.day);
	}
	const reward = await storedReward(input.reward);
	const before = describeReward(await rewardViews(cal.streakReward ?? []));
	const after = describeReward(await rewardViews(reward));
	await withTransaction(async (session) => {
		const res = await AdventCalendarModel.updateOne(
			{
				_id: cal._id,
				doors: {
					$elemMatch: { date: { $gt: utcDayKey(now) }, day: last.day },
				},
			},
			{ $set: { streakReward: reward } },
			{ session }
		);
		if (res.matchedCount !== 1) {
			throw doorLocked(last.day);
		}
		await logStaffAction(
			actor,
			`edited advent calendar ${year} streak keepsake: ${before} -> ${after}. Reason: ${input.reason}`,
			{ session }
		);
	});
	return await adminCalendar(year, now);
}
