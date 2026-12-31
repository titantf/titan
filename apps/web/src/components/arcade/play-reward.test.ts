import { afterEach, describe, expect, test } from "bun:test";
import type { ArcadePlayReward } from "@hype/contracts/arcade-play";

import {
	shownPlayReward,
	showPlayReward,
	watchPlayReward,
} from "./play-reward";

const play: ArcadePlayReward = {
	action: "harvest",
	battlepassXp: 0,
	capped: false,
	dailyGems: 0,
	game: "farm",
	levelUps: [],
	xp: 20,
	xpCap: 400,
	xpToday: 20,
};

const leaves: (() => void)[] = [];
const openPage = () => {
	const leave = watchPlayReward(() => undefined);
	leaves.push(leave);
	return leave;
};

afterEach(() => {
	for (const leave of leaves.splice(0)) {
		leave();
	}
});

describe("the pill with what a play paid", () => {
	test("plays close together add up", () => {
		openPage();
		showPlayReward(play);
		showPlayReward(play);
		expect(shownPlayReward()?.xp).toBe(40);
	});

	test("a reward is not shown again on the next visit of the arcade", () => {
		const leave = openPage();
		showPlayReward(play);
		leave();
		openPage();
		expect(shownPlayReward()).toBeNull();
		showPlayReward(play);
		expect(shownPlayReward()?.xp).toBe(20);
	});

	test("nothing is kept for later on a page without the pill", () => {
		showPlayReward(play);
		openPage();
		expect(shownPlayReward()).toBeNull();
	});
});
