import { describe, expect, test } from "bun:test";
import type { ContributorLevel } from "@hype/contracts/contributor-levels";
import { donorLevelFor } from "@hype/contracts/donor-levels";

import { type BadgeSheet, openStep } from "@/components/badges/badge-sheet";
import {
	communityLevels,
	contributorLevels,
	donorLevels,
	staffLadder,
	teamLevels,
} from "@/components/badges/staff-levels-model";

const builder: ContributorLevel = {
	completedIssues: 3,
	level: 3,
	mergedPrs: 4,
	name: "Builder",
	next: { name: "Engineer", points: 40 },
	points: 15,
};

describe("team levels", () => {
	// Level 9 runs from 3,600 to 4,500 XP: 3,825 is a quarter of the way.
	const team = teamLevels({
		level: 9,
		rank: "warden",
		rankName: "Warden",
		xp: 3825,
	});

	test("every rank is listed, the holder's own with its level", () => {
		expect(team.steps).toHaveLength(6);
		expect(team.current).toBe(1);
		expect(team.steps.slice(0, 3).map((s) => s.caption)).toEqual([
			"Recruit",
			"Warden Lv 9",
			"Sentinel",
		]);
		expect(team.steps[1]?.target).toEqual({
			kind: "admin",
			level: 9,
			rank: "warden",
		});
		expect(team.steps[0]?.target).toEqual({ kind: "admin", rank: "recruit" });
		expect(team.steps[0]?.range).toBe("Team levels 1 to 4");
		expect(team.steps[1]?.range).toBe("Team levels 5 to 9");
		expect(team.steps[1]?.tier).toBe("Team rank 2 of 6");
		expect(team.steps[5]?.range).toBe("Team level 30 and up");
	});

	test("the way to the next level and rank", () => {
		expect(team.standing).toBe("team level 9, 3,825 team XP");
		expect(team.next).toBe(
			"675 team XP to team level 10. Sentinel from team level 10."
		);
		expect(team.percent).toBe(25);
	});

	test("a hidden level shows the rank alone", () => {
		const hidden = teamLevels({ rank: "sentinel", rankName: "Sentinel" });
		expect(hidden.steps[2]?.caption).toBe("Sentinel");
		expect(hidden.standing).toBe("Sentinel rank");
		expect(hidden.next).toBe("Marshal from team level 15.");
		expect(hidden.percent).toBeNull();
	});

	test("the top rank has no rank after it", () => {
		const top = teamLevels({ level: 31, rank: "paragon", rankName: "Paragon" });
		expect(top.current).toBe(5);
		expect(top.next).toBe("The top team rank.");
	});
});

describe("contributor levels", () => {
	test("every level is listed, with points, ranges and the next level", () => {
		const ladder = contributorLevels(builder);
		expect(ladder.current).toBe(2);
		expect(ladder.steps.map((s) => s.range)).toEqual([
			"1 to 4 points",
			"5 to 14 points",
			"15 to 39 points",
			"40 to 99 points",
			"100 points and up",
		]);
		expect(ladder.steps[2]?.tier).toBe("Contributor level 3 of 5");
		expect(ladder.standing).toBe(
			"15 points: 4 merged pull requests and 3 completed issues"
		);
		expect(ladder.next).toBe("25 points to Engineer.");
		expect(ladder.percent).toBe(0);
	});

	test("the top level", () => {
		const top = contributorLevels({
			completedIssues: 10,
			level: 5,
			mergedPrs: 40,
			name: "Architect",
			next: null,
			points: 130,
		});
		expect(top.next).toBe("The top contributor level.");
		expect(top.percent).toBeNull();
	});
});

describe("donor levels", () => {
	test("every level is listed, and the total stays private", () => {
		const level = donorLevelFor(8123);
		expect(level).not.toBeNull();
		if (!level) {
			return;
		}
		const ladder = donorLevels(level);
		expect(ladder.current).toBe(2);
		expect(ladder.steps.map((s) => s.range)).toEqual([
			"From US$1 in total",
			"From US$25 in total",
			"From US$75 in total",
			"From US$200 in total",
			"From US$500 in total",
		]);
		expect(ladder.standing).toBe("Patron, donor level 3");
		expect(ladder.next).toBe("Benefactor from US$200 given in total.");
		expect(ladder.percent).toBeNull();
		expect(JSON.stringify(ladder)).not.toContain("81");
	});
});

describe("Hero, YouTube and Twitch levels", () => {
	test("every level is listed with how it is earned", () => {
		const ladder = communityLevels("youtube", 2);
		expect(ladder.current).toBe(1);
		expect(ladder.steps.map((s) => s.caption)).toEqual([
			"YouTuber Lv 1",
			"Creator Lv 2",
			"Showrunner Lv 3",
			"Director Lv 4",
			"Star Lv 5",
		]);
		expect(ladder.steps[2]?.how).toBe("8 approved videos.");
		expect(ladder.steps[2]?.target).toEqual({ kind: "youtube", level: 3 });
		expect(ladder.next).toBe("Showrunner: 8 approved videos.");
		expect(ladder.standing).toBe("Creator, YouTube level 2");
		expect(ladder.percent).toBeNull();
	});

	test("a level only staff give says so, and the top one has no next", () => {
		expect(communityLevels("hero", 1).next).toBe("Defender: Given by staff.");
		expect(staffLadder({ kind: "twitch", level: 5 }).next).toBe(
			"The top Twitch level."
		);
	});
});

test("the window opens on the pressed badge, else the current, else the first", () => {
	const step = (key: string) => ({
		art: () => null,
		earned: false,
		how: "",
		key,
		lines: [],
		name: key,
	});
	const sheet: BadgeSheet = {
		current: 1,
		note: "",
		percent: null,
		steps: [step("a"), step("b"), step("c")],
		title: "",
		who: "You",
	};
	expect(openStep({ ...sheet, selected: "c" })).toBe("c");
	expect(openStep({ ...sheet, selected: "gone" })).toBe("b");
	expect(openStep(sheet)).toBe("b");
	expect(openStep({ ...sheet, current: -1 })).toBe("a");
	expect(openStep({ ...sheet, current: -1, steps: [] })).toBeNull();
});
