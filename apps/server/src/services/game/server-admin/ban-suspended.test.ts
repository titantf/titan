// Ban lookups keep working while a game server token is suspended (14 Dec 2026):
// every other route still answers 403 SUSPENDED, while GET
// /players/:steamId64/snapshot?sections=bans continues answering for servers
// allowed private reads (official, dev) even without session.start or a prior
// profile, so banned players are still refused on join.
import {
	beforeAll,
	beforeEach,
	describe,
	expect,
	setDefaultTimeout,
	test,
} from "bun:test";

import { BanModel, GameServerModel, UserModel } from "@hype/db";
import { DEV_RESTRICTED_ERROR } from "@hype/game-contract";

import type { App } from "../../../app";
import { registerTestEvents } from "../testing/fixtures";
import { clearGameDb, setupGameTests } from "../testing/setup";
import { createSimServer } from "../testing/sim";

const PLAYER_ON_SERVER = "76561198000000801";
const BANNED_NEVER_SEEN = "76561198000000802";
const BANNED_MIRROR_ONLY = "76561198000000803";
const CLEAN_NEVER_SEEN = "76561198000000804";
const DEV_ALLOWED = "76561198000000805";

let app: App;

setDefaultTimeout(30_000);

beforeAll(async () => {
	app = await setupGameTests();
	registerTestEvents();
}, 120_000);

beforeEach(async () => {
	await clearGameDb();
	await Promise.all([BanModel.deleteMany({}), UserModel.deleteMany({})]);
});

const errorCode = async (res: Response): Promise<string | null> =>
	((await res.json()) as { error?: { code?: string } }).error?.code ?? null;

const sectionsOf = (body: Record<string, unknown> | null) =>
	(body?.sections ?? {}) as Record<string, unknown>;

const flatOf = (body: Record<string, unknown> | null) =>
	(body?.flat ?? {}) as Record<string, Record<string, string>>;

describe("ban lookups while a server token is suspended", () => {
	test("after a budget suspension, bans-only lookups still work while every other call gets 403 SUSPENDED", async () => {
		const sim = await createSimServer(app, { trust: "official" });
		await GameServerModel.updateOne(
			{ _id: sim.serverId },
			{ $set: { "budgets.creditsOutCents": 1000 } }
		);
		sim.connect(PLAYER_ON_SERVER);
		await sim.flush();

		// Trigger a real budget breach to suspend the server token.
		sim.emit("debug.testGrant", PLAYER_ON_SERVER, { cents: 600 });
		sim.emit("debug.testGrant", PLAYER_ON_SERVER, { cents: 600 });
		await sim.flush();

		const row = await GameServerModel.findById(sim.serverId).lean();
		expect(row?.suspendedAt).toBeInstanceOf(Date);

		await BanModel.create({
			permanent: true,
			reason: "aimbot",
			steamId: BANNED_NEVER_SEEN,
		});
		await UserModel.create({
			banned: true,
			banReason: "mirror ban",
			email: `${BANNED_MIRROR_ONLY}@steam.invalid`,
			name: "Mirrored",
			steamId: BANNED_MIRROR_ONLY,
		});

		// Banned player with no profile and no session on this server: still caught.
		const bannedRes = await sim.snapshot(BANNED_NEVER_SEEN, {
			sections: ["bans"],
		});
		expect(bannedRes.status).toBe(200);
		expect(bannedRes.etag).toBeNull();
		expect(bannedRes.body?.userId).toBeNull();
		expect(sectionsOf(bannedRes.body)).toEqual({
			bans: {
				active: expect.objectContaining({
					permanent: true,
					reason: "aimbot",
				}),
				banned: true,
			},
		});
		expect(flatOf(bannedRes.body).bans).toMatchObject({
			"bans.active.permanent": "1",
			"bans.active.reason": "aimbot",
			"bans.banned": "1",
		});

		// User-mirror ban (no BanModel row, no Profile): still caught.
		const mirrorRes = await sim.snapshot(BANNED_MIRROR_ONLY, {
			sections: ["bans"],
		});
		expect(mirrorRes.status).toBe(200);
		expect(sectionsOf(mirrorRes.body).bans).toMatchObject({
			active: { permanent: true, reason: "mirror ban" },
			banned: true,
		});

		// Clean player with no profile and no session: answered as not banned.
		const cleanRes = await sim.snapshot(CLEAN_NEVER_SEEN, {
			sections: ["bans"],
		});
		expect(cleanRes.status).toBe(200);
		expect(sectionsOf(cleanRes.body)).toEqual({
			bans: { active: null, banned: false },
		});
		expect(flatOf(cleanRes.body).bans).toMatchObject({
			"bans.banned": "0",
		});

		// Trimmed and duplicated bans param is accepted.
		const dupRes = await sim.request(
			"GET",
			`/players/${BANNED_NEVER_SEEN}/snapshot?sections=%20bans%20,bans`
		);
		expect(dupRes.status).toBe(200);

		// Every other route and every broader snapshot query stays 403 SUSPENDED.
		for (const [method, path] of [
			["GET", "/ping"],
			["GET", "/bootstrap"],
			["GET", `/players/${PLAYER_ON_SERVER}/snapshot`],
			["GET", `/players/${PLAYER_ON_SERVER}/snapshot?sections=`],
			["GET", `/players/${PLAYER_ON_SERVER}/snapshot?sections=roles`],
			["GET", `/players/${PLAYER_ON_SERVER}/snapshot?sections=bans,roles`],
			[
				"GET",
				`/players/${PLAYER_ON_SERVER}/snapshot?sections=bans&sections=roles`,
			],
		] as const) {
			// biome-ignore lint/performance/noAwaitInLoops: sequential keeps rate limits quiet
			const res = await sim.request(method, path);
			expect(res.status).toBe(403);
			expect(await errorCode(res)).toBe("SUSPENDED");
		}
		const batchRes = await sim.request(
			"POST",
			"/events:batch",
			sim.batchBody([])
		);
		expect(batchRes.status).toBe(403);
		expect(await errorCode(batchRes)).toBe("SUSPENDED");
	});

	test("a suspended community server cannot read bans (403 SUSPENDED)", async () => {
		const community = await createSimServer(app, { trust: "community" });
		await GameServerModel.updateOne(
			{ _id: community.serverId },
			{ $set: { suspendedAt: new Date(), suspendReason: "budget" } }
		);
		await BanModel.create({
			permanent: true,
			reason: "cheating",
			steamId: BANNED_NEVER_SEEN,
		});
		const res = await community.request(
			"GET",
			`/players/${BANNED_NEVER_SEEN}/snapshot?sections=bans`
		);
		expect(res.status).toBe(403);
		expect(await errorCode(res)).toBe("SUSPENDED");
	});

	test("a suspended dev server checks allowed players and still returns DEV_SERVER_RESTRICTED for strangers", async () => {
		const dev = await createSimServer(app, {
			devSteamIds: [DEV_ALLOWED],
			trust: "dev",
		});
		await GameServerModel.updateOne(
			{ _id: dev.serverId },
			{ $set: { suspendedAt: new Date(), suspendReason: "budget" } }
		);
		await BanModel.create([
			{ permanent: true, reason: "dev ban", steamId: DEV_ALLOWED },
			{ permanent: true, reason: "stranger ban", steamId: BANNED_NEVER_SEEN },
		]);

		const allowed = await dev.snapshot(DEV_ALLOWED, { sections: ["bans"] });
		expect(allowed.status).toBe(200);
		expect(sectionsOf(allowed.body).bans).toMatchObject({
			active: { permanent: true, reason: "dev ban" },
			banned: true,
		});

		const stranger = await dev.snapshot(BANNED_NEVER_SEEN, {
			sections: ["bans"],
		});
		expect(stranger.status).toBe(200);
		expect(sectionsOf(stranger.body)).toEqual({
			bans: { error: DEV_RESTRICTED_ERROR },
		});
		expect(stranger.body?.flat).toEqual({});
	});

	test("a disabled server token still gets 401 on bans-only lookups", async () => {
		const sim = await createSimServer(app, { trust: "official" });
		await GameServerModel.updateOne(
			{ _id: sim.serverId },
			{
				$set: {
					enabled: false,
					suspendedAt: new Date(),
					suspendReason: "disabled",
				},
			}
		);
		const res = await sim.request(
			"GET",
			`/players/${CLEAN_NEVER_SEEN}/snapshot?sections=bans`
		);
		expect(res.status).toBe(401);
	});
});
