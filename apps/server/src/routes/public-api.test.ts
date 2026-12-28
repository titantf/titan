// /api/v1 (#539): only an app's own token opens it, a private profile stays
// private, and every app has its own limit.
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { PUBLIC_API_LIMIT_PER_MINUTE } from "@hype/contracts/oauth-apps-limits";
import {
	publicPlayerSchema,
	publicServerListSchema,
} from "@hype/contracts/public-api";

import {
	clearTestDatabase,
	resetTestDatabase,
	SERVER_TEST_DB_URL,
} from "../testing/db";

process.env.DATABASE_URL = SERVER_TEST_DB_URL;
process.env.JOBS_ENABLED = "false";

const { mongoose, OauthAccessTokenModel, OauthClientModel, ProfileModel } =
	await import("@hype/db");
const { oauthHarness } = await import("../testing/oauth-app-fixtures");
const site = await oauthHarness();

beforeAll(async () => {
	await resetTestDatabase();
}, 60_000);

afterAll(async () => {
	await clearTestDatabase();
	await mongoose.disconnect();
});

const read = (path: string, token?: string) =>
	site.app.request(`/api/v1${path}`, {
		headers: token ? { authorization: `Bearer ${token}` } : {},
	});

describe("the credential", () => {
	test("nothing, a made-up token and a player's session are refused", async () => {
		const player = await site.makeUser();
		expect((await read("/servers")).status).toBe(401);
		expect((await read("/servers", "titan_token_nope")).status).toBe(401);
		const session = await site.call(player, "GET", "/api/v1/servers");
		expect(session.status).toBe(401);
	});

	test("a player's sign-in token is not an app token", async () => {
		const app = await site.registerApp(await site.makeUser());
		const player = await site.makeUser();
		const { body } = await site.exchange(
			app,
			await site.signIn(player, app.clientId)
		);
		expect((await site.userinfo(body.access_token)).status).toBe(200);
		expect((await read("/servers", body.access_token)).status).toBe(401);
	});

	test("an expired token and a turned-off app are refused", async () => {
		const app = await site.registerApp(await site.makeUser());
		const { clientId } = app;
		const old = await site.appToken(app);
		await OauthAccessTokenModel.updateMany(
			{ clientId },
			{ $set: { expiresAt: new Date(Date.now() - 1000) } }
		);
		expect((await read("/servers", old)).status).toBe(401);
		const token = await site.appToken(app);
		expect((await read("/servers", token)).status).toBe(200);
		await OauthClientModel.updateOne({ clientId }, { disabled: true });
		expect((await read("/servers", token)).status).toBe(401);
	});
});

describe("the answers", () => {
	test("servers and players have the promised shapes", async () => {
		const token = await site.appToken(
			await site.registerApp(await site.makeUser())
		);
		const player = await site.makeUser("open player");
		const servers = await read("/servers", token);
		expect(servers.status).toBe(200);
		publicServerListSchema.parse(await servers.json());

		const res = await read(`/players/${player.steamId}`, token);
		expect(res.status).toBe(200);
		const body = publicPlayerSchema.strict().parse(await res.json());
		expect(body).toMatchObject({
			name: "open player",
			private: false,
			steamId: player.steamId,
		});
		expect(body.url).toEndWith(`/u/${player.steamId}`);
		expect((await read("/players/123", token)).status).toBe(400);
		expect((await read("/players/76561197960265729", token)).status).toBe(404);
	});

	test("a name comes without the player's colour codes (#4181)", async () => {
		const token = await site.appToken(
			await site.registerApp(await site.makeUser())
		);
		const player = await site.makeUser("<#ef8141>Red Fox");
		const res = await read(`/players/${player.steamId}`, token);
		expect((await res.json()) as unknown).toMatchObject({ name: "Red Fox" });
	});

	test("a private profile answers name, avatar and level only", async () => {
		const token = await site.appToken(
			await site.registerApp(await site.makeUser())
		);
		const player = await site.makeUser("shy player");
		await ProfileModel.updateOne(
			{ steamId: player.steamId },
			{
				$set: {
					country: "NL",
					joinedAt: new Date("2024-01-01"),
					"settings.privateProfile": true,
				},
			}
		);
		const res = await read(`/players/${player.steamId}`, token);
		expect((await res.json()) as unknown).toMatchObject({
			country: null,
			joinedAt: null,
			name: "shy player",
			private: true,
		});
	});
});

test("one app at its limit does not stop another", async () => {
	const busy = await site.appToken(
		await site.registerApp(await site.makeUser(), "Busy App")
	);
	const calm = await site.appToken(
		await site.registerApp(await site.makeUser(), "Calm App")
	);
	// Two windows' worth and one more: a minute that turns over in between
	// can't let them all through.
	const statuses: number[] = [];
	for (let i = 0; i <= 2 * PUBLIC_API_LIMIT_PER_MINUTE; i += 1) {
		// biome-ignore lint/performance/noAwaitInLoops: sequential by design
		const { status } = await read("/servers", busy);
		statuses.push(status);
		if (status === 429) {
			break;
		}
	}
	expect(statuses.at(-1)).toBe(429);
	expect(statuses.filter((status) => status === 200).length).toBeGreaterThan(0);
	expect((await read("/servers", calm)).status).toBe(200);
}, 60_000);
