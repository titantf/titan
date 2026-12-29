// The day totals of a player are one value that two parts of the same report
// write: the counters of the game and the minutes with a pet that a goal asks
// for (#2592). Neither may put the totals back to what they were before the
// other (#4610).
//
// Run: bun test src/services/game/challenges-contracts/play-day-totals.test.ts
import { afterEach, expect, setSystemTime, test } from "bun:test";
import { PET_SLOT_ID } from "@hype/contracts/pets";
import { GamePlayerStateModel } from "@hype/db";

import { equipItem } from "../../inventory/loadout";
import { givePet } from "../../inventory/pets/testing";
import { playerOf } from "../economy/pet.fixtures";
import { A, join, setupSuite, suite } from "./challenges-contracts.fixtures";
import {
	clockTo,
	OPEN,
	played,
	prepare,
	progressOf,
} from "./pet-week.fixtures";

setupSuite();
afterEach(() => {
	setSystemTime();
});

async function totals() {
	const state = await GamePlayerStateModel.findOne({ steamId: A }).lean<{
		daily?: { totals?: Record<string, number> };
	}>();
	return state?.daily?.totals ?? {};
}

test("the counters and the pet minutes of one report are both in the day totals", async () => {
	await prepare();
	await join(A);
	const player = await playerOf(A);
	await clockTo(OPEN);
	const pet = await givePet(player);
	await equipItem(player, pet.id, 0, PET_SLOT_ID);
	await clockTo("2027-01-04T10:00:00Z");

	played(480, 60);
	await suite.sim.flush({ duplicate: true });
	expect(await progressOf(player, "pet_play")).toBe(8);
	expect(await totals()).toMatchObject({
		"pet:task:pet_play": 8,
		"playtime:red": 480,
	});

	played(60, 0);
	await suite.sim.flush();
	expect(await progressOf(player, "pet_play")).toBe(9);
	expect(await totals()).toMatchObject({
		"pet:task:pet_play": 9,
		"playtime:red": 540,
	});
});
