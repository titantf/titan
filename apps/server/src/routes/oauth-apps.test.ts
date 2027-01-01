// The apps a player registers and the apps they share with (#539): only the
// owner, the secret once and as a hash, and the limits.
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { createHash, randomUUID } from "node:crypto";
import type {
	ConnectedAppList,
	OauthApp,
	OauthAppList,
	OauthAppSecret,
	OauthConsentInfo,
} from "@hype/contracts/oauth-apps";
import { OAUTH_APPS_MAX } from "@hype/contracts/oauth-apps-limits";

import {
	clearTestDatabase,
	resetTestDatabase,
	SERVER_TEST_DB_URL,
} from "../testing/db";
import type { TestUser } from "../testing/route-harness";

process.env.DATABASE_URL = SERVER_TEST_DB_URL;
process.env.JOBS_ENABLED = "false";

const { IdempotencyRecordModel, mongoose, OauthClientModel } = await import(
	"@hype/db"
);
const { oauthHarness, REDIRECT } = await import(
	"../testing/oauth-app-fixtures"
);
const site = await oauthHarness();

beforeAll(async () => {
	await resetTestDatabase();
}, 60_000);

afterAll(async () => {
	await clearTestDatabase();
	await mongoose.disconnect();
});

const BASE = "/api/oauth-apps";
const form = {
	name: "Frag Tracker",
	redirectUris: [REDIRECT],
	website: "https://frags.example",
};

const listOf = async (user: TestUser) =>
	(await (await site.call(user, "GET", BASE)).json()) as OauthAppList;

const codeOf = async (res: Response) =>
	((await res.json()) as { error: { code: string } }).error.code;

describe("registering", () => {
	test("the secret is answered once and stored as a hash only", async () => {
		const owner = await site.makeUser();
		const key = { "idempotency-key": randomUUID() };
		const res = await site.call(owner, "POST", BASE, form, key);
		expect(res.status).toBe(201);
		const { app, clientSecret } = (await res.json()) as OauthAppSecret;
		expect(clientSecret).toStartWith("titan_secret_");
		expect(app).toMatchObject({ ...form, disabled: false, players: 0 });

		const row = await OauthClientModel.collection.findOne({
			clientId: app.clientId,
		});
		const value = clientSecret.slice("titan_secret_".length);
		expect(row?.clientSecret).toBe(
			createHash("sha256").update(value).digest("base64url")
		);
		expect(row?.requirePKCE).toBe(true);
		expect(JSON.stringify(row)).not.toContain(value);

		// A retry never runs twice and never shows the secret again.
		const retry = await site.call(owner, "POST", BASE, form, key);
		expect(retry.status).toBe(409);
		expect(await retry.text()).not.toContain(value);
		const records = await IdempotencyRecordModel.find().lean();
		expect(JSON.stringify(records)).not.toContain(value);
		const list = await listOf(owner);
		expect(list.apps).toHaveLength(1);
		expect(JSON.stringify(list)).not.toContain("ecret");
	});

	test("needs a signed-in player and a good form", async () => {
		expect((await site.call(null, "POST", BASE, form)).status).toBe(401);
		const owner = await site.makeUser();
		for (const bad of [
			{ ...form, redirectUris: ["http://frags.example/callback"] },
			{ ...form, website: "http://frags.example" },
			{ ...form, skipConsent: true },
		]) {
			// biome-ignore lint/performance/noAwaitInLoops: sequential by design
			expect((await site.call(owner, "POST", BASE, bad)).status).toBe(400);
		}
		const official = await site.call(owner, "POST", BASE, {
			...form,
			name: "Titan.tf Official",
		});
		expect(official.status).toBe(400);
		expect(await codeOf(official)).toBe("NAME_NOT_ALLOWED");
		expect((await listOf(owner)).apps).toHaveLength(0);
	});

	test("a name that only reads like one of Titan's is refused too", async () => {
		const owner = await site.makeUser();
		const { clientId } = await site.registerApp(owner, "Titanium Frags");
		for (const name of [
			"Titan\u200B.tf",
			"Ti\u2060tan TF Login",
			"\u0422it\u0430n.tf",
			"\uFF34itan\uFF0Etf",
			"T1tan.tf",
			"Titan - TF",
			"0fficial login",
			"Offic\u200Dial login",
		]) {
			for (const res of [
				// biome-ignore lint/performance/noAwaitInLoops: sequential by design
				await site.call(owner, "POST", BASE, { ...form, name }),
				await site.call(owner, "PATCH", `${BASE}/${clientId}`, { name }),
			]) {
				expect(res.status).toBe(400);
				expect(await codeOf(res)).toBe("NAME_NOT_ALLOWED");
			}
		}
		const { apps } = await listOf(owner);
		expect(apps.map((app) => app.name)).toEqual(["Titanium Frags"]);
	});

	test("stops at the limit, also for requests at the same time", async () => {
		const owner = await site.makeUser();
		const answers = await Promise.all(
			Array.from({ length: OAUTH_APPS_MAX + 2 }, (_, i) =>
				site.call(owner, "POST", BASE, { ...form, name: `App ${i}` })
			)
		);
		const made = answers.filter((res) => res.status === 201).length;
		expect(made).toBeLessThanOrEqual(OAUTH_APPS_MAX);
		expect((await listOf(owner)).apps).toHaveLength(made);
		for (let left = made; left < OAUTH_APPS_MAX; left += 1) {
			// biome-ignore lint/performance/noAwaitInLoops: sequential by design
			await site.registerApp(owner, `More ${left}`);
		}
		const extra = await site.call(owner, "POST", BASE, form);
		expect(extra.status).toBe(409);
		expect(await codeOf(extra)).toBe("TOO_MANY_APPS");
	});
});

describe("managing", () => {
	test("somebody else's app is not found", async () => {
		const owner = await site.makeUser();
		const stranger = await site.makeUser();
		const { clientId } = await site.registerApp(owner);
		const path = `${BASE}/${clientId}`;
		for (const res of [
			// biome-ignore lint/performance/noAwaitInLoops: sequential by design
			await site.call(stranger, "PATCH", path, { name: "Mine now" }),
			await site.call(stranger, "POST", `${path}/secret`),
			await site.call(stranger, "DELETE", path),
		]) {
			expect(res.status).toBe(404);
		}
		expect((await listOf(stranger)).apps).toHaveLength(0);
		expect((await listOf(owner)).apps[0]?.name).toBe("Frag Tracker");
	});

	test("the owner changes an app; the old redirect address stops", async () => {
		const owner = await site.makeUser();
		const { clientId } = await site.registerApp(owner);
		const res = await site.call(owner, "PATCH", `${BASE}/${clientId}`, {
			name: "Frags 2",
			redirectUris: ["https://frags.example/new"],
		});
		expect(res.status).toBe(200);
		expect((await res.json()) as OauthApp).toMatchObject({
			name: "Frags 2",
			redirectUris: ["https://frags.example/new"],
			website: form.website,
		});
		const target = await site.authorize(owner, clientId, {
			code_challenge: "a".repeat(43),
		});
		expect(target.searchParams.get("error")).toBe("invalid_redirect");
	});

	test("a new secret ends the old one and its tokens", async () => {
		const owner = await site.makeUser();
		const app = await site.registerApp(owner);
		const token = await site.appToken(app);
		const read = (value: string) =>
			site.app.request("/api/v1/servers", {
				headers: { authorization: `Bearer ${value}` },
			});
		expect((await read(token)).status).toBe(200);

		const res = await site.call(
			owner,
			"POST",
			`${BASE}/${app.clientId}/secret`
		);
		expect(res.status).toBe(200);
		const { clientSecret } = (await res.json()) as OauthAppSecret;
		expect(clientSecret).not.toBe(app.clientSecret);
		expect((await read(token)).status).toBe(401);
		const old = await site.token(app, { grant_type: "client_credentials" });
		expect(old.body.error).toBe("invalid_client");
		const renewed = await site.appToken({ ...app, clientSecret });
		expect((await read(renewed)).status).toBe(200);
	});
});

describe("sharing", () => {
	test("the consent page names the app, its owner and what is shared", async () => {
		const owner = await site.makeUser("app maker");
		const player = await site.makeUser("the player");
		const { clientId } = await site.registerApp(owner);
		const path = `${BASE}/${clientId}/consent`;
		expect((await site.call(null, "GET", path)).status).toBe(401);
		const res = await site.call(player, "GET", path);
		expect(res.status).toBe(200);
		const info = (await res.json()) as OauthConsentInfo;
		expect(info).toEqual({
			app: {
				clientId,
				name: form.name,
				owner: { name: "app maker", steamId: owner.steamId },
				website: form.website,
			},
			player: { avatar: null, name: "the player", steamId: player.steamId },
		});
		await OauthClientModel.updateOne({ clientId }, { disabled: true });
		expect((await site.call(player, "GET", path)).status).toBe(404);
	});

	test("the consent page shows names without their colour codes", async () => {
		const owner = await site.makeUser("<#ef8141>App Maker");
		const player = await site.makeUser("<#00ff00>Red Fox");
		const { clientId } = await site.registerApp(owner);
		const res = await site.call(player, "GET", `${BASE}/${clientId}/consent`);
		const info = (await res.json()) as OauthConsentInfo;
		expect(info.app.owner?.name).toBe("App Maker");
		expect(info.player.name).toBe("Red Fox");
	});

	test("lists my connected apps, and only I can disconnect mine", async () => {
		const owner = await site.makeUser();
		const player = await site.makeUser();
		const other = await site.makeUser();
		const { clientId } = await site.registerApp(owner);
		await site.signIn(player, clientId);
		await site.signIn(other, clientId);
		const connectedOf = async (user: TestUser) =>
			(
				(await (
					await site.call(user, "GET", `${BASE}/connected`)
				).json()) as ConnectedAppList
			).apps;
		expect(await connectedOf(player)).toMatchObject([
			{ clientId, name: form.name, sharesProfile: true },
		]);
		expect((await listOf(owner)).apps[0]?.players).toBe(2);

		const path = `${BASE}/connected/${clientId}`;
		expect((await site.call(player, "DELETE", path)).status).toBe(200);
		expect(await connectedOf(player)).toHaveLength(0);
		expect(await connectedOf(other)).toHaveLength(1);
		const again = await site.call(player, "DELETE", path);
		expect(again.status).toBe(404);
		expect(await codeOf(again)).toBe("APP_NOT_CONNECTED");
	});
});
