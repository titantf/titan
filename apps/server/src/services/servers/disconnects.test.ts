import { afterAll, beforeAll, expect, test } from "bun:test";

import { mongoose, ServerDisconnectModel } from "@hype/db";
import { resetTestDatabase, SERVER_TEST_DB_URL } from "../../testing/db";
import { queryRecentDisconnects, reasonWords } from "./disconnects";

const DB_URL = process.env.SERVERS_TEST_DATABASE_URL ?? SERVER_TEST_DB_URL;

beforeAll(async () => {
	await mongoose.connect(DB_URL);
	await resetTestDatabase();
}, 60_000);

afterAll(async () => {
	await mongoose.disconnect();
});

test("the list has the players who left, not those of a server update", async () => {
	const reasons = [
		"Disconnect by user.",
		"reload",
		"mapchange-timeout",
		"reload",
	];
	await ServerDisconnectModel.create(
		reasons.map((reason, i) => ({
			createdAt: new Date(Date.UTC(2026, 11, 27, 9, 30 - i)),
			hostname: "titan.tf SG | MvM",
			map: "mvm_decoy",
			// As the game stores it: a coloured name has its code in front.
			name: i === 2 ? "<#ef8141>P2" : `P${i}`,
			reason,
			steamId: `7656119800000000${i}`,
		}))
	);
	const rows = await queryRecentDisconnects();
	expect(rows.map(({ name, reason }) => [name, reason])).toEqual([
		["P0", "Disconnect by user."],
		["P2", "Left at a map change"],
	]);
});

test("our own reasons are in words, every other one stays", () => {
	expect(reasonWords("reload")).toBe("Server update");
	expect(reasonWords("Kicked from server")).toBe("Kicked from server");
	expect(reasonWords("")).toBe("");
});
