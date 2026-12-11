// The drops feed through the real app with ITEMS_HISTORY_ENABLED left unset,
// as in production: GET /api/items/drops and /drops/summary answer 200 with
// the rows players found (the /drops page reads exactly these two), filters
// and the player filter work, a private player stays masked and a banned
// player's rows stay out. One copy's history and a store item's recent moves
// are still held off (404 FEATURE_OFF) and nothing in the feed links there
// unless the items switch is on.
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { DropsPage, DropsSummary } from "@hype/contracts/item-history";
import { PRIVATE_PLAYER_NAME } from "@hype/contracts/item-history";

import {
	clearTestDatabase,
	resetTestDatabase,
	SERVER_TEST_DB_URL,
} from "../testing/db";

process.env.DATABASE_URL = SERVER_TEST_DB_URL;
process.env.JOBS_ENABLED = "false";
delete process.env.ITEMS_HISTORY_ENABLED;

const { mongoose, ProfileModel, UserModel } = await import("@hype/db");
const { routeHarness } = await import("../testing/route-harness");
const { featureOn } = await import("../lib/feature-gate");
const { clearDropsCache } = await import("../services/inventory/drops-views");
const { makeStoreItem } = await import(
	"../services/inventory/history-test-helpers"
);
const { grantItems } = await import("../services/inventory/items");
const { app, get, makeUser, origin } = await routeHarness();

type User = Awaited<ReturnType<typeof makeUser>>;

const SERVER = {
	id: new mongoose.Types.ObjectId(),
	map: "pl_upward",
	name: "Titan Payload #1",
};

const asPlayer = (u: User) => ({
	name: u.name,
	steamId: u.steamId,
	userId: new mongoose.Types.ObjectId(u.id),
});

/** One copy unboxed on the test server. */
async function unbox(user: User, storeItemId: string): Promise<void> {
	const [rowId] = await grantItems(asPlayer(user), storeItemId, 1, undefined, {
		cause: { origin: "chest", server: SERVER },
	});
	if (!rowId) {
		throw new Error("nothing unboxed");
	}
}

let finder: User;
let shy: User;
let banned: User;
let itemId: string;

beforeAll(async () => {
	await resetTestDatabase();
	clearDropsCache();
	finder = await makeUser("Lucky Medic");
	shy = await makeUser("Shy Sniper");
	banned = await makeUser("Banned Bonk");
	const hat = await makeStoreItem({ name: "Feed Hat" });
	itemId = String(hat._id);
	await unbox(finder, itemId);
	await unbox(finder, itemId);
	await unbox(shy, itemId);
	await unbox(banned, itemId);
	await ProfileModel.updateOne(
		{ userId: new mongoose.Types.ObjectId(shy.id) },
		{ $set: { "settings.privateInventory": true } }
	);
	await UserModel.updateOne(
		{ _id: new mongoose.Types.ObjectId(banned.id) },
		{ $set: { banned: true } }
	);
	clearDropsCache();
}, 60_000);

afterAll(async () => {
	await clearTestDatabase();
	await mongoose.disconnect();
}, 60_000);

describe("the drops feed with item history held off", () => {
	test("the items switch reads off", () => {
		expect(featureOn("ITEMS_HISTORY_ENABLED")).toBe(false);
	});

	test("GET /api/items/drops lists the finds, public and cacheable", async () => {
		const res = await app.request("/api/items/drops?quality=Common", {
			headers: { origin },
		});
		expect(res.status).toBe(200);
		expect(res.headers.get("cache-control") ?? "").toContain("public");
		const page = (await res.json()) as DropsPage;
		const names = page.items.map((row) => row.player?.name);
		expect(names.filter((n) => n === finder.name)).toHaveLength(2);
		// The private player is masked, the banned one is left out.
		expect(names).toContain(PRIVATE_PLAYER_NAME);
		expect(names).not.toContain(shy.name);
		expect(names).not.toContain(banned.name);
		expect(JSON.stringify(page)).not.toContain(banned.steamId);
		expect(JSON.stringify(page)).not.toContain(shy.steamId);
	});

	test("the player filter answers for a public player and is empty for a private one", async () => {
		const own = await get<DropsPage>(
			`/api/items/drops?quality=Common&player=${finder.steamId}`
		);
		expect(own.status).toBe(200);
		expect(own.body.items).toHaveLength(2);
		const hidden = await get<DropsPage>(
			`/api/items/drops?quality=Common&player=${shy.steamId}`
		);
		expect(hidden.status).toBe(200);
		expect(hidden.body.items).toEqual([]);
	});

	test("a bad filter is a 400, never a 500", async () => {
		const res = await app.request("/api/items/drops?limit=0", {
			headers: { origin },
		});
		expect(res.status).toBe(400);
	});

	test("GET /api/items/drops/summary answers with today's count", async () => {
		const { body, status } = await get<DropsSummary>(
			"/api/items/drops/summary"
		);
		expect(status).toBe(200);
		expect(body.today).toBeGreaterThanOrEqual(3);
		expect(JSON.stringify(body)).not.toContain(banned.steamId);
		expect(JSON.stringify(body)).not.toContain(shy.name);
	});

	test("one copy's history and a store item's recent moves stay off", async () => {
		for (const path of [
			"/api/items/history/1",
			`/api/items/${itemId}/recent-history`,
		]) {
			// biome-ignore lint/performance/noAwaitInLoops: one route at a time
			const res = await app.request(path, { headers: { origin } });
			expect(res.status).toBe(404);
			expect(await res.json()).toMatchObject({
				error: { code: "FEATURE_OFF" },
			});
		}
	});
});
