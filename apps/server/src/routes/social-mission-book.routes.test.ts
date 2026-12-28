// The MvM Book of a player over HTTP (#4074): as documented, and closed with the
// profile.
//   cd apps/server && bun test src/routes/social-mission-book.routes.test.ts
import { afterAll, beforeAll, expect, test } from "bun:test";
import type { MissionBook } from "@hype/contracts/mission-book";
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
import { missionBookResponse } from "./stats/mission-book-schemas";

const { app, authEnv } = await loadTestApp();
const call = createTestClient(app, { origin: authEnv.origin });
const newUser = sessionUserFactory(authEnv, {
	steamIdBase: 76_561_198_720_000_000n,
});
const bookOf = (steamId: string) =>
	`/api/social/profiles/${steamId}/missions/book`;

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
		map: "mvm_coaltown",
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

test("everybody can read an open player's book, as documented", async () => {
	for (const user of [undefined, users.other, users.open]) {
		// biome-ignore lint/performance/noAwaitInLoops: one request at a time
		const res = await call("GET", bookOf(users.open.steamId), { user });
		expect(res.status).toBe(200);
		expect(res.headers.get("cache-control")).not.toContain("public");
		const body = (await res.json()) as MissionBook;
		expect(missionBookResponse.parse(body)).toEqual(body);
		expect(body.owner).toEqual({
			avatar: expect.any(String),
			isOwner: user === users.open,
			name: "Ada Open",
			steamId: users.open.steamId,
		});
		expect(body.totals.missions.done).toBe(1);
	}
});

test("a private player's book is for them and staff only", async () => {
	for (const [user, status] of [
		[undefined, 403],
		[users.other, 403],
		[users.hidden, 200],
		[users.mod, 200],
	] as const) {
		// biome-ignore lint/performance/noAwaitInLoops: one request at a time
		const res = await call("GET", bookOf(users.hidden.steamId), { user });
		expect(res.status).toBe(status);
		expect(res.headers.get("cache-control")).not.toContain("public");
	}
});

test("a player without a profile is a 404", async () => {
	expect((await call("GET", bookOf("76561198999999999"))).status).toBe(404);
});
