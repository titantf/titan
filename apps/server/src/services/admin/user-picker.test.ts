// The staff player pickers and the staff search (#1056, #1126): the player
// typed in full is first, however many players with a longer name were here
// more lately.
import { beforeAll, describe, expect, test } from "bun:test";
import { mongoose, ProfileModel } from "@hype/db";

import { makeUser, setupAdminDatabase } from "./admin.fixtures";
import { adminSearch } from "./search";
import { pickerUsers } from "./user-picker";

setupAdminDatabase();

const viewer = String(new mongoose.Types.ObjectId());

async function player(name: string, minutesAgo: number): Promise<string> {
	const { id } = await makeUser();
	const lastSeenWebAt = new Date(Date.now() - minutesAgo * 60_000);
	await ProfileModel.updateOne(
		{ userId: id },
		{ $set: { lastSeenWebAt, name } }
	);
	return String(id);
}

describe("a name typed in full", () => {
	let max = "";
	let jose = "";
	beforeAll(async () => {
		max = await player("Max", 90 * 24 * 60);
		jose = await player("José", 60);
		for (let i = 0; i < 25; i += 1) {
			// biome-ignore lint/performance/noAwaitInLoops: a few test players
			await player(`Maxim ${i}`, 60 + i);
		}
	}, 60_000);

	test("is first in the pickers", async () => {
		const found = await pickerUsers(viewer, "max", 8);
		expect(found).toHaveLength(8);
		expect(found[0]?.id).toBe(max);
		// The others stay in the order of their last visit.
		expect(found[1]?.name).toBe("Maxim 0");
	});

	test("is first in the staff search", async () => {
		const { groups } = await adminSearch("max", "mod");
		const players = groups.find((group) => group.kind === "players");
		expect(players?.items).toHaveLength(5);
		expect(players?.items[0]?.id).toBe(max);
	});

	test("is found without its accents", async () => {
		const found = await pickerUsers(viewer, "jose", 8);
		expect(found.map((row) => row.id)).toEqual([jose]);
	});
});
