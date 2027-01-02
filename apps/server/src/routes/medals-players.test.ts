// GET /api/medals/players/:steamId (#769): anyone's medals for the profile's
// Medals card. Signed out works and is cached publicly; the donor total is
// its tier only and the join date its day; nothing of the account (ids,
// email, amounts) is in the answer; a private profile answers only its owner;
// commits count only while the player shows their GitHub account (#489).
import { afterAll, beforeAll, describe, expect, spyOn, test } from "bun:test";

import {
	clearTestDatabase,
	resetTestDatabase,
	SERVER_TEST_DB_URL,
} from "../testing/db";

process.env.DATABASE_URL =
	process.env.MEDALS_PLAYERS_TEST_DATABASE_URL ?? SERVER_TEST_DB_URL;
process.env.JOBS_ENABLED = "false";
process.env.GAME_REV_WATCHER = "false";
process.env.CLIENT_IP_HEADER = "x-real-ip";

const { LEGACY_BADGE_TITAN2 } = await import("@hype/contracts/flair-catalog");
const { playerMedalsSchema } = await import("@hype/contracts/medal-progress");
const {
	AccountModel,
	DonationModel,
	LegacyVeteranModel,
	MedalGrantModel,
	mongoose,
	ProfileModel,
	SessionModel,
	UserModel,
} = await import("@hype/db");
const { createApp } = await import("../app");
const { auth } = await import("../services");
const { ENV } = await import("../env.server");
const { makeUser, mintSession } = await import("../authz/personas");
const { sessionCookie } = await import("../testing/session-users");

const app = createApp();
const ORIGIN = new URL(ENV.BETTER_AUTH_URL).origin;
const env = { auth, origin: ORIGIN, secret: ENV.BETTER_AUTH_SECRET };
let ip = 0;

function get(path: string, cookie?: string) {
	ip += 1;
	return app.request(path, {
		headers: {
			...(cookie ? { cookie } : {}),
			origin: ORIGIN,
			"x-real-ip": `10.46.0.${ip % 250}`,
		},
	});
}

const changeGitHub = (method: string, cookie: string, body?: unknown) =>
	app.request("/api/core/settings/connections/github", {
		...(body === undefined ? {} : { body: JSON.stringify(body) }),
		headers: { "content-type": "application/json", cookie, origin: ORIGIN },
		method,
	});

beforeAll(async () => {
	await resetTestDatabase();
	await Promise.all(
		[
			AccountModel,
			UserModel,
			SessionModel,
			ProfileModel,
			DonationModel,
			LegacyVeteranModel,
		].map((m) => m.init())
	);
}, 60_000);

afterAll(async () => {
	await clearTestDatabase();
	await mongoose.disconnect();
});

describe("GET /api/medals/players/:steamId", () => {
	test("signed out: the medals, cached publicly, with the donor total as its tier", async () => {
		const player = await makeUser(env, "user", "medals-public");
		const userId = new mongoose.Types.ObjectId(player.id);
		await DonationModel.create({
			amountCents: 3150,
			currency: "USD",
			date: new Date("2026-03-01T00:00:00.000Z"),
			months: 1,
			type: "plus",
			userId,
		});
		await LegacyVeteranModel.create({
			joinedAt: new Date("2019-04-02T10:20:30.000Z"),
			legacyId: 4601,
			steamId: player.steamId,
		});

		const res = await get(`/api/medals/players/${player.steamId}`);
		expect(res.status).toBe(200);
		expect(res.headers.get("cache-control")).toContain("public");
		const text = await res.text();
		const body = playerMedalsSchema.parse(JSON.parse(text));
		// $31.50 given shows as the $25 tier, never the amount.
		expect(body.progress.donatedCents).toBe(2500);
		expect(body.flair).toEqual({
			badgeYear: 2019,
			owned: [LEGACY_BADGE_TITAN2],
		});
		// The Titan 2 join day, no time.
		expect(body.progress.memberSince).toBe("2019-04-02T00:00:00.000Z");
		expect(Object.keys(body).sort()).toEqual(["flair", "progress"]);
		expect(text).not.toContain(player.id);
		expect(text).not.toContain("3150");
		expect(text).not.toContain("@");
	});

	test("a private profile answers its owner only, never cached publicly", async () => {
		const owner = await makeUser(env, "user", "medals-private");
		await ProfileModel.updateOne(
			{ steamId: owner.steamId },
			{ $set: { "settings.privateProfile": true } }
		);
		const path = `/api/medals/players/${owner.steamId}`;

		const stranger = await get(path);
		expect(stranger.status).toBe(403);

		const cookie = sessionCookie(await mintSession(env, owner.id), env.secret);
		const own = await get(path, cookie);
		expect(own.status).toBe(200);
		expect(own.headers.get("cache-control") ?? "").not.toContain("public");
		const body = playerMedalsSchema.parse(await own.json());
		expect(body.progress.donatedCents).toBe(0);
		expect(body.flair).toEqual({ badgeYear: null, owned: [] });
	});

	test("hiding or unlinking GitHub takes the commits off at once, not from my own progress", async () => {
		const player = await makeUser(env, "user", "medals-github");
		const now = new Date();
		await AccountModel.collection.insertOne({
			accountId: "gh-medals",
			contributions: [
				{ commits: 12, repo: "titantf/titan" },
				{ commits: 3, repo: "titantf/hype" },
			],
			createdAt: now,
			providerId: "github",
			updatedAt: now,
			userId: new mongoose.Types.ObjectId(player.id),
			username: "octo-medals",
		});
		const cookie = sessionCookie(await mintSession(env, player.id), env.secret);
		const commits = async (url: string, as?: string) => {
			const res = await get(url, as);
			expect(res.status).toBe(200);
			return ((await res.json()) as { progress: { commits: number } }).progress
				.commits;
		};
		const path = `/api/medals/players/${player.steamId}`;
		// A visitor's read each time, so the server's copy has to be dropped.
		expect(await commits(path)).toBe(15);

		const hide = await changeGitHub("PATCH", cookie, { showOnProfile: false });
		expect(hide.status).toBe(200);
		expect(await commits(path)).toBe(0);
		const mine = await get("/api/medals/progress", cookie);
		expect(await mine.text()).toContain('"commits":15');

		const show = await changeGitHub("PATCH", cookie, { showOnProfile: true });
		expect(show.status).toBe(200);
		expect(await commits(path)).toBe(15);

		const unlink = await changeGitHub("DELETE", cookie);
		expect(await unlink.json()).toEqual({ removed: true });
		expect(await commits(path)).toBe(0);
	});

	test("pull requests count when they are more than the commits, never on top of them (#6998)", async () => {
		const player = await makeUser(env, "user", "medals-landed");
		const now = new Date();
		const account = { accountId: "gh-medals-landed", providerId: "github" };
		// Their work went onto main in commits by others: no commits of their own.
		await AccountModel.collection.insertOne({
			...account,
			createdAt: now,
			githubMergedPrs: 9,
			updatedAt: now,
			userId: new mongoose.Types.ObjectId(player.id),
			username: "octo-landed",
		});
		const cookie = sessionCookie(await mintSession(env, player.id), env.secret);
		const mine = async () => {
			const res = await get("/api/medals/progress", cookie);
			return ((await res.json()) as { commits: number }).commits;
		};
		const shown = async () =>
			playerMedalsSchema.parse(
				await (await get(`/api/medals/players/${player.steamId}`)).json()
			).progress.commits;
		expect(await mine()).toBe(9);
		expect(await shown()).toBe(9);

		await AccountModel.collection.updateOne(account, {
			$set: { contributions: [{ commits: 12, repo: "titantf/titan" }] },
		});
		expect(await mine()).toBe(12);

		const hide = await changeGitHub("PATCH", cookie, { showOnProfile: false });
		expect(hide.status).toBe(200);
		expect(await shown()).toBe(0);
	});

	test("a medal that was given stays earned, without what the profile hides (#5792)", async () => {
		const player = await makeUser(env, "user", "medals-granted");
		const given = ["pass-number", "collector-cards-1", "contributor-1"];
		await MedalGrantModel.insertMany(
			given.map((medal) => ({
				grantedAt: new Date(),
				medal,
				source: "sync",
				userId: new mongoose.Types.ObjectId(player.id),
			}))
		);
		const path = `/api/medals/players/${player.steamId}`;
		const granted = async () =>
			playerMedalsSchema.parse(await (await get(path)).json()).progress.granted;
		// The GitHub account is not shown, so neither is its medal.
		expect(await granted()).toEqual(["pass-number", "collector-cards-1"]);

		await ProfileModel.updateOne(
			{ steamId: player.steamId },
			{ $set: { "settings.privateInventory": true } }
		);
		expect(await granted()).toEqual(["pass-number"]);

		const cookie = sessionCookie(await mintSession(env, player.id), env.secret);
		const mine = (await (await get("/api/medals/progress", cookie)).json()) as {
			granted: string[];
		};
		expect([...mine.granted].sort()).toEqual([...given].sort());
	});

	test("the roster and the GitHub account are read once each (#4616)", async () => {
		const player = await makeUser(env, "user", "medals-reads");
		const now = new Date();
		await AccountModel.collection.insertOne({
			accountId: "gh-medals-reads",
			contributions: [{ commits: 4, repo: "titantf/titan" }],
			createdAt: now,
			providerId: "github",
			updatedAt: now,
			userId: new mongoose.Types.ObjectId(player.id),
			username: "octo-reads",
		});
		await LegacyVeteranModel.create({
			joinedAt: new Date("2018-06-03T10:20:30.000Z"),
			legacyId: 4616,
			steamId: player.steamId,
		});
		const spies = {
			account: spyOn(AccountModel, "findOne"),
			accounts: spyOn(AccountModel, "find"),
			roster: spyOn(LegacyVeteranModel, "findOne"),
		};
		try {
			const res = await get(`/api/medals/players/${player.steamId}`);
			const body = playerMedalsSchema.parse(await res.json());
			expect(body.progress.commits).toBe(4);
			expect(body.progress.memberSince).toBe("2018-06-03T00:00:00.000Z");
			expect(body.flair).toEqual({
				badgeYear: 2018,
				owned: [LEGACY_BADGE_TITAN2],
			});
			expect(spies.roster).toHaveBeenCalledTimes(1);
			expect(spies.account).toHaveBeenCalledTimes(1);
			expect(spies.accounts).not.toHaveBeenCalled();
		} finally {
			for (const spy of Object.values(spies)) {
				spy.mockRestore();
			}
		}
	});

	test("an unknown player is 404, a malformed id 400", async () => {
		expect((await get("/api/medals/players/76561190000000001")).status).toBe(
			404
		);
		expect((await get("/api/medals/players/not-a-steam-id")).status).toBe(400);
	});
});
