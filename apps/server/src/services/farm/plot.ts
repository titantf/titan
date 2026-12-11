// The player's plot: load (created on first use), and the one conditional
// write every farm action goes through. Plain data in, plain data out; the
// rules live in @hype/contracts/farm-catalog and ./actions.
import type { DripClock, FarmCropId } from "@hype/contracts/farm-catalog";
import { FARM_CROP_IDS, FARM_RULES } from "@hype/contracts/farm-catalog";
import { FarmPlotModel, mongoose, ProfileModel } from "@hype/db";

import { FARM_ERRORS } from "./errors";

export type ObjectId = mongoose.Types.ObjectId;
export type Session = mongoose.ClientSession;

export interface PlotCrop {
	cropId: FarmCropId;
	plantedAt: Date;
	runId: ObjectId;
	water: number;
}

export interface Plot {
	_id: ObjectId;
	checkInDay: string;
	crop: PlotCrop | null;
	drips: number;
	dripsAt: Date;
	findCount: number;
	findDay: string;
	friendCount: number;
	friendDay: string;
	harvests: number;
	playSeconds: number;
	seeds: Partial<Record<FarmCropId, number>>;
	steamId: string;
	userId: ObjectId;
	v: number;
}

/** A new plot starts with a full meter and one Sentry Squash seed. */
export const STARTER_SEEDS: Readonly<Partial<Record<FarmCropId, number>>> = {
	squash: 1,
};

export const toObjectId = (id: string | ObjectId): ObjectId =>
	typeof id === "string" ? new mongoose.Types.ObjectId(id) : id;

export const clockOf = (plot: Pick<Plot, "drips" | "dripsAt">): DripClock => ({
	at: plot.dripsAt.getTime(),
	drips: plot.drips,
});

export const seedCount = (plot: Pick<Plot, "seeds">, id: FarmCropId): number =>
	plot.seeds[id] ?? 0;

/** Every crop id with its count (0 for none). */
export const seedBag = (
	plot: Pick<Plot, "seeds">
): Record<FarmCropId, number> =>
	Object.fromEntries(
		FARM_CROP_IDS.map((id) => [id, seedCount(plot, id)])
	) as Record<FarmCropId, number>;

/** Fields a fresh plot is inserted with. */
export function newPlotFields(steamId: string, now: Date) {
	return {
		drips: FARM_RULES.regenCap,
		dripsAt: now,
		seeds: { ...STARTER_SEEDS },
		steamId,
	};
}

/** The plot of a user, created on first use. Throws PROFILE_NOT_FOUND. */
export async function loadPlot(
	userId: ObjectId,
	session: Session,
	now: Date
): Promise<Plot> {
	const existing = await FarmPlotModel.findOne(
		{ userId },
		{},
		{ session }
	).lean<Plot>();
	if (existing) {
		return existing;
	}
	const profile = await ProfileModel.findOne(
		{ userId },
		{ steamId: 1 },
		{ session }
	).lean<{ steamId: string }>();
	if (!profile?.steamId) {
		throw FARM_ERRORS.profileNotFound();
	}
	const created = await FarmPlotModel.findOneAndUpdate(
		{ userId },
		{ $setOnInsert: { ...newPlotFields(profile.steamId, now), userId } },
		{ returnDocument: "after", session, upsert: true }
	).lean<Plot>();
	if (!created) {
		throw FARM_ERRORS.busy();
	}
	return created;
}

/** A read-only plot (no row written): what a player who never farmed sees. */
export async function peekPlot(
	userId: ObjectId,
	now: Date
): Promise<Plot | null> {
	const existing = await FarmPlotModel.findOne({ userId }).lean<Plot>();
	if (existing) {
		return existing;
	}
	const profile = await ProfileModel.findOne({ userId }, { steamId: 1 }).lean<{
		steamId: string;
	}>();
	if (!profile?.steamId) {
		return null;
	}
	return {
		_id: new mongoose.Types.ObjectId(),
		checkInDay: "",
		crop: null,
		findCount: 0,
		findDay: "",
		friendCount: 0,
		friendDay: "",
		harvests: 0,
		playSeconds: 0,
		userId,
		v: 0,
		...newPlotFields(profile.steamId, now),
	};
}

export interface PlotChanges {
	$inc?: Record<string, number>;
	$set?: Record<string, unknown>;
}

/**
 * Write a plot change, conditional on the version that was read. Inside the
 * caller's transaction a concurrent writer surfaces as a write conflict that
 * `withTransaction` retries; a stale version outside one is FARM_BUSY.
 * Returns the plot after the change.
 */
export async function savePlot(
	plot: Plot,
	changes: PlotChanges,
	session: Session,
	/** Extra conditions (the harvest's state flip names the crop it collects). */
	guard: Record<string, unknown> = {}
): Promise<Plot> {
	const after = await FarmPlotModel.findOneAndUpdate(
		{ ...guard, _id: plot._id, v: plot.v },
		{
			...(changes.$set ? { $set: changes.$set } : {}),
			$inc: { ...changes.$inc, v: 1 },
		},
		{ returnDocument: "after", session }
	).lean<Plot>();
	if (!after) {
		throw FARM_ERRORS.busy();
	}
	return after;
}

/** `$set` fields for a drip clock. */
export const clockFields = (clock: DripClock) => ({
	drips: clock.drips,
	dripsAt: new Date(clock.at),
});
