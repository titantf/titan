// GET /api/tf2/steam/status and /players/resolve: whether the player search
// can be used, and the player behind an id, a profile link or a name. Only a
// /id/ link or a Steam profile name asks Steam (ResolveVanityURL, through the
// fake Steam); ids, /profiles/ links and titan.tf names need no Steam call.
import { describe, test } from "bun:test";
import type { ResolvedPlayer, SteamStatus } from "@hype/contracts/tf2-steam";
import { PLAYER_QUERY_MAX } from "@hype/contracts/tf2-steam";

import { TEST_STEAM_KEY } from "../../services/tf2/steam/testing/fake-steam";
import {
	db,
	errorOf,
	expect,
	get,
	makeUser,
	ok,
	registerSteamSuite,
	STRANGER,
	steam,
	useSteam,
} from "./testing/kit";

registerSteamSuite();

const resolve = (q: string) =>
	get(`/players/resolve?q=${encodeURIComponent(q)}`);

describe("GET /status", () => {
	test("says the search works when the server has a key, signed out too", async () => {
		const res = await get("/status");
		expect(await ok<SteamStatus>(res)).toEqual({ profileSearch: true });
		expect(res.headers.get("cache-control")).toStartWith("public");
		expect(steam.calls).toHaveLength(0);
	});

	test("any query key is 400 VALIDATION_ERROR", async () => {
		const res = await get("/status?refresh=true");
		expect(res.status).toBe(400);
		expect((await errorOf(res)).code).toBe("VALIDATION_ERROR");
	});

	test("says it does not without a key", async () => {
		useSteam({ key: undefined });
		expect(await ok<SteamStatus>(await get("/status"))).toEqual({
			profileSearch: false,
		});
	});
});

describe("GET /players/resolve", () => {
	test("a SteamID64 needs no lookup; a player without a titan.tf account has no titan side", async () => {
		expect(await ok<ResolvedPlayer>(await resolve(STRANGER))).toEqual({
			source: "steam-id",
			steamId: STRANGER,
			titan: null,
		});
		expect(steam.calls).toHaveLength(0);
	});

	test("a /profiles/ link answers its id with the titan.tf name and avatar", async () => {
		const user = await makeUser({
			avatar: "avatars/a.png",
			username: "rocketman",
		});
		const player = await ok<ResolvedPlayer>(
			await resolve(
				`https://steamcommunity.com/profiles/${user.steamId}/inventory`
			)
		);
		expect(player).toEqual({
			source: "profile-url",
			steamId: user.steamId,
			titan: {
				avatar: "avatars/a.png",
				name: user.name,
				username: "rocketman",
			},
		});
		expect(steam.calls).toHaveLength(0);
	});

	test("a titan.tf username is found without asking Steam", async () => {
		const user = await makeUser({ username: "medicmain" });
		const player = await ok<ResolvedPlayer>(await resolve("MedicMain"));
		expect(player).toMatchObject({ source: "titan", steamId: user.steamId });
		expect(player.titan?.username).toBe("medicmain");
		expect(steam.calls).toHaveLength(0);
	});

	test("a /id/ link asks Steam for the profile name, once", async () => {
		steam.setVanity("gabelogannewell", STRANGER);
		const link = "steamcommunity.com/id/gabelogannewell/";
		expect(await ok<ResolvedPlayer>(await resolve(link))).toEqual({
			source: "vanity",
			steamId: STRANGER,
			titan: null,
		});
		await ok(await resolve(link));
		expect(steam.calls).toHaveLength(1);
	});

	test("a bare name nobody on titan.tf has is tried as a Steam profile name", async () => {
		steam.setVanity("some_steam_name", STRANGER);
		const player = await ok<ResolvedPlayer>(await resolve("some_steam_name"));
		expect(player).toMatchObject({ source: "vanity", steamId: STRANGER });
		expect(steam.calls).toHaveLength(1);
	});

	test("a name nobody has is 404 NOT_FOUND", async () => {
		const res = await resolve("nobody_has_this");
		expect(res.status).toBe(404);
		expect((await errorOf(res)).code).toBe("NOT_FOUND");
		// A name Steam cannot have (a space) is not sent to Steam at all.
		const spaced = await resolve("no body");
		expect(spaced.status).toBe(404);
		expect(steam.calls).toHaveLength(1);
	});

	test("what is no id, link or name is 400 VALIDATION_ERROR, and Steam is not asked", async () => {
		for (const q of [
			"",
			"https://evil.example/id/someone",
			"steamcommunity.com/profiles/123",
			"x".repeat(PLAYER_QUERY_MAX + 1),
		]) {
			// biome-ignore lint/performance/noAwaitInLoops: one query at a time
			const res = await resolve(q);
			expect(`${q.slice(0, 40)}: ${res.status}`).toBe(`${q.slice(0, 40)}: 400`);
			expect((await errorOf(res)).code).toBe("VALIDATION_ERROR");
		}
		const missing = await get("/players/resolve");
		expect(missing.status).toBe(400);
		const unknownKey = await get(`/players/resolve?q=${STRANGER}&page=2`);
		expect(unknownKey.status).toBe(400);
		expect((await errorOf(unknownKey)).code).toBe("VALIDATION_ERROR");
		expect(steam.calls).toHaveLength(0);
	});

	test("Steam failures of a lookup are mapped, and never carry the key", async () => {
		steam.failNext({ status: 500 });
		const down = await resolve("steamcommunity.com/id/downname");
		expect(down.status).toBe(502);
		const downBody = await down.text();
		expect(JSON.parse(downBody).error.code).toBe("STEAM_UNAVAILABLE");
		expect(downBody).not.toContain(TEST_STEAM_KEY);

		useSteam({ key: undefined });
		const off = await resolve("steamcommunity.com/id/offname");
		expect(off.status).toBe(503);
		expect((await errorOf(off)).code).toBe("STEAM_NOT_CONFIGURED");
		expect(steam.calls).toHaveLength(1);
	});

	test("the site's spent call budget is 503 STEAM_RATE_LIMITED before Steam is asked", async () => {
		useSteam({ perMinute: 1 });
		steam.setVanity("first_name", STRANGER);
		steam.setVanity("second_name", STRANGER);
		await ok(await resolve("steamcommunity.com/id/first_name"));
		const spent = await resolve("steamcommunity.com/id/second_name");
		expect(spent.status).toBe(503);
		expect((await errorOf(spent)).code).toBe("STEAM_RATE_LIMITED");
		expect(Number(spent.headers.get("retry-after"))).toBeGreaterThan(0);
		expect(steam.calls).toHaveLength(1);
		// What needs no Steam call still answers.
		await ok(await resolve(STRANGER));
	});

	test("the found player's titan side is read from the database as it is now", async () => {
		const user = await makeUser();
		await db.ProfileModel.updateOne(
			{ userId: user.id },
			{ $set: { name: "Renamed" } }
		);
		const player = await ok<ResolvedPlayer>(await resolve(user.steamId));
		expect(player.titan?.name).toBe("Renamed");
	});
});
