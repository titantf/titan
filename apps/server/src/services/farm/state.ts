// The player's farm as the website and the game see it (`FarmState`), built
// from the plot, the week's paid credits and the server's clock only.
import type { FarmCropState, FarmState } from "@hype/contracts/farm";
import {
	dripsAt,
	FARM_RULES,
	FARM_STAGES,
	farmCrop,
	farmDay,
	farmProgress,
	farmStage,
	farmWeekState,
	fullInSeconds,
	nextDripInSeconds,
	nextUtcDay,
} from "@hype/contracts/farm-catalog";
import type { Plot, PlotCrop, Session } from "./plot";
import { clockOf, seedBag } from "./plot";
import { paidThisWeek } from "./weekly-pay";

export function cropState(crop: PlotCrop): FarmCropState {
	const def = farmCrop(crop.cropId);
	const stage = farmStage(crop.water, def.water);
	return {
		id: def.id,
		name: def.name,
		need: Math.max(0, def.water - crop.water),
		plantedAt: crop.plantedAt.toISOString(),
		progress: farmProgress(crop.water, def.water),
		stage,
		stageName: FARM_STAGES[stage],
		water: crop.water,
		waterNeeded: def.water,
	};
}

/** True once the crop has all the water it needs (a plain boolean: callers
 * check for a missing crop themselves, so a type guard would narrow to never). */
export const isRipe = (crop: PlotCrop | null): boolean =>
	crop !== null && crop.water >= farmCrop(crop.cropId).water;

const countToday = (day: string, count: number, now: Date) =>
	day === farmDay(now) ? count : 0;

export function farmState(plot: Plot, paidCents: number, now: Date): FarmState {
	const ms = now.getTime();
	const clock = dripsAt(clockOf(plot), ms);
	return {
		bonusCap: FARM_RULES.bonusCap,
		canHarvest: isRipe(plot.crop),
		checkIn: {
			done: plot.checkInDay === farmDay(now),
			nextAt: nextUtcDay(now).toISOString(),
		},
		crop: plot.crop ? cropState(plot.crop) : null,
		dripCap: FARM_RULES.regenCap,
		drips: clock.drips,
		finds: {
			perDay: FARM_RULES.playFindsPerDay,
			today: countToday(plot.findDay, plot.findCount, now),
		},
		friends: {
			perDay: FARM_RULES.friendsPerDay,
			today: countToday(plot.friendDay, plot.friendCount, now),
		},
		fullInSeconds: fullInSeconds(clock, ms),
		harvests: plot.harvests,
		nextDripInSeconds: nextDripInSeconds(clock, ms),
		seeds: seedBag(plot),
		serverTime: now.toISOString(),
		week: farmWeekState(paidCents, now),
	};
}

/** `farmState` with the week's paid credits read from the database. */
export async function loadFarmState(
	plot: Plot,
	now: Date,
	session?: Session
): Promise<FarmState> {
	return farmState(plot, await paidThisWeek(plot.userId, now, session), now);
}
