// Fort Fortune's board moves: paying a line, the daily bonus, building and
// repairing to the next map, an attack on a landmark and the crates of a
// raid. Every refusal is a FortuneRuleError with its code.
import { describe, expect, test } from "bun:test";
import type { FortuneBoardCore } from "./fortune-board";
import {
	fortuneBoardState,
	fortuneBuild,
	fortuneCatchUp,
	fortuneCheckIn,
	fortuneEmptyLandmarks,
	fortuneMapComplete,
	fortuneMapState,
	fortuneNewBoard,
	fortuneRepair,
	fortuneReward,
	fortuneSettleLine,
	fortuneSpendBet,
	fortuneStars,
	fortuneTargetMap,
} from "./fortune-board";
import {
	FORTUNE_LANDMARKS_PER_MAP,
	FORTUNE_LAST_MAP,
	FORTUNE_RULES,
	fortuneMap,
} from "./fortune-catalog";
import {
	fortuneAttackCoins,
	fortuneOpenCrate,
	fortuneStrike,
} from "./fortune-combat";
import type { FortuneErrorCode } from "./fortune-errors";
import {
	FORTUNE_ERROR_CODES,
	FORTUNE_ERRORS,
	FortuneRuleError,
} from "./fortune-errors";
import {
	fortuneCoins,
	fortuneMapCredits,
	fortuneMapXp,
	fortuneStageCost,
} from "./fortune-rules";

const T0 = Date.UTC(2026, 11, 9, 10, 0, 0);
const DAY = 86_400_000;

const board = (over: Partial<FortuneBoardCore> = {}): FortuneBoardCore => ({
	...fortuneNewBoard(T0),
	...over,
});
const stages = (...list: number[]) =>
	list.map((stage) => ({ damaged: false, stage }));

function codeOf(run: () => unknown): FortuneErrorCode | "no error" {
	try {
		run();
	} catch (error) {
		if (error instanceof FortuneRuleError) {
			return error.code;
		}
		throw error;
	}
	return "no error";
}

describe("errors", () => {
	test("every code has a status and a sentence ready to show", () => {
		expect(FORTUNE_ERROR_CODES.length).toBeGreaterThan(10);
		for (const code of FORTUNE_ERROR_CODES) {
			const { message, status } = FORTUNE_ERRORS[code];
			expect([400, 403, 404, 409]).toContain(status);
			expect(message.length).toBeGreaterThan(8);
			expect(message).not.toContain("\u2014");
		}
		const error = new FortuneRuleError("NO_SPINS");
		expect(error.status).toBe(409);
		expect(error.message).toBe(FORTUNE_ERRORS.NO_SPINS.message);
	});
});

describe("a new board", () => {
	test("starts on the first map with a full tank and nothing else", () => {
		const state = fortuneBoardState(fortuneNewBoard(T0), T0);
		expect(state.coins).toBe(0);
		expect(state.level).toBe(1);
		expect(state.stars).toBe(0);
		expect(state.spins).toEqual({
			cap: 40,
			count: 40,
			fullInSeconds: 0,
			nextInSeconds: null,
			perHour: 6,
		});
		expect(state.shields).toEqual({ cap: 3, count: 0 });
		expect(state.bets).toEqual([1, 2, 3, 5]);
		expect(state.checkIn).toEqual({
			done: false,
			nextAt: "2026-12-10T00:00:00.000Z",
			spins: 15,
		});
		expect(state.serverTime).toBe("2026-12-09T10:00:00.000Z");
		expect(state.map.mapId).toBe("2fort");
		expect(state.map.complete).toBe(false);
		expect(state.map.landmarks).toHaveLength(5);
		expect(state.map.landmarks[0]).toEqual({
			damaged: false,
			id: "red-fort",
			maxStage: 3,
			nextCostCoins: 200,
			repairCostCoins: null,
			stage: 0,
		});
	});
});

describe("spins", () => {
	test("a bet leaves the tank, and a bet above it is refused", () => {
		const spent = fortuneSpendBet(board(), 5, T0);
		expect(spent.spins.count).toBe(35);
		const low = board({ spins: { at: T0, count: 2 } });
		expect(codeOf(() => fortuneSpendBet(low, 3, T0))).toBe("NO_SPINS");
		expect(fortuneSpendBet(low, 2, T0).spins.count).toBe(0);
		// Spins the timer added since the last write count.
		expect(fortuneSpendBet(low, 3, T0 + 10 * 60_000).spins.count).toBe(0);
	});

	test("nothing, coins and Sandviches pay what the tables say times the bet", () => {
		const start = board({ coins: 10, mapIndex: 1, mapsDone: 1 });
		const none = fortuneSettleLine(start, { kind: "none" }, 3, T0, true);
		expect(none).toEqual({ coins: 0, core: start, outcome: { kind: "none" } });
		const coins = fortuneSettleLine(
			start,
			{ baseCoins: 70, kind: "coins" },
			3,
			T0,
			true
		);
		expect(coins.coins).toBe(fortuneCoins(70, 1, 3));
		expect(coins.coins).toBe(273);
		expect(coins.core.coins).toBe(283);
		expect(coins.outcome).toEqual({ coins: 273, kind: "coins" });
		const low = { ...start, spins: { at: T0, count: 4 } };
		const spins = fortuneSettleLine(low, { kind: "spins" }, 2, T0, true);
		expect(spins.outcome).toEqual({ kind: "spins", spins: 50 });
		expect(spins.core.spins.count).toBe(54);
		expect(spins.coins).toBe(0);
	});

	test("Sandvich spins stop at the bonus cap and say what was really added", () => {
		const nearFull = board({ spins: { at: T0, count: 110 } });
		const settled = fortuneSettleLine(nearFull, { kind: "spins" }, 5, T0, true);
		expect(settled.core.spins.count).toBe(FORTUNE_RULES.bonusCap);
		expect(settled.outcome).toEqual({ kind: "spins", spins: 10 });
	});

	test("Ubers fill up to three, and what does not fit pays coins", () => {
		const one = fortuneSettleLine(board(), { kind: "shield" }, 1, T0, true);
		expect(one.core.shields).toBe(1);
		expect(one.coins).toBe(0);
		expect(one.outcome).toEqual({ added: true, kind: "shield" });
		const over = fortuneSettleLine(
			board({ shields: 2 }),
			{ kind: "shield" },
			5,
			T0,
			true
		);
		expect(over.core.shields).toBe(3);
		expect(over.coins).toBe(4 * FORTUNE_RULES.shieldFullCoins);
		expect(over.outcome).toEqual({ added: true, kind: "shield" });
		const full = fortuneSettleLine(
			board({ shields: 3 }),
			{ kind: "shield" },
			2,
			T0,
			true
		);
		expect(full.core.shields).toBe(3);
		expect(full.coins).toBe(600);
		expect(full.core.coins).toBe(600);
		expect(full.outcome).toEqual({ added: false, kind: "shield" });
	});

	test("rockets and knives start an action, or pay coins when nobody can be hit", () => {
		const start = board();
		for (const kind of ["attack", "raid"] as const) {
			const started = fortuneSettleLine(start, { kind }, 2, T0, true);
			expect(started).toEqual({ coins: 0, core: start, outcome: { kind } });
		}
		const noAttack = fortuneSettleLine(start, { kind: "attack" }, 2, T0, false);
		expect(noAttack.outcome).toEqual({ coins: 800, kind: "coins" });
		expect(noAttack.core.coins).toBe(800);
		const noRaid = fortuneSettleLine(start, { kind: "raid" }, 1, T0, false);
		expect(noRaid.outcome).toEqual({ coins: 600, kind: "coins" });
	});

	test("the check-in pays once per UTC day", () => {
		const low = board({ spins: { at: T0, count: 3 } });
		const first = fortuneCheckIn(low, T0);
		expect(first.spins).toBe(15);
		expect(first.core.spins.count).toBe(18);
		expect(first.core.checkInDay).toBe("2026-12-09");
		expect(fortuneBoardState(first.core, T0).checkIn.done).toBe(true);
		const lateSameDay = Date.UTC(2026, 11, 9, 23, 59, 59);
		expect(codeOf(() => fortuneCheckIn(first.core, lateSameDay))).toBe(
			"ALREADY_CHECKED_IN"
		);
		const nextDay = Date.UTC(2026, 11, 10, 0, 0, 0);
		expect(fortuneCheckIn(first.core, nextDay).core.checkInDay).toBe(
			"2026-12-10"
		);
		expect(fortuneBoardState(first.core, nextDay).checkIn.done).toBe(false);
	});

	test("a check-in at the bonus cap adds nothing but still counts", () => {
		const full = board({ spins: { at: T0, count: FORTUNE_RULES.bonusCap } });
		const result = fortuneCheckIn(full, T0 + DAY);
		expect(result.spins).toBe(0);
		expect(result.core.spins.count).toBe(FORTUNE_RULES.bonusCap);
		expect(result.core.checkInDay).toBe("2026-12-10");
	});
});

describe("building", () => {
	test("a stage costs its price and adds a star", () => {
		const built = fortuneBuild(board({ coins: 500 }), 0);
		expect(built.spentCoins).toBe(200);
		expect(built.stage).toBe(1);
		expect(built.stageBefore).toBe(0);
		expect(built.core.coins).toBe(300);
		expect(built.finishedMapIndex).toBeNull();
		expect(built.xp).toBe(0);
		expect(fortuneStars(built.core.mapIndex, built.core.landmarks)).toBe(1);
	});

	test("refusals: no coins, finished, damaged, no such landmark", () => {
		expect(codeOf(() => fortuneBuild(board({ coins: 199 }), 0))).toBe(
			"NO_COINS"
		);
		const done = board({ coins: 99_999, landmarks: stages(3, 0, 0, 0, 0) });
		expect(codeOf(() => fortuneBuild(done, 0))).toBe("LANDMARK_FINISHED");
		const hurt = board({
			coins: 99_999,
			landmarks: [{ damaged: true, stage: 1 }, ...stages(0, 0, 0, 0)],
		});
		expect(codeOf(() => fortuneBuild(hurt, 0))).toBe("LANDMARK_DAMAGED");
		expect(codeOf(() => fortuneBuild(done, 5))).toBe("LANDMARK_NOT_FOUND");
		expect(codeOf(() => fortuneBuild(done, -1))).toBe("LANDMARK_NOT_FOUND");
		expect(codeOf(() => fortuneRepair(done, 0))).toBe("LANDMARK_NOT_DAMAGED");
		expect(codeOf(() => fortuneRepair(done, 9))).toBe("LANDMARK_NOT_FOUND");
	});

	test("a repair costs its share, keeps the stage and clears the damage", () => {
		const hurt = board({
			coins: 400,
			landmarks: [{ damaged: true, stage: 3 }, ...stages(0, 0, 0, 0)],
		});
		expect(fortuneMapState(0, hurt.landmarks).landmarks[0]).toMatchObject({
			damaged: true,
			nextCostCoins: null,
			repairCostCoins: 360,
		});
		const repaired = fortuneRepair(hurt, 0);
		expect(repaired.spentCoins).toBe(360);
		expect(repaired.stage).toBe(3);
		expect(repaired.core.landmarks[0]).toEqual({ damaged: false, stage: 3 });
		expect(codeOf(() => fortuneRepair({ ...hurt, coins: 359 }, 0))).toBe(
			"NO_COINS"
		);
	});

	test("the last stage of a map pays its XP once and opens the next map", () => {
		const almost = board({ coins: 5000, landmarks: stages(3, 3, 3, 3, 2) });
		const built = fortuneBuild(almost, 4);
		expect(built.spentCoins).toBe(fortuneStageCost(0, 4, 3));
		expect(built.stage).toBe(3);
		expect(built.finishedMapIndex).toBe(0);
		expect(built.firstFinish).toBe(true);
		expect(built.xp).toBe(fortuneMapXp(0));
		expect(built.creditsCents).toBe(fortuneMapCredits(0));
		// The weekly cap let 200 through: the rest is held back.
		expect(fortuneReward(built, 200)).toEqual({
			cappedCents: fortuneMapCredits(0) - 200,
			creditsCents: 200,
			xp: fortuneMapXp(0),
		});
		expect(built.core.mapIndex).toBe(1);
		expect(built.core.mapsDone).toBe(1);
		expect(built.core.landmarks).toEqual(fortuneEmptyLandmarks());
		const state = fortuneBoardState(built.core, T0);
		expect(state.level).toBe(2);
		expect(state.stars).toBe(15);
		expect(state.map.mapId).toBe("well");
	});

	test("a damaged landmark holds the map back until it is repaired", () => {
		const held = board({
			coins: 50_000,
			landmarks: [{ damaged: true, stage: 3 }, ...stages(3, 3, 3, 2)],
		});
		const built = fortuneBuild(held, 4);
		expect(built.finishedMapIndex).toBeNull();
		expect(fortuneMapComplete(built.core.landmarks)).toBe(false);
		const repaired = fortuneRepair(built.core, 0);
		expect(repaired.finishedMapIndex).toBe(0);
		expect(repaired.xp).toBe(300);
		expect(repaired.core.mapIndex).toBe(1);
	});

	test("the last map stays, and finishing it again pays nothing", () => {
		const last = board({
			coins: 10_000_000,
			landmarks: stages(3, 3, 3, 3, 2),
			mapIndex: FORTUNE_LAST_MAP,
			mapsDone: FORTUNE_LAST_MAP,
		});
		const built = fortuneBuild(last, 4);
		expect(built.finishedMapIndex).toBe(FORTUNE_LAST_MAP);
		expect(built.firstFinish).toBe(true);
		expect(built.xp).toBe(fortuneMapXp(FORTUNE_LAST_MAP));
		expect(built.core.mapIndex).toBe(FORTUNE_LAST_MAP);
		expect(built.core.mapsDone).toBe(FORTUNE_LAST_MAP + 1);
		const state = fortuneBoardState(built.core, T0);
		expect(state.map.complete).toBe(true);
		expect(state.level).toBe(FORTUNE_LAST_MAP + 2);
		const starsPerMap = FORTUNE_LANDMARKS_PER_MAP * FORTUNE_RULES.maxStage;
		expect(state.stars).toBe((FORTUNE_LAST_MAP + 1) * starsPerMap);
		// The board stays put until more maps are playable.
		expect(fortuneCatchUp(built.core)).toBe(built.core);
		// An attack damages it; the repair finishes it again, for nothing.
		const struck = fortuneStrike(built.core, 2);
		const again = fortuneRepair(
			{ ...built.core, landmarks: struck.landmarks },
			2
		);
		expect(again.finishedMapIndex).toBe(FORTUNE_LAST_MAP);
		expect(again.firstFinish).toBe(false);
		expect(again.xp).toBe(0);
		expect(again.creditsCents).toBe(0);
		expect(fortuneReward(again, 0)).toBeNull();
		expect(again.core.mapsDone).toBe(FORTUNE_LAST_MAP + 1);
	});

	test("a board waiting on a finished map moves on once the next map is playable", () => {
		// What a player on the old last map holds after FORTUNE_PLAYABLE_MAPS is raised.
		const waiting = board({
			coins: 900,
			landmarks: stages(3, 3, 3, 3, 3),
			mapIndex: FORTUNE_LAST_MAP - 1,
			mapsDone: FORTUNE_LAST_MAP,
		});
		const moved = fortuneCatchUp(waiting);
		expect(moved).toEqual({
			...waiting,
			landmarks: fortuneEmptyLandmarks(),
			mapIndex: FORTUNE_LAST_MAP,
		});
		expect(fortuneStars(moved.mapIndex, moved.landmarks)).toBe(
			fortuneStars(waiting.mapIndex, waiting.landmarks)
		);
		// Not finished, finished but never counted, or damaged: nothing moves.
		for (const still of [
			{ ...waiting, landmarks: stages(3, 3, 3, 3, 2) },
			{ ...waiting, mapsDone: FORTUNE_LAST_MAP - 1 },
			{
				...waiting,
				landmarks: [{ damaged: true, stage: 3 }, ...stages(3, 3, 3, 3)],
			},
		]) {
			expect(fortuneCatchUp(still)).toBe(still);
		}
	});
});

describe("attacks", () => {
	test("a standing landmark is damaged, a damaged one loses a stage", () => {
		const target = { landmarks: stages(2, 1, 0, 0, 0), shields: 0 };
		const first = fortuneStrike(target, 0);
		expect(first).toMatchObject({
			blocked: false,
			damagedAfter: true,
			shields: 0,
			stageAfter: 2,
		});
		expect(first.landmarks[0]).toEqual({ damaged: true, stage: 2 });
		const second = fortuneStrike({ ...target, landmarks: first.landmarks }, 0);
		expect(second.landmarks[0]).toEqual({ damaged: true, stage: 1 });
		const third = fortuneStrike({ ...target, landmarks: second.landmarks }, 0);
		expect(third.landmarks[0]).toEqual({ damaged: false, stage: 0 });
		expect(third.stageAfter).toBe(0);
		expect(third.damagedAfter).toBe(false);
		// The input is never changed.
		expect(target.landmarks[0]).toEqual({ damaged: false, stage: 2 });
		expect(third.landmarks.slice(1)).toEqual(target.landmarks.slice(1));
	});

	test("an Uber takes the hit and is used up", () => {
		const target = { landmarks: stages(2, 1, 0, 0, 0), shields: 2 };
		const struck = fortuneStrike(target, 1);
		expect(struck).toEqual({
			blocked: true,
			damagedAfter: false,
			landmarks: target.landmarks,
			shields: 1,
			stageAfter: 1,
		});
	});

	test("nothing built cannot be hit, with or without an Uber", () => {
		for (const shields of [0, 3]) {
			const target = { landmarks: stages(2, 1, 0, 0, 0), shields };
			expect(codeOf(() => fortuneStrike(target, 2))).toBe("NOT_ATTACKABLE");
			expect(codeOf(() => fortuneStrike(target, 7))).toBe("LANDMARK_NOT_FOUND");
		}
		const view = fortuneTargetMap(0, stages(2, 1, 0, 0, 0));
		expect(view.mapId).toBe("2fort");
		expect(view.landmarks.map((l) => l.attackable)).toEqual([
			true,
			true,
			false,
			false,
			false,
		]);
		expect(Object.keys(view.landmarks[0] ?? {}).sort()).toEqual([
			"attackable",
			"damaged",
			"id",
			"maxStage",
			"stage",
		]);
	});

	test("a hit pays more than a blocked one, by the attacker's map and bet", () => {
		expect(fortuneAttackCoins(false, 0, 1)).toBe(800);
		expect(fortuneAttackCoins(true, 0, 1)).toBe(200);
		expect(fortuneAttackCoins(false, 2, 3)).toBe(fortuneCoins(800, 2, 3));
		expect(fortuneAttackCoins(true, 9, 5)).toBeLessThan(
			fortuneAttackCoins(false, 9, 5)
		);
	});
});

describe("raid crates", () => {
	const crates = [300, 0, 500, 200];

	test("three picks, a running total, done on the third", () => {
		const first = fortuneOpenCrate(crates, [], 2);
		expect(first).toEqual({
			coins: 500,
			done: false,
			opened: [2],
			picksLeft: 2,
			totalCoins: 500,
		});
		const second = fortuneOpenCrate(crates, first.opened, 1);
		expect(second).toMatchObject({ coins: 0, done: false, totalCoins: 500 });
		const third = fortuneOpenCrate(crates, second.opened, 3);
		expect(third).toEqual({
			coins: 200,
			done: true,
			opened: [2, 1, 3],
			picksLeft: 0,
			totalCoins: 700,
		});
	});

	test("a crate opens once, and only a crate that exists", () => {
		expect(codeOf(() => fortuneOpenCrate(crates, [2], 2))).toBe("CRATE_OPENED");
		expect(codeOf(() => fortuneOpenCrate(crates, [], 4))).toBe("CRATE_OPENED");
		expect(codeOf(() => fortuneOpenCrate(crates, [], -1))).toBe("CRATE_OPENED");
	});
});

describe("map views", () => {
	test("every map lists its five landmarks with the catalog's ids, in order", () => {
		for (let m = 0; m <= FORTUNE_LAST_MAP; m += 1) {
			const view = fortuneMapState(m, fortuneEmptyLandmarks());
			expect(view.index).toBe(m);
			expect(view.mapId).toBe(fortuneMap(m).id);
			expect(view.landmarks.map((l) => l.id)).toEqual(
				fortuneMap(m).landmarks.map((l) => l.id)
			);
		}
	});
});
