import { describe, expect, test } from "bun:test";

import { BOSS_HEADS } from "./boss-heads";
import {
	BOSS_HEAD_LOOKS,
	bossHeadPicture,
	ROBOT_HEAD_LOOKS,
	type RobotHeadKind,
	robotHeadLookOf,
	robotHeadModelFiles,
	robotHeadPicture,
	SLENDER_HEAD_LOOKS,
	slenderHeadPicture,
} from "./robot-heads";
import { SLENDER_HEADS } from "./slender-heads";

const CLASS_TYPES = [1, 2, 3, 4, 5, 6, 7, 8, 9];

describe("robot heads", () => {
	test("every class has its own normal and giant picture", () => {
		const pictures = (["robot", "giant"] as const).flatMap((kind) =>
			CLASS_TYPES.map((type) => robotHeadPicture(kind, type))
		);
		expect(new Set(pictures).size).toBe(18);
		expect(robotHeadPicture("robot", 3)).toBe(
			"art/items/robot-head-soldier.webp"
		);
		expect(robotHeadPicture("giant", 3)).toBe(
			"art/items/robot-head-soldier-giant.webp"
		);
	});

	test("a boss looks like its giant, and every Sentry Buster the same", () => {
		for (const type of CLASS_TYPES) {
			expect(robotHeadPicture("boss", type)).toBe(
				robotHeadPicture("giant", type)
			);
			expect(robotHeadPicture("buster", type)).toBe(
				"art/items/robot-head-buster.webp"
			);
		}
	});

	test("the models are the ones the game drops (heads-pure.sp)", () => {
		const model = (kind: RobotHeadKind, type: number) =>
			robotHeadLookOf(robotHeadPicture(kind, type))?.model;
		expect(model("robot", 1)).toBe("models__bots__gibs__scoutbot_gib_head.glb");
		expect(model("giant", 6)).toBe(
			"models__bots__gibs__heavybot_gib_boss_head.glb"
		);
		expect(model("boss", 2)).toBe("models__bots__gibs__sniperbot_gib_head.glb");
		expect(model("giant", 9)).toBe(
			"models__bots__bot_worker__bot_worker_head_gib.glb"
		);
		expect(model("buster", 0)).toBe(
			"models__bots__demo__bot_sentry_buster.glb"
		);
		expect(ROBOT_HEAD_LOOKS).toHaveLength(19);
		expect(robotHeadModelFiles()).toHaveLength(
			15 + BOSS_HEADS.length + SLENDER_HEADS.length
		);
	});

	test("every Freak Fortress boss has a picture and a model of its own", () => {
		const looks = BOSS_HEADS.map(({ key }) =>
			robotHeadLookOf(bossHeadPicture(key))
		);
		expect(looks).toEqual([...BOSS_HEAD_LOOKS]);
		expect(new Set(looks.map((look) => look?.model)).size).toBe(
			BOSS_HEADS.length
		);
	});

	test("every head of Slender Fortress has a picture and a model of its own", () => {
		const looks = SLENDER_HEADS.map(({ key }) =>
			robotHeadLookOf(slenderHeadPicture(key))
		);
		expect(looks).toEqual([...SLENDER_HEAD_LOOKS]);
		expect(new Set(looks.map((look) => look?.model)).size).toBe(
			SLENDER_HEADS.length
		);
		// A variant of these models is no team's: never the BLU one by chance.
		expect(looks.every((look) => look?.skin !== undefined)).toBe(true);
	});

	test("only the Engineer's model needs a turn to stand up", () => {
		const posed = ROBOT_HEAD_LOOKS.filter(({ pose }) => pose);
		expect(posed.map(({ name }) => name)).toEqual([
			"robot-head-engineer",
			"robot-head-engineer-giant",
		]);
	});

	test("reads a full address too, and no other picture", () => {
		expect(robotHeadLookOf("/art/items/robot-head-spy.webp")?.name).toBe(
			"robot-head-spy"
		);
		expect(robotHeadLookOf("art/items/bounty-head.webp")).toBeUndefined();
		expect(robotHeadLookOf(null)).toBeUndefined();
	});
});
