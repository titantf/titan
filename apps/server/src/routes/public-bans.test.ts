// The public Ban Board (#433): GET /api/core/bans and a profile's
// GET /api/social/profiles/:steamId/bans. Signed out works and is cached
// publicly; the status of each ban (active, expired, lifted) and the filters
// (status, steamId, a name or SteamID64 search) pick the right rows, newest
// first; nothing private (addresses, notes, emails, who issued or lifted a
// ban) is in the answer. The mutes and gags of the old SourceBans come only
// when `type` asks for them, and are never active.
import { afterAll, beforeAll, describe, expect, test } from "bun:test";

import {
	clearTestDatabase,
	resetTestDatabase,
	SERVER_TEST_DB_URL,
} from "../testing/db";

process.env.DATABASE_URL =
	process.env.PUBLIC_BANS_TEST_DATABASE_URL ?? SERVER_TEST_DB_URL;
process.env.JOBS_ENABLED = "false";
process.env.GAME_REV_WATCHER = "false";
process.env.CLIENT_IP_HEADER = "x-real-ip";

const {
	BanModel,
	mongoose,
	ProfileModel,
	SessionModel,
	SourceBansCommModel,
	UserModel,
} = await import("@hype/db");
const { createApp } = await import("../app");
const { auth } = await import("../services");
const { ENV } = await import("../env.server");
const { makeUser } = await import("../authz/personas");

const app = createApp();
const ORIGIN = new URL(ENV.BETTER_AUTH_URL).origin;
const env = { auth, origin: ORIGIN, secret: ENV.BETTER_AUTH_SECRET };
let ip = 0;

function get(path: string) {
	ip += 1;
	return app.request(path, {
		headers: { origin: ORIGIN, "x-real-ip": `10.47.0.${ip % 250}` },
	});
}

interface Row {
	expiresAt: string | null;
	id: string;
	permanent: boolean;
	player: { name: string; steamId: string };
	reason: string;
	servers: string[];
	status: string;
	type: string;
}

interface Board {
	items: Row[];
	limit: number;
	page: number;
	pages: number;
	total: number;
}

const DAY = 86_400_000;
const PRIVATE_KEYS = [
	"bannedById",
	"email",
	"ip",
	"notes",
	"reportNumber",
	"revokedById",
	"sbppId",
	"userId",
];

/** Every key anywhere in a JSON value. */
function keysOf(value: unknown, into = new Set<string>()): Set<string> {
	if (Array.isArray(value)) {
		for (const item of value) {
			keysOf(item, into);
		}
	} else if (value && typeof value === "object") {
		for (const [key, item] of Object.entries(value)) {
			into.add(key);
			keysOf(item, into);
		}
	}
	return into;
}

let banned: { id: string; steamId: string };
let other: { id: string; steamId: string };
let clean: { id: string; steamId: string };
let muted: { id: string; steamId: string };
const staffId = new mongoose.Types.ObjectId();

beforeAll(async () => {
	await resetTestDatabase();
	await Promise.all(
		[UserModel, SessionModel, ProfileModel, BanModel].map((m) => m.init())
	);
	await SourceBansCommModel.init();
	banned = await makeUser(env, "user", "Zebra Cheater");
	other = await makeUser(env, "user", "Quokka Spammer");
	clean = await makeUser(env, "user", "Clean Player");
	muted = await makeUser(env, "user", "Walrus Singer");
	const now = Date.now();
	await BanModel.create([
		{
			bannedById: staffId,
			createdAt: new Date(now - 4 * DAY),
			legacyId: 9001,
			permanent: true,
			reason: "Aimbot",
			steamId: banned.steamId,
			userId: new mongoose.Types.ObjectId(banned.id),
		},
		{
			bannedById: staffId,
			createdAt: new Date(now - 3 * DAY),
			expiresAt: new Date(now - 2 * DAY),
			lengthSeconds: 86_400,
			reason: "Mic spam",
			steamId: other.steamId,
		},
		{
			bannedById: staffId,
			createdAt: new Date(now - 2 * DAY),
			expiresAt: new Date(now + 5 * DAY),
			lengthSeconds: 7 * 86_400,
			reason: "Toxic chat",
			revokedAt: new Date(now - DAY),
			revokedById: staffId,
			steamId: other.steamId,
		},
		{
			bannedById: staffId,
			createdAt: new Date(now - DAY),
			expiresAt: new Date(now + 6 * DAY),
			lengthSeconds: 7 * 86_400,
			reason: "Griefing",
			servers: ["tag:mvm"],
			steamId: other.steamId,
		},
	]);
	await SourceBansCommModel.create([
		{
			createdAt: new Date(now - 2.5 * DAY),
			expiresAt: new Date(now + 30 * DAY),
			reason: "Loud music",
			sbppId: 71,
			steamId: other.steamId,
			type: "mute",
		},
		{
			createdAt: new Date(now - 90 * DAY),
			permanent: true,
			reason: "Chat ads",
			sbppId: 72,
			steamId: muted.steamId,
			type: "gag",
		},
		{
			createdAt: new Date(now - 100 * DAY),
			permanent: true,
			reason: "Screaming",
			revokedAt: new Date(now - 99 * DAY),
			sbppId: 73,
			steamId: muted.steamId,
			type: "mute",
		},
	]);
}, 60_000);

afterAll(async () => {
	await clearTestDatabase();
	await mongoose.disconnect();
});

describe("GET /api/core/bans", () => {
	test("signed out: every ban newest first, cached publicly", async () => {
		const res = await get("/api/core/bans");
		expect(res.status).toBe(200);
		expect(res.headers.get("cache-control")).toContain("public");
		const body = (await res.json()) as Board;
		expect(body.total).toBe(4);
		expect(body.page).toBe(1);
		expect(body.items.map((b) => b.reason)).toEqual([
			"Griefing",
			"Toxic chat",
			"Mic spam",
			"Aimbot",
		]);
		expect(body.items.map((b) => b.status)).toEqual([
			"active",
			"lifted",
			"expired",
			"active",
		]);
	});

	test("an imported ban shows its legacy id, a permanent one no end", async () => {
		const body = (await (await get("/api/core/bans")).json()) as Board;
		const aimbot = body.items.find((b) => b.reason === "Aimbot");
		expect(aimbot?.id).toBe("9001");
		expect(aimbot?.permanent).toBe(true);
		expect(aimbot?.expiresAt).toBeNull();
		expect(aimbot?.player.name).toBe("Zebra Cheater");
		const griefing = body.items.find((b) => b.reason === "Griefing");
		expect(griefing?.servers).toEqual(["Mode mvm"]);
	});

	test("the status filter picks active, expired or lifted bans", async () => {
		const reasons = async (status: string) =>
			(
				(await (await get(`/api/core/bans?status=${status}`)).json()) as Board
			).items.map((b) => b.reason);
		expect(await reasons("active")).toEqual(["Griefing", "Aimbot"]);
		expect(await reasons("expired")).toEqual(["Mic spam"]);
		expect(await reasons("lifted")).toEqual(["Toxic chat"]);
		expect(await reasons("all")).toHaveLength(4);
		expect((await get("/api/core/bans?status=nope")).status).toBe(400);
	});

	test("steamId keeps one player's bans", async () => {
		const res = await get(`/api/core/bans?steamId=${other.steamId}`);
		const body = (await res.json()) as Board;
		expect(body.total).toBe(3);
		expect(body.items.every((b) => b.player.steamId === other.steamId)).toBe(
			true
		);
		expect((await get("/api/core/bans?steamId=123")).status).toBe(400);
	});

	test("a search matches a SteamID64 or the start of a name", async () => {
		const bySteamId = (await (
			await get(`/api/core/bans?q=${banned.steamId}`)
		).json()) as Board;
		expect(bySteamId.items.map((b) => b.reason)).toEqual(["Aimbot"]);

		const byName = (await (
			await get("/api/core/bans?q=quokka&status=active")
		).json()) as Board;
		expect(byName.items.map((b) => b.reason)).toEqual(["Griefing"]);

		const none = (await (
			await get("/api/core/bans?q=nobody-by-that-name")
		).json()) as Board;
		expect(none).toEqual({ items: [], limit: 20, page: 1, pages: 1, total: 0 });
	});

	test("a banned player is found behind many others of that name (#5344)", async () => {
		await ProfileModel.insertMany(
			Array.from({ length: 250 }, (_, i) => ({
				name: `Quoa ${i}`,
				steamId: String(76_561_190_000_000_000n + BigInt(i)),
				userId: new mongoose.Types.ObjectId(),
			}))
		);
		for (const q of ["quokka", "quo", "q"]) {
			// biome-ignore lint/performance/noAwaitInLoops: one search after the other
			const res = await get(`/api/core/bans?q=${q}`);
			expect(((await res.json()) as Board).total).toBe(3);
		}
	});

	test("pages hold limit bans", async () => {
		const body = (await (
			await get("/api/core/bans?limit=3&page=2")
		).json()) as Board;
		expect(body.pages).toBe(2);
		expect(body.items.map((b) => b.reason)).toEqual(["Aimbot"]);
	});

	const board = async (query: string) =>
		(await (await get(`/api/core/bans?${query}`)).json()) as Board;
	const reasonsOf = async (query: string) =>
		(await board(query)).items.map((b) => b.reason);

	test("a name with a colour code is found and shown without it", async () => {
		const rename = (name: string) =>
			ProfileModel.updateOne({ steamId: banned.steamId }, { $set: { name } });
		await rename("<#ef8141>Zebra Cheater");
		try {
			const { items } = await board("q=zebra");
			expect(items.map((b) => b.reason)).toEqual(["Aimbot"]);
			expect(items[0]?.player.name).toBe("Zebra Cheater");
		} finally {
			await rename("Zebra Cheater");
		}
	});

	test("type picks bans, old mutes and gags, or all; bans without it", async () => {
		const bans = await board("");
		expect(bans.items.every((b) => b.type === "ban")).toBe(true);
		expect(await board("type=ban")).toEqual(bans);
		expect(await reasonsOf("type=mute")).toEqual(["Loud music", "Screaming"]);
		expect(await reasonsOf("type=gag")).toEqual(["Chat ads"]);
		const all = await board("type=all");
		expect(all.total).toBe(7);
		expect(all.items.map((b) => b.reason)).toEqual([
			"Griefing",
			"Toxic chat",
			"Loud music",
			"Mic spam",
			"Aimbot",
			"Chat ads",
			"Screaming",
		]);
		expect((await get("/api/core/bans?type=nope")).status).toBe(400);
	});

	test("an old mute or gag is over, also with time left or no end", async () => {
		const { items } = await board("type=all");
		const gag = items.find((b) => b.type === "gag");
		expect(gag).toMatchObject({
			expiresAt: null,
			id: "SB-72",
			permanent: true,
			player: { name: "Walrus Singer" },
			servers: [],
			status: "expired",
		});
		expect(await reasonsOf("type=all&status=active")).toEqual([
			"Griefing",
			"Aimbot",
		]);
		expect(await reasonsOf("type=mute&status=active")).toEqual([]);
		expect(await reasonsOf("type=all&status=expired")).toEqual([
			"Loud music",
			"Mic spam",
			"Chat ads",
		]);
		expect(await reasonsOf("type=all&status=lifted")).toEqual([
			"Toxic chat",
			"Screaming",
		]);
	});

	test("search, steamId and pages go over both", async () => {
		expect(await reasonsOf("type=all&q=walrus")).toEqual([
			"Chat ads",
			"Screaming",
		]);
		expect((await board(`type=all&steamId=${other.steamId}`)).total).toBe(4);
		const second = await board("type=all&limit=3&page=2");
		expect(second.pages).toBe(3);
		expect(second.items.map((b) => b.reason)).toEqual([
			"Mic spam",
			"Aimbot",
			"Chat ads",
		]);
	});

	test("nothing private is in the answer", async () => {
		const text = await (await get("/api/core/bans?type=all")).text();
		const keys = keysOf(JSON.parse(text));
		for (const key of PRIVATE_KEYS) {
			expect(`${key}: ${keys.has(key)}`).toBe(`${key}: false`);
		}
		expect(text).not.toContain(String(staffId));
		expect(text).not.toContain(banned.id);
	});
});

describe("GET /api/social/profiles/:steamId/bans", () => {
	test("a player's history: active flag, total and their bans only", async () => {
		const res = await get(`/api/social/profiles/${other.steamId}/bans`);
		expect(res.status).toBe(200);
		expect(res.headers.get("cache-control")).toContain("public");
		const text = await res.text();
		const body = JSON.parse(text) as {
			active: boolean;
			items: Row[];
			total: number;
		};
		expect(body.active).toBe(true);
		expect(body.total).toBe(3);
		expect(body.items.map((b) => b.status)).toEqual([
			"active",
			"lifted",
			"expired",
		]);
		const keys = keysOf(body);
		for (const key of PRIVATE_KEYS) {
			expect(`${key}: ${keys.has(key)}`).toBe(`${key}: false`);
		}
		expect(text).not.toContain(String(staffId));
	});

	test("old mutes and gags are listed when asked for, never active", async () => {
		const path = `/api/social/profiles/${muted.steamId}/bans`;
		expect(await (await get(path)).json()).toEqual({
			active: false,
			items: [],
			total: 0,
		});
		const body = (await (await get(`${path}?type=all`)).json()) as {
			active: boolean;
			items: Row[];
			total: number;
		};
		expect(body.active).toBe(false);
		expect(body.total).toBe(2);
		expect(body.items.map((b) => [b.type, b.status])).toEqual([
			["gag", "expired"],
			["mute", "lifted"],
		]);
		expect((await get(`${path}?type=nope`)).status).toBe(400);
	});

	test("a player with no ban has an empty history", async () => {
		const res = await get(`/api/social/profiles/${clean.steamId}/bans`);
		expect(res.status).toBe(200);
		expect(await res.json()).toEqual({ active: false, items: [], total: 0 });
	});

	test("a lifted ban is not active", async () => {
		const lifted = await makeUser(env, "user", "Lifted Player");
		await BanModel.create({
			permanent: true,
			reason: "Mistake",
			revokedAt: new Date(),
			steamId: lifted.steamId,
		});
		const res = await get(`/api/social/profiles/${lifted.steamId}/bans`);
		const body = (await res.json()) as { active: boolean; items: Row[] };
		expect(body.active).toBe(false);
		expect(body.items.map((b) => b.status)).toEqual(["lifted"]);
	});

	test("a malformed SteamID64 is refused", async () => {
		expect((await get("/api/social/profiles/abc/bans")).status).toBe(400);
	});
});
