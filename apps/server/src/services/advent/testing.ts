// Shared helpers of the advent test suites (test-only; never imported by the app).
import { ADVENT_DOORS } from "@hype/contracts/advent-rules";
import {
	AdventCalendarModel,
	AdventClaimModel,
	GamePlaytimeDayModel,
	InventoryItemModel,
	LedgerEntryModel,
	mongoose,
	ProfileModel,
	ServerPlaytimeModel,
	StoreItemModel,
} from "@hype/db";

import { calendarFields } from "./calendar";
import type { PartLike } from "./rules";
import { addDays, DAY_MS, dayStart, utcDayKey } from "./rules";
import type { AdventViewerRef } from "./state";

export const CREDITS_DOOR: PartLike[] = [{ amount: 1000, kind: "credits" }];

let seq = 0;

/** A player with a profile and `totalHours` of all-time play. */
export async function makePlayer({
	totalHours = 20,
}: {
	totalHours?: number;
} = {}): Promise<AdventViewerRef> {
	seq += 1;
	const userId = new mongoose.Types.ObjectId();
	const steamId = String(76_561_198_300_000_000n + BigInt(seq));
	await ProfileModel.create({ steamId, userId });
	if (totalHours > 0) {
		await ServerPlaytimeModel.create({
			steamId,
			total: Math.round(totalHours * 3600),
			userId,
		});
	}
	return { steamId, userId: String(userId) };
}

/** Set the play time bucket of one UTC day (`afk` seconds are on top). */
export async function setPlayed(
	steamId: string,
	day: string,
	activeSeconds: number,
	afk = 0
): Promise<void> {
	await GamePlaytimeDayModel.updateOne(
		{ day, steamId },
		{
			$set: {
				afk,
				expiresAt: new Date(dayStart(day).getTime() + 40 * DAY_MS),
				red: activeSeconds + afk,
				total: activeSeconds + afk,
			},
		},
		{ upsert: true }
	);
}

/**
 * Replace every calendar with one whose door 1 is on `firstDate`. `rewards`
 * sets single doors by number; the rest hold 10.00 credits.
 */
export async function makeCalendar(input: {
	firstDate: string;
	liveAt: Date;
	rewards?: Record<number, PartLike[]>;
	streakReward?: PartLike[];
	year?: number;
}) {
	await AdventCalendarModel.deleteMany({});
	await AdventClaimModel.deleteMany({});
	const fields = calendarFields({
		firstDate: input.firstDate,
		liveAt: input.liveAt,
		plan: {
			missingItems: [],
			rewards: Array.from({ length: ADVENT_DOORS }, (_, i) => ({
				flavour: `Flavour of door ${i + 1}`,
				reward: input.rewards?.[i + 1] ?? CREDITS_DOOR,
			})),
		},
		year: input.year ?? 2026,
	});
	return await AdventCalendarModel.create({
		...fields,
		streakReward: input.streakReward ?? [],
	});
}

/**
 * A calendar around the real clock, for tests that go through HTTP (the
 * routes read the real time): today is door `todayDoor`, and it went live
 * `liveDaysAgo` UTC days ago at 00:00.
 */
export function makeCalendarAroundNow(input: {
	liveDaysAgo: number;
	rewards?: Record<number, PartLike[]>;
	streakReward?: PartLike[];
	todayDoor: number;
}) {
	const today = utcDayKey(new Date());
	return makeCalendar({
		firstDate: addDays(today, -(input.todayDoor - 1)),
		liveAt: dayStart(addDays(today, -input.liveDaysAgo)),
		rewards: input.rewards,
		streakReward: input.streakReward,
	});
}

export async function makeItem(
	name: string,
	extra: Record<string, unknown> = {}
) {
	return await StoreItemModel.create({
		function: "Chest",
		name,
		price: 0,
		quality: "Rare",
		type: "Chest",
		...extra,
	});
}

/** Balances, ledger sums and inventory rows of a player, for conservation checks. */
export async function holdings(viewer: AdventViewerRef) {
	const [profile, ledger, inventory, claims] = await Promise.all([
		ProfileModel.findOne({ userId: viewer.userId }).lean(),
		LedgerEntryModel.find({ userId: viewer.userId }).lean(),
		InventoryItemModel.find({ userId: viewer.userId }).lean(),
		AdventClaimModel.find({ userId: viewer.userId }).lean(),
	]);
	const sum = (currency: string) =>
		ledger
			.filter((row) => row.currency === currency)
			.reduce((total, row) => total + row.delta, 0);
	return {
		balances: {
			credits: profile?.credits ?? 0,
			gems: profile?.gems ?? 0,
			luckycoins: profile?.luckycoins ?? 0,
		},
		claims,
		inventory,
		ledger,
		ledgerSums: {
			credits: sum("credits"),
			gems: sum("gems"),
			luckycoins: sum("luckycoins"),
		},
	};
}
