// Who an inventory address belongs to: the same player as the profile page.
//   cd apps/server && bun src/scripts/test-run.ts bun test --isolate src/routes/inventory/find-profile.test.ts
import { afterAll, beforeAll, describe, expect, test } from "bun:test";

import { clearTestDatabase, SERVER_TEST_DB_URL } from "../../testing/db";

process.env.DATABASE_URL = SERVER_TEST_DB_URL;
process.env.JOBS_ENABLED = "false";
process.env.GAME_REV_WATCHER = "false";

const { mongoose, ProfileModel } = await import("@hype/db");
await import("../../services");
const { resolveProfile } = await import("../../services/social/profiles");
const { findProfile } = await import("./shared");

type Context = Parameters<typeof findProfile>[0];
// Only "me" reads the context.
const context = {} as Context;

const NAMED = "76561198330000001";
const LINKED = "76561198330000002";

const found = async (query: string) =>
	(await findProfile(context, query))?.steamId ?? null;

beforeAll(async () => {
	await clearTestDatabase();
	// The username first, so an unordered lookup would meet it first.
	await ProfileModel.create({
		name: "Named",
		steamId: NAMED,
		userId: new mongoose.Types.ObjectId(),
		username: "shared-word",
	});
	await ProfileModel.create({
		customUrl: "shared-word",
		name: "Linked",
		steamId: LINKED,
		userId: new mongoose.Types.ObjectId(),
		username: "linked-name",
	});
});

afterAll(async () => {
	await clearTestDatabase();
	await mongoose.disconnect();
}, 60_000);

describe("findProfile", () => {
	test("a custom URL goes before a username, in any case", async () => {
		expect(await found("shared-word")).toBe(LINKED);
		expect(await found("Shared-Word")).toBe(LINKED);
	});

	test("opens the same player as the profile page", async () => {
		const keys = ["shared-word", "linked-name", NAMED, LINKED];
		const onPage = await Promise.all(keys.map((key) => resolveProfile(key)));
		expect(await Promise.all(keys.map(found))).toEqual(
			onPage.map((profile) => profile?.steamId ?? null)
		);
	});

	test("finds a player by username, and nobody by an unknown word", async () => {
		expect(await found("LINKED-NAME")).toBe(LINKED);
		expect(await found("nobody-here")).toBeNull();
	});
});
