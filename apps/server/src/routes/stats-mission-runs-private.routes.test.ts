// The MvM runs of a private profile over HTTP (#2759): only its own route shows
// them, to the player and staff, and no search finds them.
//   cd apps/server && bun test src/routes/stats-mission-runs-private.routes.test.ts
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { MissionRunList } from "@hype/contracts/mission-runs";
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

const { app, authEnv } = await loadTestApp();
const call = createTestClient(app, { origin: authEnv.origin });
const newUser = sessionUserFactory(authEnv, {
	steamIdBase: 76_561_198_710_000_000n,
});
const RUNS = "/api/stats/leaderboards/missions/runs";
const own = (user: SessionUser) =>
	`/api/social/profiles/${user.steamId}/missions/runs`;

const users = {} as Record<"hidden" | "mod" | "open" | "other", SessionUser>;

/** One finished run of the player, alone. */
async function saveRun(steamId: string, seconds: number) {
	await NovusMissionCompletionModel.collection.insertOne({
		completedAt: new Date(Date.now() - 60_000),
		map: "mvm_coaltown",
		popfile: "",
		sessionId: new mongoose.Types.ObjectId(),
		steamId,
		teamSize: 1,
		time: seconds,
		unranked: "",
		waves: 1,
		wavesPlayed: 1,
		x1000: false,
	});
}

const read = async (path: string, user?: SessionUser) => {
	const res = await call("GET", path, { user });
	expect(res.status).toBe(200);
	return (await res.json()) as MissionRunList;
};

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
	await saveRun(users.open.steamId, 420);
	await saveRun(users.hidden.steamId, 430);
}, 60_000);

afterAll(async () => {
	await clearTestDatabase();
	await mongoose.disconnect();
});

describe("the runs of a private profile", () => {
	test("are a 403 to others, with every choice", async () => {
		const listed = `${RUNS}?player=${users.hidden.steamId}`;
		for (const [path, user] of [
			[listed],
			[`${listed}&best=1`],
			[own(users.hidden)],
			[own(users.hidden), users.other],
		] as [string, SessionUser?][]) {
			// biome-ignore lint/performance/noAwaitInLoops: one request at a time
			const res = await call("GET", path, { user });
			expect(res.status).toBe(403);
			expect(res.headers.get("cache-control")).not.toContain("public");
			expect(await res.json()).toMatchObject({ error: { code: "FORBIDDEN" } });
		}
	});

	test("are there for the player and staff, and never cached for all", async () => {
		for (const user of [users.hidden, users.mod]) {
			// biome-ignore lint/performance/noAwaitInLoops: one request at a time
			const res = await call("GET", own(users.hidden), { user });
			expect(res.status).toBe(200);
			expect(res.headers.get("cache-control")).not.toContain("public");
			expect(((await res.json()) as MissionRunList).total).toBe(1);
		}
	});

	test("are not found by a search for the player", async () => {
		expect((await read(`${RUNS}?q=ada`)).total).toBe(1);
		expect((await read(`${RUNS}?q=${users.hidden.steamId}`)).total).toBe(0);
		expect((await read(`${RUNS}?q=${users.open.steamId}`)).total).toBe(1);
	});

	test("are in the runs of everybody, as on every board", async () => {
		expect((await read(RUNS)).total).toBe(2);
	});
});

test("the runs of an open profile stay public, the same on both routes", async () => {
	const res = await call("GET", `${RUNS}?player=${users.open.steamId}`);
	expect(res.status).toBe(200);
	expect(res.headers.get("cache-control")).toStartWith("public");
	const listed = (await res.json()) as MissionRunList;
	expect(listed.total).toBe(1);
	expect(await read(own(users.open))).toEqual(listed);
	expect((await read(`${own(users.open)}?map=mvm_other`)).total).toBe(0);
});
