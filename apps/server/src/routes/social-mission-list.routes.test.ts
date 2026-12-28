// The list of MvM missions over HTTP (#4160), for everybody and with what a
// player has: as documented, and the second one closed with the profile.
//   cd apps/server && bun test src/routes/social-mission-list.routes.test.ts
import { afterAll, beforeAll, expect, test } from "bun:test";
import type { MissionList } from "@hype/contracts/mission-list";
import {
	mongoose,
	NovusMissionCompletionModel,
	ProfileModel,
	UserModel,
} from "@hype/db";

import { clearTestDatabase, resetTestDatabase } from "../testing/db";
import { type SessionUser, sessionUserFactory } from "../testing/session-users";
import { loadTestApp } from "../testing/test-app";
import { createTestClient } from "../testing/test-client";
import { missionListResponse } from "./stats/mission-list-schemas";

const { app, authEnv } = await loadTestApp();
const call = createTestClient(app, { origin: authEnv.origin });
const newUser = sessionUserFactory(authEnv, {
	steamIdBase: 76_561_198_730_000_000n,
});
const PUBLIC = "/api/stats/leaderboards/missions/list";
const listOf = (steamId: string) =>
	`/api/social/profiles/${steamId}/missions/list`;
const COAL = "mvm_coaltown";

const users = {} as Record<"hidden" | "mod" | "open" | "other", SessionUser>;

beforeAll(async () => {
	await resetTestDatabase();
	await Promise.all([UserModel.init(), ProfileModel.init()]);
	users.open = await newUser("user", { name: "Ada Open" });
	users.hidden = await newUser("user", {
		name: "Ada Hidden",
		profile: { settings: { privateProfile: true } },
	});
	users.other = await newUser("user", { name: "Bob" });
	users.mod = await newUser("mod", { name: "Mod" });
	await NovusMissionCompletionModel.collection.insertOne({
		completedAt: new Date(Date.now() - 60_000),
		map: COAL,
		popfile: "",
		sessionId: new mongoose.Types.ObjectId(),
		stars: 3,
		steamId: users.open.steamId,
		teamSize: 1,
		time: 420,
		unranked: "",
		waves: 1,
		wavesPlayed: 1,
		x1000: false,
	});
}, 60_000);

afterAll(async () => {
	await clearTestDatabase();
	await mongoose.disconnect();
});

test("everybody gets the records, as documented and without a player", async () => {
	for (const user of [undefined, users.open]) {
		// biome-ignore lint/performance/noAwaitInLoops: one request at a time
		const res = await call("GET", `${PUBLIC}?records=with`, { user });
		expect(res.status).toBe(200);
		expect(res.headers.get("cache-control")).toStartWith("public");
		const body = (await res.json()) as MissionList;
		expect(missionListResponse.parse(body)).toEqual(body);
		expect(body.own).toBeNull();
		expect(body.items.map(({ id }) => id)).toEqual([COAL]);
		expect(body.items[0]).toMatchObject({ record: { seconds: 420 }, runs: 1 });
		expect(body.items[0]).not.toHaveProperty("mine");
		expect(body.facets.yours).toEqual([]);
	}
});

test("the choices of a player need one", async () => {
	expect((await call("GET", `${PUBLIC}?sort=next`)).status).toBe(400);
	expect((await call("GET", `${PUBLIC}?sort=nothing`)).status).toBe(400);
	const own = `${listOf(users.open.steamId)}?sort=next&yours=stars&q=coal`;
	expect((await call("GET", own)).status).toBe(200);
});

test("everybody can read an open player's list, as documented", async () => {
	for (const user of [undefined, users.other, users.open]) {
		// biome-ignore lint/performance/noAwaitInLoops: one request at a time
		const res = await call(
			"GET",
			`${listOf(users.open.steamId)}?records=with`,
			{ user }
		);
		expect(res.status).toBe(200);
		expect(res.headers.get("cache-control")).not.toContain("public");
		const body = (await res.json()) as MissionList;
		expect(missionListResponse.parse(body)).toEqual(body);
		expect(body.own?.owner).toEqual({
			avatar: expect.any(String),
			isOwner: user === users.open,
			name: "Ada Open",
			steamId: users.open.steamId,
		});
		expect(body.own?.totals.missions.done).toBe(1);
		expect(body.items[0]).toMatchObject({
			id: COAL,
			mine: { finished: true, rank: 1, stars: 3 },
		});
	}
});

test("a private player's list is for them and staff only", async () => {
	for (const [user, status] of [
		[undefined, 403],
		[users.other, 403],
		[users.hidden, 200],
		[users.mod, 200],
	] as const) {
		// biome-ignore lint/performance/noAwaitInLoops: one request at a time
		const res = await call("GET", listOf(users.hidden.steamId), { user });
		expect(res.status).toBe(status);
		expect(res.headers.get("cache-control")).not.toContain("public");
	}
});

test("a player without a profile is a 404", async () => {
	expect((await call("GET", listOf("76561198999999999"))).status).toBe(404);
});
