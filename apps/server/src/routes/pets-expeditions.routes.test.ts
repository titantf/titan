// /api/pets/expeditions through the real app (#3612): it needs a sign-in, a
// retry sends the pets once and pays once, and a wrong body is refused.
//
// Run: bun test src/routes/pets-expeditions.routes.test.ts
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { randomUUID } from "node:crypto";
import type {
	CollectExpeditionResponse,
	ExpeditionsResponse,
	SendPetsResponse,
} from "@hype/contracts/pets/expeditions-api";

import {
	clearTestDatabase,
	resetTestDatabase,
	SERVER_TEST_DB_URL,
} from "../testing/db";

process.env.DATABASE_URL = SERVER_TEST_DB_URL;
process.env.JOBS_ENABLED = "false";
process.env.GAME_REV_WATCHER = "false";

const { mongoose, PetExpeditionModel } = await import("@hype/db");
const { routeHarness } = await import("../testing/route-harness");
const { givePet } = await import("../services/inventory/pets/testing");
const { app, get, makeUser, origin } = await routeHarness();

type User = Awaited<ReturnType<typeof makeUser>>;

const TRIPS = "/api/pets/expeditions";

beforeAll(async () => {
	await resetTestDatabase();
}, 60_000);

afterAll(async () => {
	await clearTestDatabase();
	await mongoose.disconnect();
}, 60_000);

async function owner(name: string) {
	const user = await makeUser(name);
	const { id } = await givePet({
		name: user.name,
		steamId: user.steamId,
		userId: new mongoose.Types.ObjectId(user.id),
	});
	return { petId: id, user };
}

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

describe("expeditions", () => {
	test("need a sign-in", async () => {
		const { petId } = await owner("Signed Out Sender");
		const press = { hours: 1, petIds: [petId], place: "ctf_2fort" };
		expect((await get(TRIPS)).status).toBe(401);
		expect((await post(TRIPS, press)).status).toBe(401);
	});

	test("a retry with the same key sends and pays once", async () => {
		const { petId, user } = await owner("Retry Sender");
		const press = { hours: 1, petIds: [petId], place: "ctf_2fort" };
		const once = { key: randomUUID(), user };
		const first = await post<SendPetsResponse>(TRIPS, press, once);
		const again = await post<SendPetsResponse>(TRIPS, press, once);
		expect(first.status).toBe(200);
		expect(again.body).toEqual(first.body);

		const { id } = first.body.trip;
		const collect = `${TRIPS}/${id}/collect`;
		expect((await post(collect, {}, { user })).code).toBe(
			"EXPEDITION_NOT_BACK"
		);
		await PetExpeditionModel.updateOne(
			{ _id: id },
			{ $set: { returnsAt: new Date() } }
		);
		const twice = { key: randomUUID(), user };
		const paid = await post<CollectExpeditionResponse>(collect, {}, twice);
		const paidAgain = await post<CollectExpeditionResponse>(collect, {}, twice);
		expect(paid.status).toBe(200);
		expect(paidAgain.body).toEqual(paid.body);
		expect((await post(collect, {}, { user })).code).toBe(
			"EXPEDITION_COLLECTED"
		);

		const mine = await get<ExpeditionsResponse>(TRIPS, user);
		expect(mine.body.trips).toEqual([]);
		expect(mine.body.recent.map((trip) => trip.id)).toEqual([id]);

		const same = await post<SendPetsResponse>(
			`${TRIPS}/${id}/again`,
			{},
			{ user }
		);
		expect(same.body.trip).toMatchObject({ hours: 1, place: "ctf_2fort" });
	});

	test("refuse a wrong map, length or team", async () => {
		const { petId, user } = await owner("Wrong Sender");
		const good = { hours: 1, petIds: [petId], place: "ctf_2fort" };
		for (const wrong of [
			{ ...good, hours: 2 },
			{ ...good, petIds: [] },
			{ ...good, petIds: Array.from({ length: 4 }, () => petId) },
			{ ...good, place: "cp_nowhere" },
		]) {
			// biome-ignore lint/performance/noAwaitInLoops: one request at a time
			expect((await post(TRIPS, wrong, { user })).status).toBe(400);
		}
	});
});
