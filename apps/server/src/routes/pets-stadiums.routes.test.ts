// /api/pets/stadiums through the real app (#3613): anyone reads them, going in
// needs a sign-in, and a retry sends the pet once.
//
// Run: bun test src/routes/pets-stadiums.routes.test.ts
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { randomUUID } from "node:crypto";
import type {
	StadiumDetail,
	StadiumsResponse,
} from "@hype/contracts/pets/stadiums-api";

import {
	clearTestDatabase,
	resetTestDatabase,
	SERVER_TEST_DB_URL,
} from "../testing/db";

process.env.DATABASE_URL = SERVER_TEST_DB_URL;
process.env.JOBS_ENABLED = "false";
process.env.GAME_REV_WATCHER = "false";

const { mongoose } = await import("@hype/db");
const { routeHarness } = await import("../testing/route-harness");
const { givePet } = await import("../services/inventory/pets/testing");
const { openServer, playOn } = await import(
	"../services/inventory/pets/stadium-testing"
);
const { app, get, makeUser, origin } = await routeHarness();

type User = Awaited<ReturnType<typeof makeUser>>;

const LIST = "/api/pets/stadiums";
const MAP = `${LIST}/pl_upward`;

beforeAll(async () => {
	await resetTestDatabase();
}, 60_000);

afterAll(async () => {
	await clearTestDatabase();
	await mongoose.disconnect();
}, 60_000);

async function post<T>(
	path: string,
	body: unknown,
	{ key = randomUUID(), user }: { key?: string; user?: User } = {}
) {
	const res = await app.request(path, {
		body: JSON.stringify(body),
		headers: {
			"content-type": "application/json",
			"idempotency-key": key,
			origin,
			...(user ? { cookie: user.cookie } : {}),
		},
		method: "POST",
	});
	const json = (await res.json()) as T & { error?: { code?: string } };
	return { body: json, code: json.error?.code, status: res.status };
}

describe("stadiums", () => {
	test("anyone reads them, and a player puts a pet in once", async () => {
		const user = await makeUser("Stadium Holder");
		const player = {
			name: user.name,
			steamId: user.steamId,
			userId: new mongoose.Types.ObjectId(user.id),
		};
		const { id: petId } = await givePet(player);
		const server = await openServer(["pl_upward", "ctf_2fort"]);
		await playOn(server, "pl_upward", [player], new Date());

		const open = await get<StadiumsResponse>(LIST);
		expect(open.status).toBe(200);
		expect(open.body.rows.map(({ map }) => map).sort()).toEqual([
			"ctf_2fort",
			"pl_upward",
		]);
		expect(open.body.here).toBeNull();
		expect((await post(`${MAP}/pets`, { petId })).status).toBe(401);
		expect((await post(`${MAP}/pets`, {}, { user })).status).toBe(400);

		const once = { key: randomUUID(), user };
		const first = await post<StadiumDetail>(`${MAP}/pets`, { petId }, once);
		const again = await post<StadiumDetail>(`${MAP}/pets`, { petId }, once);
		expect(first.status).toBe(200);
		expect(first.body.defenders).toHaveLength(1);
		expect(again.body).toEqual(first.body);

		const held = await get<StadiumDetail>(`${MAP}_final1`);
		expect(held.body.holder?.player?.name).toBe("Stadium Holder");
		expect(held.body.you).toBeNull();
		const home = await post<StadiumDetail>(`${MAP}/call-back`, {}, { user });
		expect(home.body.defenders).toEqual([]);
		expect((await post(`${MAP}/call-back`, {}, { user })).code).toBe(
			"NO_PET_THERE"
		);
	});

	test("an unknown map and a team of four are refused", async () => {
		const user = await makeUser("Stadium Stranger");
		const missing = await get<{ error: { code: string } }>(
			`${LIST}/pl_nowhere`
		);
		expect(missing.status).toBe(404);
		expect(missing.body.error.code).toBe("STADIUM_NOT_FOUND");
		const petIds = ["1", "2", "3", "4"].map((digit) => digit.repeat(24));
		expect((await post(`${MAP}/challenge`, { petIds }, { user })).status).toBe(
			400
		);
	});
});
