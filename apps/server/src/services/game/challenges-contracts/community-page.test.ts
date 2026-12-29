// The in-game page of the community goal (#198): the reward and the top helpers.
import { describe, expect, test } from "bun:test";
import { COMMUNITY_PAGE_TOP, CommunityPageSchema } from "@hype/game-contract";

import { communityPageOf } from "./community-page";

const helper = (name: string, points: number) => ({ points, user: { name } });

describe("communityPageOf", () => {
	test("no goal is running", () => {
		expect(communityPageOf(null)).toEqual({ week: null });
	});

	test("names the reward and the first five helpers", () => {
		const page = communityPageOf({
			id: "week",
			rewardsByPlace: true,
			topContributors: [
				helper("A", 60),
				helper("B", 50.5),
				helper("C", 40),
				helper("D", 30),
				helper("E", 20),
				helper("F", 10),
			],
		});
		expect(CommunityPageSchema.parse(page)).toEqual(page);
		expect(page.week?.rewards).toEqual([
			"Legendary chest",
			"More for places 1 to 100",
		]);
		expect(page.week?.top).toHaveLength(COMMUNITY_PAGE_TOP);
		expect(page.week?.top[1]).toEqual({ name: "B", points: 50, rank: 2 });
	});

	test("skips an account that is gone and an entry without points", () => {
		const page = communityPageOf({
			id: "week",
			topContributors: [
				{ points: 9, user: null },
				helper("B", 5),
				helper("C", 0),
			],
		});
		expect(page.week).toEqual({
			id: "week",
			rewards: ["Legendary chest"],
			top: [{ name: "B", points: 5, rank: 2 }],
		});
	});

	test("helpers with the same points share a place, as they are paid", () => {
		const page = communityPageOf({
			id: "week",
			topContributors: [
				helper("A", 60),
				helper("B", 50),
				helper("C", 40),
				helper("D", 40),
				helper("E", 30),
			],
		});
		expect(page.week?.top.map((t) => [t.name, t.rank])).toEqual([
			["A", 1],
			["B", 2],
			["C", 3],
			["D", 3],
			["E", 5],
		]);
	});

	test("every reward fits one menu line of 32 characters", () => {
		for (const rewardMultiplier of [undefined, 1, 1.5, 2, 2.5, 3]) {
			const page = communityPageOf({
				id: "week",
				rewardMultiplier,
				rewardsByPlace: true,
				topContributors: [],
			});
			expect(CommunityPageSchema.parse(page)).toEqual(page);
			for (const line of page.week?.rewards ?? []) {
				expect(line.length).toBeLessThanOrEqual(32);
			}
		}
	});

	test("a multiplied week counts its chests and shows the multiplier", () => {
		const page = communityPageOf({
			id: "week",
			rewardMultiplier: 1.5,
			rewardsByPlace: true,
			topContributors: [],
		});
		expect(page.week?.rewards).toEqual([
			"1 Legendary chest",
			"1 Epic chest",
			"More for places 1 to 100 (x1.5)",
		]);
	});

	test("the boost of a goal is the last line, and three lines are enough", () => {
		for (const rewardMultiplier of [1, 1.5, 2, 2.5, 3]) {
			const page = communityPageOf({
				bonus: { hours: 72, kind: "drops", strength: 3 },
				id: "week",
				rewardMultiplier,
				rewardsByPlace: true,
				topContributors: [],
			});
			expect(CommunityPageSchema.parse(page)).toEqual(page);
			const rewards = page.week?.rewards ?? [];
			expect(rewards.at(-1)).toBe("+3 gems a drop, 72 hours");
			// The plugin reads three lines.
			expect(rewards.length).toBeLessThanOrEqual(3);
			for (const line of rewards) {
				expect(line.length).toBeLessThanOrEqual(32);
			}
		}
	});
});
