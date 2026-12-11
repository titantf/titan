/**
 * Fort Fortune: a player's board and every move on it, as pure functions. The
 * server runs them inside its transactions with its own clock and random
 * numbers; the web's fixture mode runs the same ones, so the two can never
 * drift apart. A move that is not allowed throws `FortuneRuleError`. Zod
 * free: client bundles import it (the types of ./fortune are erased).
 */
import type {
	FortuneCheckInResult,
	FortuneMapState,
	FortuneOutcome,
	FortunePendingAttack,
	FortuneState,
} from "./fortune";
import {
	FORTUNE_BETS,
	FORTUNE_LANDMARKS_PER_MAP,
	FORTUNE_LAST_MAP,
	FORTUNE_RULES,
	FORTUNE_SPINS_PER_HOUR,
	fortuneMap,
} from "./fortune-catalog";
import { FortuneRuleError } from "./fortune-errors";
import type { FortuneLine } from "./fortune-rules";
import {
	addBonusSpins,
	fortuneCoins,
	fortuneMapCredits,
	fortuneMapXp,
	fortuneNextCost,
	fortuneRepairCost,
	nextSpinInSeconds,
	spendSpins,
	spinsAt,
	spinsFullInSeconds,
} from "./fortune-rules";
import type { RegenClock } from "./regen-clock";
import { nextUtcDay, utcDay } from "./utc-day";

/** One landmark as stored: by its position on the map, so ids can be renamed. */
export interface FortuneLandmarkCore {
	damaged: boolean;
	stage: number;
}

/** What the rules need of a board (the server's document holds more). */
export interface FortuneBoardCore {
	/** UTC day of the last check-in; null before the first. */
	checkInDay: string | null;
	coins: number;
	/** The landmarks of the map being built, first to fifth. */
	landmarks: FortuneLandmarkCore[];
	/** The map being built (a finished game stays on the last map). */
	mapIndex: number;
	/** Maps finished. */
	mapsDone: number;
	/** Ubers held. */
	shields: number;
	spins: RegenClock;
}

export const fortuneEmptyLandmarks = (): FortuneLandmarkCore[] =>
	Array.from({ length: FORTUNE_LANDMARKS_PER_MAP }, () => ({
		damaged: false,
		stage: 0,
	}));

/** A new player's board: the first map, a full tank, no coins. */
export const fortuneNewBoard = (now: number): FortuneBoardCore => ({
	checkInDay: null,
	coins: 0,
	landmarks: fortuneEmptyLandmarks(),
	mapIndex: 0,
	mapsDone: 0,
	shields: 0,
	spins: { at: now, count: FORTUNE_RULES.regenCap },
});

/* ---------------------------------- views --------------------------------- */

export const fortuneLevel = (mapsDone: number): number => mapsDone + 1;

/** All landmarks finished and none damaged. */
export const fortuneMapComplete = (
	landmarks: readonly FortuneLandmarkCore[]
): boolean =>
	landmarks.length === FORTUNE_LANDMARKS_PER_MAP &&
	landmarks.every((l) => l.stage >= FORTUNE_RULES.maxStage && !l.damaged);

/**
 * A board that finished what was the last playable map moves on to the next
 * one once more maps are playable (FORTUNE_PLAYABLE_MAPS was raised). Stars
 * stay the same: a finished map counts in full either way. Any other board
 * comes back as it is.
 */
export function fortuneCatchUp(core: FortuneBoardCore): FortuneBoardCore {
	const waiting =
		core.mapIndex < FORTUNE_LAST_MAP &&
		core.mapsDone > core.mapIndex &&
		fortuneMapComplete(core.landmarks);
	return waiting
		? {
				...core,
				landmarks: fortuneEmptyLandmarks(),
				mapIndex: core.mapIndex + 1,
			}
		: core;
}

/** Landmark stages built in total: every finished map before this one, plus this one's. */
export const fortuneStars = (
	mapIndex: number,
	landmarks: readonly FortuneLandmarkCore[]
): number =>
	mapIndex * FORTUNE_LANDMARKS_PER_MAP * FORTUNE_RULES.maxStage +
	landmarks.reduce((total, l) => total + l.stage, 0);

export function fortuneMapState(
	mapIndex: number,
	landmarks: readonly FortuneLandmarkCore[]
): FortuneMapState {
	const map = fortuneMap(mapIndex);
	return {
		complete: fortuneMapComplete(landmarks),
		index: mapIndex,
		landmarks: map.landmarks.map(({ id }, l) => {
			const { damaged, stage } = landmarks[l] ?? { damaged: false, stage: 0 };
			return {
				damaged,
				id,
				maxStage: FORTUNE_RULES.maxStage,
				nextCostCoins: fortuneNextCost(mapIndex, l, stage),
				repairCostCoins: damaged ? fortuneRepairCost(mapIndex, l, stage) : null,
				stage,
			};
		}),
		mapId: map.id,
	};
}

/** A target's map as the attacker sees it. */
export function fortuneTargetMap(
	mapIndex: number,
	landmarks: readonly FortuneLandmarkCore[]
): FortunePendingAttack["map"] {
	const map = fortuneMap(mapIndex);
	return {
		landmarks: map.landmarks.map(({ id }, l) => {
			const { damaged, stage } = landmarks[l] ?? { damaged: false, stage: 0 };
			return {
				attackable: stage > 0,
				damaged,
				id,
				maxStage: FORTUNE_RULES.maxStage,
				stage,
			};
		}),
		mapId: map.id,
	};
}

/** Everything of the state that comes from the board alone (the server adds hits, pending and the week). */
export function fortuneBoardState(
	core: FortuneBoardCore,
	now: number
): Omit<FortuneState, "hits" | "pending" | "week"> {
	const date = new Date(now);
	return {
		bets: [...FORTUNE_BETS],
		checkIn: {
			done: core.checkInDay === utcDay(date),
			nextAt: nextUtcDay(date).toISOString(),
			spins: FORTUNE_RULES.checkInSpins,
		},
		coins: core.coins,
		level: fortuneLevel(core.mapsDone),
		map: fortuneMapState(core.mapIndex, core.landmarks),
		serverTime: date.toISOString(),
		shields: { cap: FORTUNE_RULES.shieldCap, count: core.shields },
		spins: {
			cap: FORTUNE_RULES.regenCap,
			count: spinsAt(core.spins, now).count,
			fullInSeconds: spinsFullInSeconds(core.spins, now),
			nextInSeconds: nextSpinInSeconds(core.spins, now),
			perHour: FORTUNE_SPINS_PER_HOUR,
		},
		stars: fortuneStars(core.mapIndex, core.landmarks),
	};
}

/* ---------------------------------- spins --------------------------------- */

/** Takes the bet out of the tank. Throws `NO_SPINS`. */
export function fortuneSpendBet(
	core: FortuneBoardCore,
	bet: number,
	now: number
): FortuneBoardCore {
	if (spinsAt(core.spins, now).count < bet) {
		throw new FortuneRuleError("NO_SPINS");
	}
	return { ...core, spins: spendSpins(core.spins, bet, now) };
}

export interface FortuneSettled {
	/** Coins the line paid in total. */
	coins: number;
	core: FortuneBoardCore;
	outcome: FortuneOutcome;
}

/**
 * Pays a line to the board. Three rockets or knives start an attack or a
 * raid when `hasTarget` (the caller then stores the pending action); with
 * nobody to hit they pay coins instead.
 */
export function fortuneSettleLine(
	core: FortuneBoardCore,
	line: FortuneLine,
	bet: number,
	now: number,
	hasTarget: boolean
): FortuneSettled {
	const pay = (base: number, times = bet): FortuneSettled => {
		const coins = fortuneCoins(base, core.mapIndex, times);
		return {
			coins,
			core: { ...core, coins: core.coins + coins },
			outcome: { coins, kind: "coins" },
		};
	};
	switch (line.kind) {
		case "none":
			return { coins: 0, core, outcome: { kind: "none" } };
		case "coins":
			return pay(line.baseCoins);
		case "spins": {
			const before = spinsAt(core.spins, now).count;
			const spins = addBonusSpins(
				core.spins,
				FORTUNE_RULES.sandvichSpins * bet,
				now
			);
			return {
				coins: 0,
				core: { ...core, spins },
				outcome: { kind: "spins", spins: spins.count - before },
			};
		}
		case "shield": {
			const added = Math.min(bet, FORTUNE_RULES.shieldCap - core.shields);
			const coins = fortuneCoins(
				FORTUNE_RULES.shieldFullCoins,
				core.mapIndex,
				bet - added
			);
			return {
				coins,
				core: {
					...core,
					coins: core.coins + coins,
					shields: core.shields + added,
				},
				outcome: { added: added > 0, kind: "shield" },
			};
		}
		case "attack":
			return hasTarget
				? { coins: 0, core, outcome: { kind: "attack" } }
				: pay(FORTUNE_RULES.attackNoTargetCoins);
		case "raid":
			return hasTarget
				? { coins: 0, core, outcome: { kind: "raid" } }
				: pay(FORTUNE_RULES.raidNoTargetCoins);
		default:
			return line satisfies never;
	}
}

/** The daily bonus. Throws `ALREADY_CHECKED_IN` on the same UTC day. */
export function fortuneCheckIn(
	core: FortuneBoardCore,
	now: number
): { core: FortuneBoardCore; spins: FortuneCheckInResult["spins"] } {
	const day = utcDay(new Date(now));
	if (core.checkInDay === day) {
		throw new FortuneRuleError("ALREADY_CHECKED_IN");
	}
	const before = spinsAt(core.spins, now).count;
	const spins = addBonusSpins(core.spins, FORTUNE_RULES.checkInSpins, now);
	return {
		core: { ...core, checkInDay: day, spins },
		spins: spins.count - before,
	};
}

/* ---------------------------------- build --------------------------------- */

export interface FortuneBuilt {
	core: FortuneBoardCore;
	/** Credits (cents) of the finished map before the weekly cap; 0 when none are due. */
	creditsCents: number;
	/** The map this call finished; null when it finished none. */
	finishedMapIndex: number | null;
	/** True when `finishedMapIndex` was finished for the first time (its reward is due). */
	firstFinish: boolean;
	spentCoins: number;
	/** The landmark's stage after the call. */
	stage: number;
	/** The landmark's stage before the call. */
	stageBefore: number;
	/** XP of the finished map; 0 when none is due. */
	xp: number;
}

function landmarkAt(
	core: FortuneBoardCore,
	landmarkIndex: number
): FortuneLandmarkCore {
	const landmark = core.landmarks[landmarkIndex];
	if (!landmark) {
		throw new FortuneRuleError("LANDMARK_NOT_FOUND");
	}
	return landmark;
}

/** Pays for a change to one landmark and moves on to the next map when this one is finished. */
function payAndPlace(
	core: FortuneBoardCore,
	landmarkIndex: number,
	next: FortuneLandmarkCore,
	cost: number
): FortuneBuilt {
	if (core.coins < cost) {
		throw new FortuneRuleError("NO_COINS");
	}
	const landmarks = core.landmarks.map((l, i) =>
		i === landmarkIndex ? next : l
	);
	const placed = { ...core, coins: core.coins - cost, landmarks };
	const built = {
		creditsCents: 0,
		finishedMapIndex: null,
		firstFinish: false,
		spentCoins: cost,
		stage: next.stage,
		stageBefore: landmarkAt(core, landmarkIndex).stage,
		xp: 0,
	};
	if (!fortuneMapComplete(landmarks)) {
		return { ...built, core: placed };
	}
	const firstFinish = core.mapsDone <= core.mapIndex;
	const mapsDone = Math.max(core.mapsDone, core.mapIndex + 1);
	const last = core.mapIndex >= FORTUNE_LAST_MAP;
	return {
		...built,
		core: {
			...placed,
			landmarks: last ? landmarks : fortuneEmptyLandmarks(),
			mapIndex: last ? core.mapIndex : core.mapIndex + 1,
			mapsDone,
		},
		creditsCents: firstFinish ? fortuneMapCredits(core.mapIndex) : 0,
		finishedMapIndex: core.mapIndex,
		firstFinish,
		xp: firstFinish ? fortuneMapXp(core.mapIndex) : 0,
	};
}

/**
 * The reward of a build or repair: null unless it finished a map for the
 * first time. `paidCents` is what the weekly credit cap let through.
 */
export const fortuneReward = (built: FortuneBuilt, paidCents: number) =>
	built.firstFinish
		? {
				cappedCents: built.creditsCents - paidCents,
				creditsCents: paidCents,
				xp: built.xp,
			}
		: null;

/** Builds the next stage of a landmark. */
export function fortuneBuild(
	core: FortuneBoardCore,
	landmarkIndex: number
): FortuneBuilt {
	const landmark = landmarkAt(core, landmarkIndex);
	if (landmark.damaged) {
		throw new FortuneRuleError("LANDMARK_DAMAGED");
	}
	const cost = fortuneNextCost(core.mapIndex, landmarkIndex, landmark.stage);
	if (cost === null) {
		throw new FortuneRuleError("LANDMARK_FINISHED");
	}
	return payAndPlace(
		core,
		landmarkIndex,
		{ damaged: false, stage: landmark.stage + 1 },
		cost
	);
}

/** Repairs a damaged landmark; its stage stays. */
export function fortuneRepair(
	core: FortuneBoardCore,
	landmarkIndex: number
): FortuneBuilt {
	const landmark = landmarkAt(core, landmarkIndex);
	if (!landmark.damaged) {
		throw new FortuneRuleError("LANDMARK_NOT_DAMAGED");
	}
	return payAndPlace(
		core,
		landmarkIndex,
		{ damaged: false, stage: landmark.stage },
		fortuneRepairCost(core.mapIndex, landmarkIndex, landmark.stage)
	);
}
