/// <reference types="bun" />
import { describe, expect, test } from "bun:test";
import type { GameId, Reward } from "../types";
import { GAME_IDS } from "../types";
import { dealLockerMatch, LOCKER_KINDS } from "./locker-match";
import { betterCall } from "./payload-push";
import type { PlayRecord } from "./play";
import { applyMove, startPlay, viewPlay } from "./play";
import type { RewardPool } from "./rewards";
import {
	addToBalances,
	BONUS_ONE_IN,
	describeRewards,
	REWARD_TIERS,
	rollRewards,
	rollWeeklyBonus,
	tierFor,
	WEEKLY_BONUS,
	weeklyBonusBase,
} from "./rewards";
import { seededRng, streamRng } from "./rng";

const POOL: RewardPool = {
	cosmetics: [
		{ id: "c1", image: "", name: "Sample trail", quality: "Epic", type: "" },
		{ id: "c2", image: "", name: "Sample paint", quality: "Rare", type: "" },
	],
	expPack: { id: "p", image: "", name: "EXP Pack", quality: "Rare", type: "" },
};

const gemsOf = (rewards: readonly Reward[]) =>
	rewards.reduce((sum, r) => sum + (r.kind === "gems" ? r.amount : 0), 0);

/** Plays one seed to the end the way a careful player would. */
function playOut(game: GameId, seed: number): Reward[] {
	let record: PlayRecord = startPlay(game, "sim", seed);
	if (game === "locker-match") {
		const { lockers } = dealLockerMatch(streamRng(seed, 0));
		const order = LOCKER_KINDS.flatMap((kind) =>
			lockers.flatMap((k, i) => (k === kind ? [i] : []))
		);
		for (const locker of order) {
			record = applyMove(record, { locker }) ?? record;
		}
	}
	for (let step = 0; step < 8; step += 1) {
		const view = viewPlay(record, POOL);
		if (view.done) {
			return view.result?.rewards ?? [];
		}
		if (view.game === "supply-drop") {
			record = applyMove(record, { crate: seed % 3 }) ?? record;
		} else if (view.game === "payload-push") {
			const sign = view.board.signs.at(-1) ?? 5;
			record = applyMove(record, { guess: betterCall(sign) }) ?? record;
		}
	}
	return [];
}

describe("reward tiers", () => {
	test("gems never go down as the result gets better", () => {
		for (const game of GAME_IDS) {
			const tiers = REWARD_TIERS[game];
			for (let i = 1; i < tiers.length; i += 1) {
				expect(tiers[i]?.gems[0]).toBeGreaterThan(tiers[i - 1]?.gems[1] ?? 0);
				expect(tiers[i]?.xp).toBeGreaterThan(tiers[i - 1]?.xp ?? 0);
			}
		}
	});

	test("every result pays: at least 5 gems and some XP", () => {
		for (const game of GAME_IDS) {
			expect(REWARD_TIERS[game][0]?.gems[0]).toBeGreaterThanOrEqual(5);
			expect(REWARD_TIERS[game][0]?.xp).toBeGreaterThan(0);
		}
	});

	test("an outcome off the scale is clamped to the nearest tier", () => {
		expect(tierFor("supply-drop", 99).label).toBe("Big haul");
		expect(tierFor("supply-drop", -1).label).toBe("Small haul");
	});
});

describe("rollRewards", () => {
	test("gems stay inside the tier and the same seed pays the same", () => {
		for (let seed = 1; seed <= 300; seed += 1) {
			const rewards = rollRewards("payload-push", 3, seededRng(seed), POOL);
			const gems = gemsOf(rewards);
			expect(gems).toBeGreaterThanOrEqual(22);
			expect(gems).toBeLessThanOrEqual(26);
			expect(rollRewards("payload-push", 3, seededRng(seed), POOL)).toEqual(
				rewards
			);
		}
	});

	test("the EXP Pack and the cosmetic turn up about as often as stated", () => {
		const plays = 40_000;
		let packs = 0;
		let cosmetics = 0;
		for (let seed = 1; seed <= plays; seed += 1) {
			for (const reward of rollRewards(
				"supply-drop",
				0,
				seededRng(seed),
				POOL
			)) {
				if (reward.kind === "item") {
					packs += reward.item.id === "p" ? 1 : 0;
					cosmetics += reward.item.id === "p" ? 0 : 1;
				}
			}
		}
		const expectedPacks = plays / BONUS_ONE_IN.expPack;
		const expectedCosmetics = plays / BONUS_ONE_IN.cosmetic;
		expect(packs).toBeGreaterThan(expectedPacks * 0.85);
		expect(packs).toBeLessThan(expectedPacks * 1.15);
		expect(cosmetics).toBeGreaterThan(expectedCosmetics * 0.7);
		expect(cosmetics).toBeLessThan(expectedCosmetics * 1.3);
	});

	test("an empty cosmetic pool never pays a cosmetic", () => {
		const pool = { ...POOL, cosmetics: [] };
		for (let seed = 1; seed <= 2000; seed += 1) {
			const items = rollWeeklyBonus(seededRng(seed), pool).filter(
				(r) => r.kind === "item"
			);
			expect(items).toHaveLength(1);
		}
	});
});

describe("the budget of a coin", () => {
	test("a careful player averages 22 to 36 gems a coin in every game", () => {
		const plays = 6000;
		for (const game of GAME_IDS) {
			let total = 0;
			for (let seed = 1; seed <= plays; seed += 1) {
				total += gemsOf(playOut(game, seed));
			}
			const mean = total / plays;
			expect(mean).toBeGreaterThan(22);
			expect(mean).toBeLessThan(36);
		}
	});
});

describe("the weekly bonus", () => {
	test("always pays the fixed part, and a cosmetic about once in 20", () => {
		const weeks = 8000;
		let cosmetics = 0;
		for (let seed = 1; seed <= weeks; seed += 1) {
			const rewards = rollWeeklyBonus(seededRng(seed), POOL);
			expect(rewards.slice(0, 3)).toEqual(weeklyBonusBase(POOL));
			cosmetics += rewards.length - 3;
		}
		const expected = weeks / WEEKLY_BONUS.cosmeticOneIn;
		expect(cosmetics).toBeGreaterThan(expected * 0.8);
		expect(cosmetics).toBeLessThan(expected * 1.2);
	});
});

describe("addToBalances", () => {
	test("adds gems and XP; items do not touch the balances", () => {
		const before = { gems: 100, xp: 1000 };
		const after = addToBalances(before, [
			{ amount: 24, kind: "gems" },
			{ amount: 60, kind: "xp" },
			{ item: POOL.expPack, kind: "item" },
		]);
		expect(after).toEqual({ gems: 124, xp: 1060 });
		expect(before).toEqual({ gems: 100, xp: 1000 });
	});
});

describe("describeRewards", () => {
	test("one line, in payout order", () => {
		expect(
			describeRewards([
				{ amount: 22, kind: "gems" },
				{ amount: 50, kind: "xp" },
				{ item: POOL.expPack, kind: "item" },
			])
		).toBe("22 gems, 50 XP, EXP Pack");
		expect(describeRewards([{ amount: 1, kind: "gems" }])).toBe("1 gem");
	});
});
