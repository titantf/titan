// GET /api/tf2/steam/me/equipped: the signed-in player's own equipped items.
// The Steam id is always the session's linked account (no request field can
// name another), ?refresh=true asks Steam again at most once a minute, and
// forced refreshes have a budget of their own.
import { describe, test } from "bun:test";

import type { PlayerEquipped } from "@hype/contracts/tf2-steam";
import { DEFINDEX } from "../../services/tf2/steam/testing/catalog";
import { steamItem } from "../../services/tf2/steam/testing/fake-steam";
import {
	errorOf,
	expect,
	get,
	makeUser,
	makeUserWithoutSteam,
	OWN_REFRESHES,
	ok,
	registerSteamSuite,
	STRANGER,
	steam,
	useSteam,
} from "./testing/kit";

registerSteamSuite();

const shovel = steamItem({
	defindex: DEFINDEX.shovel,
	equipped: [["soldier", "melee"]],
	id: 201,
});

describe("GET /me/equipped", () => {
	test("signed out is 401 UNAUTHORIZED, and Steam is not asked", async () => {
		const res = await get("/me/equipped");
		expect(res.status).toBe(401);
		expect((await errorOf(res)).code).toBe("UNAUTHORIZED");
		expect(steam.calls).toHaveLength(0);
	});

	test("an account without a linked Steam account is 403 STEAM_ACCOUNT_REQUIRED", async () => {
		const user = await makeUserWithoutSteam();
		const res = await get("/me/equipped", { user });
		expect(res.status).toBe(403);
		expect((await errorOf(res)).code).toBe("STEAM_ACCOUNT_REQUIRED");
		expect(steam.calls).toHaveLength(0);
	});

	test("answers the session's own Steam account, whatever the query names", async () => {
		const user = await makeUser();
		steam.setBackpack(user.steamId, [shovel]);
		steam.setBackpack(STRANGER, []);
		const body = await ok<PlayerEquipped>(await get("/me/equipped", { user }));
		expect(body).toMatchObject({
			private: false,
			stale: false,
			steamId: user.steamId,
		});
		expect(body.classes.soldier).toEqual([
			{
				defindex: DEFINDEX.shovel,
				name: "Shovel",
				position: "melee",
				quality: 6,
				slot: "melee",
			},
		]);
		// No field can point the read at someone else.
		const other = await get(`/me/equipped?steamId=${STRANGER}`, { user });
		expect(other.status).toBe(400);
		expect(steam.calls.map((call) => call.params.steamid)).toEqual([
			user.steamId,
		]);
	});

	test("the owner's own titan.tf privacy does not hide their items from them", async () => {
		const user = await makeUser({
			settings: { privateInventory: true, privateProfile: true },
		});
		steam.setBackpack(user.steamId, [shovel]);
		const body = await ok<PlayerEquipped>(await get("/me/equipped", { user }));
		expect(body.private).toBe(false);
		expect(body.classes.soldier).toHaveLength(1);
	});

	test("a private Steam backpack answers private with every class empty", async () => {
		const user = await makeUser();
		steam.setPrivate(user.steamId);
		const body = await ok<PlayerEquipped>(await get("/me/equipped", { user }));
		expect(body.private).toBe(true);
		expect(Object.values(body.classes).flat()).toEqual([]);
	});

	test("?refresh=true asks Steam again, but not within a minute of the last read", async () => {
		let now = Date.now();
		useSteam({ now: () => now });
		const user = await makeUser();
		steam.setBackpack(user.steamId, [shovel]);
		await ok(await get("/me/equipped", { user }));
		await ok(await get("/me/equipped?refresh=true", { user }));
		expect(steam.calls).toHaveLength(1);
		now += 61_000;
		await ok(await get("/me/equipped", { user }));
		expect(steam.calls).toHaveLength(1);
		const fresh = await ok<PlayerEquipped>(
			await get("/me/equipped?refresh=true", { user })
		);
		expect(steam.calls).toHaveLength(2);
		expect(fresh.fetchedAt).toBe(new Date(now).toISOString());
	});

	test("refresh takes true or false only", async () => {
		const user = await makeUser();
		steam.setBackpack(user.steamId, [shovel]);
		const res = await get("/me/equipped?refresh=1", { user });
		expect(res.status).toBe(400);
		expect((await errorOf(res)).code).toBe("VALIDATION_ERROR");
		await ok(await get("/me/equipped?refresh=false", { user }));
	});

	test(`forced refreshes are limited to ${OWN_REFRESHES.per10Minutes} per ten minutes (429 RATE_LIMITED)`, async () => {
		const user = await makeUser();
		steam.setBackpack(user.steamId, [shovel]);
		for (let i = 0; i < OWN_REFRESHES.per10Minutes; i += 1) {
			// biome-ignore lint/performance/noAwaitInLoops: the limit counts in order
			await ok(await get("/me/equipped?refresh=true", { user }));
		}
		const limited = await get("/me/equipped?refresh=true", { user });
		expect(limited.status).toBe(429);
		expect((await errorOf(limited)).code).toBe("RATE_LIMITED");
		expect(Number(limited.headers.get("retry-after"))).toBeGreaterThan(0);
		// A read without refresh still answers.
		await ok(await get("/me/equipped", { user }));
	});

	test("Steam failures are mapped like any other read", async () => {
		const user = await makeUser();
		steam.failNext({ status: 500 });
		const down = await get("/me/equipped", { user });
		expect(down.status).toBe(502);
		expect((await errorOf(down)).code).toBe("STEAM_UNAVAILABLE");
	});

	test("the site's spent call budget is 503 STEAM_RATE_LIMITED before Steam is asked", async () => {
		useSteam({ perMinute: 1 });
		const first = await makeUser();
		const second = await makeUser();
		steam.setBackpack(first.steamId, [shovel]);
		steam.setBackpack(second.steamId, [shovel]);
		await ok(await get("/me/equipped", { user: first }));
		const spent = await get("/me/equipped", { user: second });
		expect(spent.status).toBe(503);
		expect((await errorOf(spent)).code).toBe("STEAM_RATE_LIMITED");
		expect(Number(spent.headers.get("retry-after"))).toBeGreaterThan(0);
		expect(steam.calls).toHaveLength(1);
	});
});
