/// <reference types="bun" />
import { describe, expect, test } from "bun:test";

import { WEEKLY_BONUS } from "./rules/rewards";
import type { SampleWorld } from "./sample-daily-games";
import { SAMPLE_NOW, sampleWorld, worldState } from "./sample-daily-games";
import { claimInWorld, moveInWorld, startInWorld } from "./sample-server";

const world = (name: Parameters<typeof sampleWorld>[0]): SampleWorld => {
	const w = sampleWorld(name);
	if (!w) {
		throw new Error("signed out");
	}
	return w;
};

describe("the sample server", () => {
	test("a claim adds one coin and one stamp, once", () => {
		const before = world("unclaimed");
		const claimed = claimInWorld(before, SAMPLE_NOW);
		expect(claimed?.weeklyBonus).toBeNull();
		const state = claimed && worldState(claimed.world, SAMPLE_NOW);
		expect(state?.coins).toBe(before.account.coins + 1);
		expect(state?.week.stamps).toHaveLength(4);
		expect(state?.claimedToday).toBe(true);
		expect(claimed && claimInWorld(claimed.world, SAMPLE_NOW)).toBeNull();
	});

	test("the 7th stamp pays the weekly bonus into the balances", () => {
		const before = world("bonus-due");
		const claimed = claimInWorld(before, SAMPLE_NOW);
		expect(claimed?.weeklyBonus?.length).toBeGreaterThanOrEqual(3);
		expect(claimed?.world.balances.gems).toBe(
			before.balances.gems + WEEKLY_BONUS.gems
		);
		expect(claimed?.world.balances.xp).toBe(
			before.balances.xp + WEEKLY_BONUS.xp
		);
	});

	test("a play takes the coin at the start and pays at the last choice", () => {
		const before = world("ready");
		const started = startInWorld(before, "supply-drop", SAMPLE_NOW);
		expect(started?.account.coins).toBe(before.account.coins - 1);
		expect(started?.balances).toEqual(before.balances);
		const state = started && worldState(started, SAMPLE_NOW);
		expect(state?.openPlay?.game).toBe("supply-drop");
		expect(JSON.stringify(state?.openPlay)).not.toContain("big");
		const done = started && moveInWorld(started, { crate: 0 });
		expect(done?.balances.gems).toBeGreaterThan(before.balances.gems);
		const after = done && worldState(done, SAMPLE_NOW);
		expect(after?.openPlay).toBeNull();
		expect(after?.games[0]?.playedToday?.rewards[0]?.kind).toBe("gems");
		expect(done && moveInWorld(done, { crate: 1 })).toBeNull();
	});

	test("refuses a second game while one is open, a replay and an empty pocket", () => {
		const started = startInWorld(world("ready"), "payload-push", SAMPLE_NOW);
		expect(
			started && startInWorld(started, "supply-drop", SAMPLE_NOW)
		).toBeNull();
		expect(startInWorld(world("spent"), "supply-drop", SAMPLE_NOW)).toBeNull();
		expect(startInWorld(world("spent"), "payload-push", SAMPLE_NOW)).toBeNull();
		expect(
			startInWorld(world("all-played"), "locker-match", SAMPLE_NOW)
		).toBeNull();
	});

	test("an open board never carries what the player has not seen", () => {
		const started = startInWorld(world("ready"), "locker-match", SAMPLE_NOW);
		const first = started && moveInWorld(started, { locker: 3 });
		const play = first && worldState(first, SAMPLE_NOW).openPlay;
		expect(play?.game).toBe("locker-match");
		if (play?.game === "locker-match") {
			expect(play.board.lockers.filter((k) => k !== null)).toHaveLength(1);
		}
		expect(JSON.stringify(play)).not.toContain("seed");
	});
});
