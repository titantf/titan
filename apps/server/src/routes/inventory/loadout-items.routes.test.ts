// Unequipping an item everywhere over HTTP (#3741): one request, so a page that
// is closed halfway never leaves it on in some presets.
//   cd apps/server && bun src/scripts/test-run.ts bun test --isolate src/routes/inventory/loadout-items.routes.test.ts
import { afterAll, beforeEach, expect, test } from "bun:test";
import { createHmac } from "node:crypto";

import { clearTestDatabase, SERVER_TEST_DB_URL } from "../../testing/db";

process.env.DATABASE_URL = SERVER_TEST_DB_URL;
process.env.JOBS_ENABLED = "false";
process.env.GAME_REV_WATCHER = "false";

const { LoadoutSlotModel, mongoose, ProfileModel, StoreItemModel } =
	await import("@hype/db");
const { createApp } = await import("../../app");
const { ENV } = await import("../../env.server");
const { auth } = await import("../../services");
const { equipItem } = await import("../../services/inventory");
const { grantItems } = await import("../../services/inventory/testing");

const app = createApp();
const ORIGIN = new URL(ENV.BETTER_AUTH_URL).origin;
const TRAIL = 16;

/** A signed-in player with a profile; their session cookie. */
async function signIn(steamId: string) {
	const ctx = await auth.$context;
	const user = await ctx.internalAdapter.createUser(
		{
			email: `${steamId}@steam.invalid`,
			emailVerified: false,
			name: `off-${steamId.slice(-5)}`,
			role: "user",
		},
		{ method: "admin" }
	);
	await ProfileModel.create({
		name: `Off ${steamId.slice(-5)}`,
		steamId,
		userId: user.id,
	});
	const session = await ctx.internalAdapter.createSession(user.id);
	const signature = createHmac("sha256", ENV.BETTER_AUTH_SECRET)
		.update(session.token)
		.digest("base64");
	return {
		cookie: `hype.session_token=${encodeURIComponent(`${session.token}.${signature}`)}`,
		owner: { steamId, userId: user.id },
	};
}

async function takeOff(cookie: string | null, id: string) {
	const res = await app.request(`/api/inventory/loadout/items/${id}`, {
		headers: { origin: ORIGIN, ...(cookie ? { cookie } : {}) },
		method: "DELETE",
	});
	return { json: await res.json(), status: res.status };
}

beforeEach(clearTestDatabase);
afterAll(async () => {
	await clearTestDatabase();
	await mongoose.disconnect();
}, 60_000);

test("one request takes an item off in every preset", async () => {
	const { cookie, owner } = await signIn("76561198000000001");
	const trail = await StoreItemModel.create({
		name: "Test Trail",
		quality: "Common",
		type: "Trail",
	});
	const copy = String((await grantItems(owner, trail._id))[0]);
	await equipItem(owner, copy, 0, TRAIL);
	await equipItem(owner, copy, 3, TRAIL);

	expect((await takeOff(null, copy)).status).toBe(401);
	expect(await LoadoutSlotModel.countDocuments()).toBe(2);

	expect(await takeOff(cookie, copy)).toEqual({
		json: { cleared: 2 },
		status: 200,
	});
	expect(await LoadoutSlotModel.countDocuments()).toBe(0);
	// The same request again after a lost answer is no error.
	expect(await takeOff(cookie, copy)).toEqual({
		json: { cleared: 0 },
		status: 200,
	});
});

test("an item the player does not own is not found", async () => {
	const { cookie } = await signIn("76561198000000002");
	const gone = String(new mongoose.Types.ObjectId());
	expect((await takeOff(cookie, gone)).status).toBe(404);
	expect((await takeOff(cookie, "not-an-id")).status).toBe(400);
});
