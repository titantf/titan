// "Worn in game" (/api/worn-look): who sees the looks, and the hide switch.
import { beforeEach, describe, expect, test } from "bun:test";
import type { WornLooks } from "@hype/contracts/worn-look";

const { call, signIn } = await import("./titles.harness");
const { GamePlayerLookModel } = await import("@hype/db");

const HAT = { def: 378, model: "player/items/soldier/hat", quality: 6 };

async function wearing(profile: Record<string, unknown> = {}) {
	const player = await signIn("user", profile);
	await GamePlayerLookModel.create({
		looks: {
			soldier: {
				at: new Date("2026-12-01T10:00:00Z"),
				items: [HAT],
				team: "red",
			},
			spy: {
				at: new Date("2026-12-02T10:00:00Z"),
				items: [{ def: 30_996, effect: 13, paint: 111, paint2: 222 }],
				team: "blu",
			},
		},
		steamId: player.steamId,
		userId: player.userId,
	});
	return player;
}

const read = async (steamId: string, as?: { cookie: string }) =>
	(await (
		await call("GET", `/api/worn-look/players/${steamId}`, as)
	).json()) as WornLooks;

const NONE = { hidden: false, looks: [] };

beforeEach(async () => {
	await GamePlayerLookModel.deleteMany({});
});

describe("/api/worn-look", () => {
	test("anyone sees the looks, newest first, in the paint of the team", async () => {
		const player = await wearing();
		const body = await read(player.steamId);
		expect(body.hidden).toBe(false);
		expect(body.looks.map((look) => look.class)).toEqual(["spy", "soldier"]);
		expect(body.looks[0]?.items[0]).toEqual({
			def: 30_996,
			effect: 13,
			model: null,
			paint: 222,
			quality: null,
			style: null,
		});
		expect(body.looks[1]?.items[0]?.paint).toBeNull();
	});

	test("a player nobody saw in game has no looks, nor has one without an account", async () => {
		const player = await signIn();
		expect(await read(player.steamId)).toEqual(NONE);
		const res = await call("GET", "/api/worn-look/players/76561198999999999");
		expect(res.status).toBe(200);
		expect(await res.json()).toEqual(NONE);
	});

	test("a hidden card is empty for everyone but its owner", async () => {
		const player = await wearing();
		const other = await signIn();
		expect(
			(await call("PUT", "/api/worn-look", null, { hidden: true })).status
		).toBe(401);
		const res = await call("PUT", "/api/worn-look", player, { hidden: true });
		expect(res.status).toBe(200);
		expect(await res.json()).toEqual({ hidden: true });
		expect(await read(player.steamId)).toEqual(NONE);
		expect(await read(player.steamId, other)).toEqual(NONE);
		const own = await read(player.steamId, player);
		expect(own.hidden).toBe(true);
		expect(own.looks).toHaveLength(2);

		await call("PUT", "/api/worn-look", player, { hidden: false });
		expect((await read(player.steamId)).looks).toHaveLength(2);
	});

	test("a private profile keeps its looks to itself", async () => {
		const player = await wearing({ settings: { privateProfile: true } });
		expect(await read(player.steamId)).toEqual(NONE);
		expect((await read(player.steamId, player)).looks).toHaveLength(2);
	});
});
