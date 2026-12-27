// Pet Week from before its first minute to after its last on its real dates,
// with the server's clock moved (#2592): the first goal pays the egg, the
// server counts the hatch, the minutes and the meals by itself, a request sent
// again counts once, and the finished pack pays once.
import { afterEach, describe, expect, setSystemTime, test } from "bun:test";
import { PET_SLOT_ID } from "@hype/contracts/pets";
import { petFoodFunction } from "@hype/contracts/pets/care";
import { PET_TASK_RULES } from "@hype/contracts/pets/tasks";
import { GamePlayerStateModel } from "@hype/db";

import { PLAY_ACTIVE } from "../../challenges/mode-modules";
import { PET_WEEK } from "../../challenges/pet-week-pack";
import { giveCopy, makePlayer } from "../../inventory/history-test-helpers";
import { equipItem } from "../../inventory/loadout";
import { hatchEgg } from "../../inventory/pets/hatch";
import { givePet } from "../../inventory/pets/testing";
import { playerOf } from "../economy/pet.fixtures";
import {
	A,
	counters,
	join,
	setupSuite,
	suite,
} from "./challenges-contracts.fixtures";
import {
	COMMON_EGG,
	clockTo,
	feed,
	gemsPaid,
	held,
	itemOf,
	meal,
	OPEN,
	played,
	prepare,
	progressOf,
	progressTo,
	rowOf,
	setFood,
} from "./pet-week.fixtures";

setupSuite();
afterEach(() => {
	setSystemTime();
});

test("the job puts the pack in place", async () => {
	// Imported here: the app's env has to be set first.
	const { CODE_PACKS } = await import("../../../jobs/pkg-challenges");
	expect(CODE_PACKS.map(({ key }) => key)).toContain(PET_WEEK.key);
});

describe("Pet Week", () => {
	test("the whole week: the egg, the hatch, the minutes, the meals, one bonus", async () => {
		await prepare();
		await join(A);
		const player = await playerOf(A);

		// Before it opens nothing counts, not even a hatch.
		const early = await giveCopy(player, await itemOf(COMMON_EGG));
		await hatchEgg(player, early.id);
		expect(await rowOf(player, "pet_hatch")).toBeNull();

		await clockTo(OPEN);
		expect(await progressOf(player, "pet_hatch")).toBe(0);

		// The last of the two hours pays the egg, once.
		expect(await held(player, COMMON_EGG)).toHaveLength(0);
		await progressTo(player, PLAY_ACTIVE, 119);
		const play = await rowOf(player, PLAY_ACTIVE);
		counters(A, { [`challenge:${String(play?._id)}`]: 1 });
		await suite.sim.flush({ duplicate: true });
		const eggs = await held(player, COMMON_EGG);
		expect(eggs).toHaveLength(1);

		// Asked twice at once: one hatch and one point.
		const eggId = String(eggs[0]?._id);
		const tries = await Promise.allSettled([
			hatchEgg(player, eggId),
			hatchEgg(player, eggId),
		]);
		const hatched = tries.flatMap((t) =>
			t.status === "fulfilled" ? [t.value.pet.id] : []
		);
		expect(hatched).toHaveLength(1);
		const [petId = ""] = hatched;
		expect(await rowOf(player, "pet_hatch")).toMatchObject({
			progress: 1,
			status: "completed",
		});

		// Eight minutes with the pet are eight points, also when sent again.
		await equipItem(player, petId, 0, PET_SLOT_ID);
		await clockTo("2027-01-04T10:00:00Z");
		played(480, 60);
		await suite.sim.flush({ duplicate: true });
		expect(await progressOf(player, "pet_play")).toBe(8);
		await progressTo(player, "pet_play", 119);
		played(60, 0);
		await suite.sim.flush();
		expect((await rowOf(player, "pet_play"))?.status).toBe("completed");

		await meal(player, petId);
		await meal(player, petId);
		expect(await progressOf(player, "pet_feed")).toBe(2);
		expect(await gemsPaid(player)).toEqual([]);

		// The third meal finishes the pack; a fourth pays nothing more.
		await meal(player, petId);
		expect((await rowOf(player, "pet_feed"))?.status).toBe("completed");
		await meal(player, petId);
		expect(await gemsPaid(player)).toEqual([500]);
		const treats = await held(player, petFoodFunction("robo_sandvich"));
		expect(treats).toHaveLength(2);
	}, 60_000);

	test("counts for a player who is only on the website", async () => {
		await prepare();
		const player = await makePlayer("visitor");
		const pet = await givePet(player);
		setSystemTime(new Date("2027-01-05T09:00:00Z"));
		await meal(player, pet.id);
		expect(await progressOf(player, "pet_feed")).toBe(1);
		// A meal the pet refuses is no meal.
		await setFood(pet.id, 100);
		await expect(feed(player, pet.id, "bread")).rejects.toMatchObject({
			code: "PET_FULL",
		});
		expect(await progressOf(player, "pet_feed")).toBe(1);
	});

	test("a day adds no more than its limit, and the next day counts again", async () => {
		await prepare();
		const player = await makePlayer("cook");
		const pet = await givePet(player);
		setSystemTime(new Date("2027-01-05T09:00:00Z"));
		await meal(player, pet.id);
		const { dailyMax } = PET_TASK_RULES.pet_feed;
		await GamePlayerStateModel.updateOne(
			{ steamId: player.steamId },
			{ $set: { "daily.totals.pet:task:pet_feed": dailyMax } }
		);
		await meal(player, pet.id);
		expect(await progressOf(player, "pet_feed")).toBe(1);
		setSystemTime(new Date("2027-01-06T09:00:00Z"));
		await meal(player, pet.id);
		expect(await progressOf(player, "pet_feed")).toBe(2);
	});

	test("nothing counts once it has ended", async () => {
		await prepare();
		const player = await makePlayer("late");
		const pet = await givePet(player);
		setSystemTime(new Date("2027-01-09T15:59:00Z"));
		await meal(player, pet.id);
		setSystemTime(new Date("2027-01-09T16:00:00Z"));
		await meal(player, pet.id);
		expect(await progressOf(player, "pet_feed")).toBe(1);
	});
});
