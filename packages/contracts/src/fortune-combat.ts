/**
 * Fort Fortune: attacks and raids as pure functions, on the boards of
 * ./fortune-board. The server runs them inside its transactions; the web's
 * fixture mode runs the same ones. A move that is not allowed throws
 * `FortuneRuleError`. Zod free: client bundles import it.
 */
import type { FortuneBoardCore, FortuneLandmarkCore } from "./fortune-board";
import { FORTUNE_RULES } from "./fortune-catalog";
import { FortuneRuleError } from "./fortune-errors";
import { fortuneCoins } from "./fortune-rules";

/* --------------------------------- attack --------------------------------- */

export interface FortuneStruck {
	/** An Uber took the hit: nothing on the map changed. */
	blocked: boolean;
	damagedAfter: boolean;
	landmarks: FortuneLandmarkCore[];
	shields: number;
	stageAfter: number;
}

/**
 * An attack on one landmark of a target. An Uber blocks it and is used up.
 * Otherwise a standing landmark is damaged, and one already damaged loses a
 * stage (at stage 0 nothing is left to repair). Throws `NOT_ATTACKABLE` for a
 * landmark with nothing built.
 */
export function fortuneStrike(
	target: Pick<FortuneBoardCore, "landmarks" | "shields">,
	landmarkIndex: number
): FortuneStruck {
	const landmark = target.landmarks[landmarkIndex];
	if (!landmark) {
		throw new FortuneRuleError("LANDMARK_NOT_FOUND");
	}
	if (landmark.stage <= 0) {
		throw new FortuneRuleError("NOT_ATTACKABLE");
	}
	if (target.shields > 0) {
		return {
			blocked: true,
			damagedAfter: landmark.damaged,
			landmarks: [...target.landmarks],
			shields: target.shields - 1,
			stageAfter: landmark.stage,
		};
	}
	const stage = landmark.damaged ? landmark.stage - 1 : landmark.stage;
	const after = { damaged: stage > 0, stage };
	return {
		blocked: false,
		damagedAfter: after.damaged,
		landmarks: target.landmarks.map((l, i) =>
			i === landmarkIndex ? after : l
		),
		shields: target.shields,
		stageAfter: stage,
	};
}

/** Coins an attack pays the attacker: the full amount for a hit, the smaller one when blocked. */
export const fortuneAttackCoins = (
	blocked: boolean,
	attackerMapIndex: number,
	bet: number
): number =>
	fortuneCoins(
		blocked ? FORTUNE_RULES.attackBlockedCoins : FORTUNE_RULES.attackHitCoins,
		attackerMapIndex,
		bet
	);

/* ---------------------------------- raid ---------------------------------- */

export interface FortuneCrateOpened {
	/** Coins in the crate just opened (0 = empty). */
	coins: number;
	/** True after the last pick. */
	done: boolean;
	/** Spots opened so far, this one included, in order. */
	opened: number[];
	picksLeft: number;
	/** Running total of the raid. */
	totalCoins: number;
}

/**
 * Opens one crate of a raid. `crates` are the amounts the server committed
 * before the first pick, by spot. Throws `CRATE_OPENED` for a spot opened
 * before.
 */
export function fortuneOpenCrate(
	crates: readonly number[],
	openedBefore: readonly number[],
	spot: number
): FortuneCrateOpened {
	const coins = crates[spot];
	if (coins === undefined || openedBefore.includes(spot)) {
		throw new FortuneRuleError("CRATE_OPENED");
	}
	const opened = [...openedBefore, spot];
	const picksLeft = Math.max(0, FORTUNE_RULES.raidPicks - opened.length);
	return {
		coins,
		done: picksLeft === 0,
		opened,
		picksLeft,
		totalCoins: opened.reduce((total, s) => total + (crates[s] ?? 0), 0),
	};
}
