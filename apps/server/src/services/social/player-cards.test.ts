// GET /api/social/players: what stands beside a name, for many players at once.
//   cd apps/server && bun test src/services/social/player-cards.test.ts
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { PlayerCards } from "@hype/contracts/social";
import { PLAYER_CARDS_MAX } from "@hype/contracts/social-limits";
import { mongoose, ProfileModel, UserModel } from "@hype/db";
import { Hono } from "hono";

import { type AppEnv, onError } from "../../lib/http";
import { playerCardRoutes } from "../../routes/social/players";
import {
	clearTestDatabase,
	resetTestDatabase,
	SERVER_TEST_DB_URL,
} from "../../testing/db";
import { calculateLevel } from "../core/level";
import { readPlayerCards } from "./player-cards";

const id = (n: number) => String(76_561_198_760_000_000n + BigInt(n));

async function player(
	n: number,
	fields: Record<string, unknown>,
	role = "user"
) {
	const userId = new mongoose.Types.ObjectId();
	await UserModel.collection.insertOne({
		_id: userId,
		email: `card${n}@example.com`,
		name: `P${n}`,
		role,
		steamId: id(n),
	});
	await ProfileModel.collection.insertOne({
		avatar: `https://example.com/${n}.jpg`,
		name: `P${n}`,
		steamId: id(n),
		userId,
		...fields,
	});
}

beforeAll(async () => {
	if (mongoose.connection.readyState !== 1) {
		await mongoose.connect(SERVER_TEST_DB_URL);
	}
	await resetTestDatabase();
	await player(1, {
		nameColor: "#3db4f2",
		plusUntil: new Date(Date.now() + 86_400_000),
		score: 90_000,
	});
	await player(2, { score: 30_000, settings: { privateProfile: true } });
	await player(3, { score: 0, settings: { undercover: true } }, "mod");
}, 60_000);

afterAll(async () => {
	await clearTestDatabase();
	await mongoose.disconnect();
});

test("reads every player at once; an unknown player is left out", async () => {
	const { players } = await readPlayerCards([id(1), id(2), id(9)]);
	expect(Object.keys(players).sort()).toEqual([id(1), id(2)]);
	expect(players[id(1)]).toMatchObject({
		avatar: "https://example.com/1.jpg",
		badge: { kind: "plus" },
		level: calculateLevel(90_000),
		name: "P1",
		nameColor: "#3db4f2",
		plus: true,
		steamId: id(1),
	});
	expect(players[id(2)]).toMatchObject({ badge: null, name: "P2" });
	expect(await readPlayerCards([])).toEqual({ players: {} });
});

test("undercover staff show no staff mark, and no card says the role", async () => {
	const { players } = await readPlayerCards([id(3)]);
	expect(players[id(3)]?.badge).toBeNull();
	for (const field of ["id", "role", "userId", "legacyId"]) {
		expect(players[id(3)]).not.toHaveProperty(field);
	}
});

describe("the route", () => {
	const app = new Hono<AppEnv>().route("/", playerCardRoutes).onError(onError);
	const get = (ids: string) => app.request(`/?ids=${ids}`);

	test("answers a list, cached for everybody", async () => {
		const res = await get(`${id(2)},${id(1)},${id(2)}`);
		expect(res.status).toBe(200);
		expect(res.headers.get("cache-control")).toContain("public");
		const { players } = (await res.json()) as PlayerCards;
		expect(Object.keys(players).sort()).toEqual([id(1), id(2)]);
		expect(await (await app.request("/")).json()).toEqual({ players: {} });
	});

	test("takes SteamID64s only, and not too many", async () => {
		const many = (n: number) =>
			Array.from({ length: n }, (_, i) => id(i)).join(",");
		expect((await get("me")).status).toBe(400);
		expect((await get(many(PLAYER_CARDS_MAX))).status).toBe(200);
		expect((await get(many(PLAYER_CARDS_MAX + 1))).status).toBe(400);
	});
});
