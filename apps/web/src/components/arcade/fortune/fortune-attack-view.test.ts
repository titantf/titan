/// <reference types="bun" />
// An attack on show follows the target's map until the rocket is fired.
import { expect, test } from "bun:test";
import type { FortunePendingAttack } from "@hype/contracts/fortune";
import { fortuneTargetMap } from "@hype/contracts/fortune-board";
import { fortuneStrike } from "@hype/contracts/fortune-combat";

import { damageLine, newestAttack } from "./fortune-attack-view";

const attackOn = (mapIndex: number, stage: number): FortunePendingAttack => ({
	bet: 1,
	canSwitch: [],
	expiresInSeconds: 900,
	kind: "attack",
	map: fortuneTargetMap(
		mapIndex,
		Array.from({ length: 5 }, () => ({ damaged: false, stage }))
	),
	target: { avatarUrl: "", level: 1, name: "Scout", steamId: "1" },
});

const before = attackOn(0, 2);
const after = attackOn(1, 1);

test("a target who moved on to the next map shows on that map", () => {
	const shown = { aimed: null, pending: before, since: 1000 };
	expect(newestAttack(shown, after, 5000)).toEqual({
		aimed: null,
		pending: after,
		since: 5000,
	});
	expect(newestAttack(shown, before, 5000)).toBe(shown);
});

test("a rocket under way keeps the map it was fired at", () => {
	const fired = { aimed: "red-fort", pending: before, since: 1000 };
	expect(newestAttack(fired, after, 5000)).toBe(fired);
});

test("the card says what the hit left of the landmark (#6144)", () => {
	const lineFor = (damaged: boolean, stage: number) =>
		damageLine(
			{
				stageAfter: fortuneStrike(
					{ landmarks: [{ damaged, stage }], shields: 0 },
					0
				).stageAfter,
				target: before.target,
			},
			"Red Fort",
			stage
		);
	expect(lineFor(false, 2)).toBe(
		"Red Fort is damaged. Scout has to repair it."
	);
	expect(lineFor(true, 2)).toBe(
		"Red Fort lost a stage and is still damaged. Scout has to repair it."
	);
	expect(lineFor(true, 1)).toBe(
		"Nothing is left of Red Fort. Scout has to build it again."
	);
});
