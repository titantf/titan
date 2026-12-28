// MOTD sign-in rules (#481): expiry, single use (also under a race), the
// account linked to the SteamID (wrong SteamID, unknown account, nothing
// created or linked), never banned accounts (at mint and at landing), staff
// with player rights only (#1507),
// the per-IP landing limit, the landing headers, and logs that never hold the
// token.
import { beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { randomUUID } from "node:crypto";

import {
	BanModel,
	GameMotdTokenModel,
	RoleGrantModel,
	SessionModel,
	UserModel,
} from "@hype/db";
import { initLogger } from "evlog";

import type { App } from "../../../app";
import { REDACT_CONFIG } from "../../../lib/logging";
import { memoryRateLimits } from "../../../lib/rate-limit";
import {
	MOTD_EXCHANGE_PER_MINUTE,
	motdExchangeBucket,
} from "../../../routes/game/motd";
import { clearGameDb, setupGameTests } from "../testing/setup";
import { createSimServer, type SimServer } from "../testing/sim";
import { A, B } from "./protocol.fixtures";

const SHA256_HEX_RE = /^[0-9a-f]{64}$/;

let app: App;

type Event = Record<string, unknown>;
const events: Event[] = [];

beforeAll(async () => {
	app = await setupGameTests();
	initLogger({
		drain: (ctx) => {
			events.push(ctx.event as Event);
		},
		env: { service: "hype-server" },
		redact: REDACT_CONFIG,
		silent: true,
	});
}, 120_000);

beforeEach(async () => {
	await clearGameDb();
	memoryRateLimits.clear();
});

async function eventFor(requestId: string): Promise<Event> {
	for (let i = 0; i < 50; i += 1) {
		const found = events.find((e) => e.requestId === requestId);
		if (found) {
			return found;
		}
		// biome-ignore lint/performance/noAwaitInLoops: polling for the drain
		await new Promise((r) => setTimeout(r, 20));
	}
	throw new Error(`no wide event for ${requestId}`);
}

/** A present player on an official server. */
async function present(): Promise<SimServer> {
	const sim = await createSimServer(app);
	sim.connect(A);
	await sim.flush();
	return sim;
}

/** Mint a landing path (the flag must be on). */
async function mintPath(sim: SimServer, redirect = "/welcome?ingame=1") {
	const res = await sim.request("POST", `/players/${A}/motd-token`, {
		redirect,
	});
	expect(res.status).toBe(200);
	const { url } = (await res.json()) as { url: string };
	return new URL(url).pathname;
}

const land = (path: string, headers: Record<string, string> = {}) =>
	app.request(path, { headers });

const tokenOf = (path: string) => path.split("/").pop() as string;

const motdSessions = () =>
	SessionModel.collection.countDocuments({ scope: "game-motd" });

/** A mint is refused with this status and code, and no ticket is stored. */
async function expectNoTicket(sim: SimServer, status: number, code: string) {
	await GameMotdTokenModel.deleteMany({});
	const res = await sim.request("POST", `/players/${A}/motd-token`, {});
	expect(res.status).toBe(status);
	const body = (await res.json()) as { error: { code: string } };
	expect(body.error.code).toBe(code);
	expect(await GameMotdTokenModel.countDocuments({})).toBe(0);
}

/** A landing that signs nobody in: no cookie and no session. */
async function expectRefusedLanding(path: string) {
	const res = await land(path);
	expect(res.status).toBe(302);
	expect(res.headers.get("location")).toContain("error=motd_expired");
	expect(res.headers.get("set-cookie")).toBeNull();
	expect(await motdSessions()).toBe(0);
}

const DAY_MS = 86_400_000;

/** Every way an account is staff. */
const STAFF_ACCOUNTS: { make: () => Promise<unknown>; name: string }[] = [
	...["mod", "admin", "root"].map((role) => ({
		make: () => UserModel.updateOne({ steamId: A }, { $set: { role } }),
		name: `the role ${role}`,
	})),
	{
		make: () => RoleGrantModel.create({ flags: "b", steamId: A }),
		name: "a staff grant not yet on the user's role",
	},
];

/**
 * Staff routes of every kind and how each refuses the in-game session: no
 * staff route is on its list (lib/in-game), so they stop there (SCOPE), and
 * so do tries to raise the session.
 */
const STAFF_ROUTES: [method: string, path: string, refusal: string][] = [
	["GET", "/api/admin/overview", "403 SCOPE"],
	["GET", "/api/admin/users", "403 SCOPE"],
	["GET", "/api/game/v1/admin/events", "403 SCOPE"],
	["GET", "/api/inventory/admin/catalog", "403 SCOPE"],
	["GET", "/api/progression/admin/overview", "403 SCOPE"],
	["POST", "/api/commerce/admin/gems", "403 SCOPE"],
	["PUT", "/api/admin/staff/64b000000000000000000001", "403 SCOPE"],
	["POST", "/api/auth/admin/set-role", "404 NOT_FOUND"],
	["POST", "/api/auth/update-user", "403 SCOPE"],
	["POST", "/api/auth/update-session", "403 SCOPE"],
];

/** Every way an account is banned, with the mint answer. */
const CLOSED_ACCOUNTS: {
	close: () => Promise<unknown>;
	code: string;
	name: string;
}[] = [
	{
		close: () =>
			UserModel.updateOne({ steamId: A }, { $set: { banned: true } }),
		code: "FORBIDDEN",
		name: "a banned user",
	},
	{
		close: () => BanModel.create({ permanent: true, steamId: A }),
		code: "FORBIDDEN",
		name: "a permanent ban not yet on the user",
	},
	{
		close: () =>
			BanModel.create({
				expiresAt: new Date(Date.now() + DAY_MS),
				steamId: A,
			}),
		code: "FORBIDDEN",
		name: "a timed ban not yet on the user",
	},
];

describe("ticket rules", () => {
	test("signs in the linked account, stores only a hash and sets no-store headers", async () => {
		const sim = await present();
		const path = await mintPath(sim);
		const token = tokenOf(path);
		const doc = await GameMotdTokenModel.findOne({ steamId: A }).lean();
		expect(doc?.tokenHash).toMatch(SHA256_HEX_RE);
		expect(JSON.stringify(doc)).not.toContain(token);
		expect(
			(doc?.expiresAt.getTime() ?? 0) - (doc?.createdAt?.getTime() ?? 0)
		).toBe(60_000);
		const res = await land(path, { "user-agent": "Valve Source Client/0" });
		expect(res.status).toBe(302);
		expect(res.headers.get("location")).toBe(
			"http://localhost:3001/welcome?ingame=1"
		);
		expect(res.headers.get("cache-control")).toBe("no-store");
		expect(res.headers.get("referrer-policy")).toBe("no-referrer");
		const user = await UserModel.findOne({ steamId: A }).lean();
		const session = await SessionModel.collection.findOne({
			scope: "game-motd",
		});
		expect(String(session?.userId)).toBe(String(user?._id));
		// The player's device list tells it from their other sign-ins.
		expect(session?.userAgent).toBe("Valve Source Client/0");
	});

	test("single use: the second landing goes to the page and signs nobody in", async () => {
		const sim = await present();
		const path = await mintPath(sim);
		expect((await land(path)).headers.get("location")).not.toContain("error");
		const again = await land(path);
		expect(again.headers.get("location")).toBe(
			"http://localhost:3001/welcome?ingame=1"
		);
		expect(again.headers.get("set-cookie")).toBeNull();
		expect(await motdSessions()).toBe(1);
	});

	test("a used link is refused once its 60 s are over", async () => {
		const sim = await present();
		const path = await mintPath(sim);
		await land(path);
		await GameMotdTokenModel.updateOne(
			{ steamId: A },
			{ $set: { expiresAt: new Date(Date.now() - 1000) } }
		);
		const again = await land(path);
		expect(again.headers.get("location")).toContain("error=motd_expired");
		expect(again.headers.get("set-cookie")).toBeNull();
	});

	test("an old link opens a page while the browser is signed in, without a new session", async () => {
		const sim = await present();
		const path = await mintPath(sim, "/shop");
		const cookie = (await land(path)).headers
			.getSetCookie()
			.map((line) => line.split(";")[0])
			.join("; ");
		await GameMotdTokenModel.deleteMany({});
		const again = await land(path, { cookie });
		expect(again.headers.get("location")).toBe(
			"http://localhost:3001/welcome?ingame=1"
		);
		expect(again.headers.get("set-cookie")).toBeNull();
		expect(await motdSessions()).toBe(1);

		await SessionModel.deleteMany({});
		const signedOut = await land(path, { cookie });
		expect(signedOut.headers.get("location")).toContain("error=motd_expired");
		expect(signedOut.headers.get("set-cookie")).toBeNull();
	});

	test("a used link is refused when the account was closed after it", async () => {
		const sim = await present();
		const path = await mintPath(sim);
		await land(path);
		await UserModel.updateOne(
			{ steamId: A },
			{ $set: { steamId: "76561198000009999" } }
		);
		const again = await land(path);
		expect(again.headers.get("location")).toContain("error=motd_expired");
		expect(again.headers.get("set-cookie")).toBeNull();
	});

	test("single use under a race: ten landings at once make one session", async () => {
		const sim = await present();
		const path = await mintPath(sim);
		const all = await Promise.all(Array.from({ length: 10 }, () => land(path)));
		const signedIn = all.filter((r) => r.headers.get("set-cookie") !== null);
		expect(signedIn).toHaveLength(1);
		expect(await motdSessions()).toBe(1);
	});

	test("expired after 60 s", async () => {
		const sim = await present();
		const path = await mintPath(sim);
		await GameMotdTokenModel.updateOne(
			{ steamId: A },
			{ $set: { expiresAt: new Date(Date.now() - 1000) } }
		);
		const res = await land(path);
		expect(res.headers.get("location")).toContain("error=motd_expired");
		expect(await motdSessions()).toBe(0);
	});

	test("wrong SteamID: no ticket, and a ticket whose account moved is refused", async () => {
		const sim = await present();
		const path = await mintPath(sim);
		// The account behind the presence is no longer linked to this SteamID.
		await UserModel.updateOne(
			{ steamId: A },
			{ $set: { steamId: "76561198000009999" } }
		);
		const res = await land(path);
		expect(res.headers.get("location")).toContain("error=motd_expired");
		expect(await motdSessions()).toBe(0);
		await GameMotdTokenModel.deleteMany({});
		const mint = await sim.request("POST", `/players/${A}/motd-token`, {});
		expect(mint.status).toBe(404);
		expect(
			((await mint.json()) as { error: { code: string } }).error.code
		).toBe("NO_ACCOUNT");
	});

	test("unknown account: no ticket and no account is created", async () => {
		const sim = await present();
		const path = await mintPath(sim);
		await UserModel.deleteMany({ steamId: A });
		const users = await UserModel.countDocuments({});
		const res = await land(path);
		expect(res.headers.get("location")).toContain("error=motd_expired");
		expect(await motdSessions()).toBe(0);
		await GameMotdTokenModel.deleteMany({});
		const mint = await sim.request("POST", `/players/${A}/motd-token`, {});
		expect(mint.status).toBe(404);
		expect(
			((await mint.json()) as { error: { code: string } }).error.code
		).toBe("NO_ACCOUNT");
		expect(await UserModel.countDocuments({})).toBe(users);
	});

	test("a ticket for another SteamID's account is refused and links nothing", async () => {
		const sim = await present();
		const path = await mintPath(sim);
		await GameMotdTokenModel.updateOne({ steamId: A }, { steamId: B });
		const before = await UserModel.find({}).sort({ _id: 1 }).lean();
		await expectRefusedLanding(path);
		expect(await UserModel.find({}).sort({ _id: 1 }).lean()).toEqual(before);
	});

	test("a sign-in creates no account and links no SteamID", async () => {
		const sim = await present();
		const path = await mintPath(sim);
		const before = await UserModel.find({}).sort({ _id: 1 }).lean();
		expect((await land(path)).headers.get("set-cookie")).not.toBeNull();
		expect(await UserModel.find({}).sort({ _id: 1 }).lean()).toEqual(before);
	});

	test("a player not on the server gets no ticket and no account", async () => {
		const sim = await createSimServer(app);
		await expectNoTicket(sim, 404, "NOT_PRESENT");
		expect(await UserModel.countDocuments({ steamId: A })).toBe(0);
	});

	for (const { close, code, name } of CLOSED_ACCOUNTS) {
		test(`never for ${name}: no ticket, and an earlier ticket is refused`, async () => {
			const sim = await present();
			const path = await mintPath(sim);
			await close();
			await expectRefusedLanding(path);
			await expectNoTicket(sim, 403, code);
		});
	}

	for (const { make, name } of STAFF_ACCOUNTS) {
		test(`staff (${name}) sign in with player rights: staff routes refuse them`, async () => {
			const sim = await present();
			await make();
			await UserModel.updateOne(
				{ steamId: A },
				{ $set: { ageConfirmedAt: new Date() } }
			);
			const stored = await UserModel.findOne({ steamId: A }).lean();
			const path = await mintPath(sim);
			const requestId = `motd-${randomUUID()}`;
			const res = await land(path, { "x-request-id": requestId });
			expect(res.headers.get("location")).toBe(
				"http://localhost:3001/welcome?ingame=1"
			);
			const cookie = res.headers
				.getSetCookie()
				.map((line) => line.split(";")[0])
				.join("; ");
			const as = (method: string, to: string) =>
				app.request(to, {
					headers: {
						"content-type": "application/json",
						cookie,
						origin: "http://localhost:3001",
					},
					method,
					...(method === "GET" ? {} : { body: "{}" }),
				});

			// Itself, as a player.
			const viewer = (await (await as("GET", "/api/core/viewer")).json()) as {
				twoStep?: unknown;
				user: { role: string; steamId: string };
			};
			expect(viewer.user).toMatchObject({ role: "user", steamId: A });
			expect(viewer.twoStep).toBeUndefined();
			const own = (await (await as("GET", "/api/auth/get-session")).json()) as {
				session: { scope: string };
				user: { role: string };
			};
			expect(own.session.scope).toBe("game-motd");
			expect(own.user.role).toBe("user");

			// Refused on every request, before and after each try to raise itself.
			for (const [method, to, refusal] of [...STAFF_ROUTES, ...STAFF_ROUTES]) {
				// biome-ignore lint/performance/noAwaitInLoops: one try after another
				const refused = await as(method, to);
				const { error } = (await refused.json()) as { error: { code: string } };
				expect(`${method} ${to} ${refused.status} ${error.code}`).toBe(
					`${method} ${to} ${refusal}`
				);
			}
			// The account keeps its real role for the normal Steam sign-in.
			const after = await UserModel.findOne({ steamId: A }).lean();
			expect(after?.role).toBe(stored?.role as string);

			// Said in the log, without the token.
			const event = JSON.stringify(await eventFor(requestId));
			expect(event).toContain("motd.signin.ok");
			expect(event).toContain('"staff":true');
			expect(event).not.toContain(tokenOf(path));

			// One use per link, for staff too.
			const again = await land(path);
			expect(again.headers.get("location")).not.toContain("error");
			expect(again.headers.get("set-cookie")).toBeNull();
		});

		test(`banned staff (${name}) are refused`, async () => {
			const sim = await present();
			const path = await mintPath(sim);
			await make();
			await BanModel.create({ permanent: true, steamId: A });
			await expectRefusedLanding(path);
			await expectNoTicket(sim, 403, "FORBIDDEN");
		});
	}

	test("a lifted or ended ban and an expired staff grant do not block the player", async () => {
		const sim = await present();
		const past = new Date(Date.now() - DAY_MS);
		await UserModel.updateOne(
			{ steamId: A },
			{ $set: { banExpires: past, banned: true } }
		);
		await BanModel.create({ permanent: true, revokedAt: past, steamId: A });
		await RoleGrantModel.create({ expiresAt: past, flags: "b", steamId: A });
		const path = await mintPath(sim);
		expect((await land(path)).headers.get("set-cookie")).not.toBeNull();
	});

	test("per-IP landing limit: refused without burning the ticket", async () => {
		const sim = await present();
		const path = await mintPath(sim);
		// app.request has no socket: every test landing comes from "unknown".
		const bucket = motdExchangeBucket("unknown");
		for (let i = 0; i < MOTD_EXCHANGE_PER_MINUTE + 1; i += 1) {
			memoryRateLimits.hit(bucket, 60_000);
		}
		const res = await land(path);
		expect(res.headers.get("location")).toContain("error=motd_expired");
		const doc = await GameMotdTokenModel.findOne({ steamId: A }).lean();
		expect(doc?.usedAt ?? null).toBeNull();
	});

	test("refusals are logged without the token", async () => {
		const sim = await present();
		const path = await mintPath(sim);
		await land(path);
		const requestId = `motd-${randomUUID()}`;
		await land(path, { "x-request-id": requestId });
		const event = JSON.stringify(await eventFor(requestId));
		expect(event).toContain("motd.signin.refused");
		expect(event).toContain("unknown_or_used");
		expect(event).toContain("/public/motd/[REDACTED]");
		expect(event).not.toContain(tokenOf(path));

		const mintId = `motd-${randomUUID()}`;
		await sim.request(
			"POST",
			`/players/${A}/motd-token`,
			{},
			{
				"x-request-id": mintId,
			}
		);
		const refused = JSON.stringify(await eventFor(mintId));
		expect(refused).toContain("motd.signin.refused");
		expect(refused).toContain("rate_limited");
	});

	test("no log of a mint or a landing holds the token, however it is written", async () => {
		const sim = await present();
		const path = await mintPath(sim);
		const token = tokenOf(path);
		const signedInId = `motd-${randomUUID()}`;
		const res = await land(path, { "x-request-id": signedInId });
		expect(res.headers.get("set-cookie")).not.toBeNull();
		await eventFor(signedInId);
		// Percent-encoded first character: the same ticket in another spelling.
		const encoded = `%${token.charCodeAt(0).toString(16)}${token.slice(1)}`;
		const encodedId = `motd-${randomUUID()}`;
		await land(path.replace(token, encoded), { "x-request-id": encodedId });
		await eventFor(encodedId);
		const all = JSON.stringify(events);
		expect(all).not.toContain(token);
		expect(all).not.toContain(token.slice(1));
	});
});
