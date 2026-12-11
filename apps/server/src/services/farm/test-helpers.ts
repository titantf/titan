// Shared setup of the farm tests: players with profiles, fixed RNGs, plots
// moved to a state, follows of a given age, and the ledger.
import type { FarmCropId } from "@hype/contracts/farm-catalog";
import { FARM_CROPS, FARM_RULES } from "@hype/contracts/farm-catalog";
import {
	FarmPlotModel,
	FollowModel,
	LedgerEntryModel,
	mongoose,
	ProfileModel,
} from "@hype/db";
import type { Oid } from "../commerce/test-helpers";
import { makeUser } from "../commerce/test-helpers";
import type { FarmOptions } from "./farm";
import type { FarmRng } from "./rolls";

export const DAY_MS = 86_400_000;
/** Wednesday 2 Dec 2026, 10:00 UTC. */
export const T0 = new Date(Date.UTC(2026, 11, 2, 10, 0, 0));
export const at = (ms: number) => new Date(T0.getTime() + ms);

/** Every roll lands on its luckiest outcome (seed back, item drop, first seed). */
export const LUCKY: FarmRng = { float: () => 0, int: (min) => min };
/** Every roll lands on its unluckiest outcome. */
export const UNLUCKY: FarmRng = {
	float: () => 0.999_999,
	int: (_min, max) => max - 1,
};

export const opts = (now: Date, rng: FarmRng = UNLUCKY): FarmOptions => ({
	now,
	rng,
});

export async function player(credits = 0) {
	const userId = await makeUser({ credits });
	const steamId =
		(await ProfileModel.findOne({ userId }, { steamId: 1 }).lean())?.steamId ??
		"";
	return { id: String(userId), steamId, userId };
}

export const plotOf = (userId: Oid) => FarmPlotModel.findOne({ userId }).lean();

/** Give seeds and drips directly (setup only; the rules are under test elsewhere). */
export async function stock(
	userId: Oid,
	fields: {
		crop?: { cropId: FarmCropId; water: number } | null;
		drips?: number;
		seeds?: Partial<Record<FarmCropId, number>>;
	},
	now = T0
) {
	const steamId =
		(await ProfileModel.findOne({ userId }, { steamId: 1 }).lean())?.steamId ??
		"";
	const set: Record<string, unknown> = { dripsAt: now };
	// A plot inserted here starts with a full meter like a real new plot
	// (newPlotFields), not the schema's 0: a friend's own drips stay theirs.
	const insert: Record<string, unknown> = { steamId, userId };
	if (fields.drips === undefined) {
		insert.drips = FARM_RULES.regenCap;
	} else {
		set.drips = fields.drips;
	}
	if (fields.seeds) {
		set.seeds = fields.seeds;
	}
	if (fields.crop !== undefined) {
		set.crop = fields.crop
			? {
					...fields.crop,
					plantedAt: now,
					runId: new mongoose.Types.ObjectId(),
				}
			: null;
	}
	await FarmPlotModel.updateOne(
		{ userId },
		{
			$set: set,
			$setOnInsert: insert,
		},
		{ upsert: true }
	);
}

/** A ripe crop of `cropId` on the plot. */
export const ripe = (userId: Oid, cropId: FarmCropId, now = T0) =>
	stock(
		userId,
		{
			crop: {
				cropId,
				water: FARM_CROPS.find((c) => c.id === cropId)?.water ?? 0,
			},
		},
		now
	);

/** `a` follows `b` since `daysAgo` days before `now`. */
export const follow = (a: Oid, b: Oid, daysAgo: number, now = T0) =>
	FollowModel.create({
		createdAt: new Date(now.getTime() - daysAgo * DAY_MS),
		followeeId: b,
		followerId: a,
	});

/** Follows both ways, `daysAgo` old. */
export async function befriend(a: Oid, b: Oid, daysAgo: number, now = T0) {
	await follow(a, b, daysAgo, now);
	await follow(b, a, daysAgo, now);
}

export const ledger = (userId: Oid, reason: string) =>
	LedgerEntryModel.find({ reason, userId }).lean();

export const creditsOf = async (userId: Oid) =>
	(await ProfileModel.findOne({ userId }, { credits: 1 }).lean())?.credits ?? 0;
