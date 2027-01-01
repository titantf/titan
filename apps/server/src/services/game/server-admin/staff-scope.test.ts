// server-admin: server scope of staff grants and bans (docs/game/STAFF-SYNC.md).
// A RoleGrant or Ban limited to some servers (ids or `tag:<mode>`) shows in
// the `roles` / `bans` sections of those servers only; elsewhere the player
// has no flags (no site-role fallback) and no ban. A join without a live
// roles answer (`admin.log {kind: rolesCheckSkipped}`) opens a staff alert.
import { beforeAll, beforeEach, describe, expect, test } from "bun:test";

import {
	BanModel,
	GameAlertModel,
	GameServerModel,
	IpBanModel,
	RoleGrantModel,
	UserModel,
} from "@hype/db";

import type { App } from "../../../app";
import { banFromWebsite } from "../../admin/bans";
import {
	banIpFromWebsite,
	banPlayerWithIp,
	liftIpBan,
} from "../../admin/ip-bans";
import { ADMIN_GAME_FLAGS, upsertStaff } from "../../admin/staff";
import { createSimServer, type SimServer } from "../testing/sim";
import { staffRights } from "./roles";
import {
	ADMIN,
	banPayload,
	heartbeat,
	MOD,
	PLAYER,
	resetServerAdmin,
	resultOf,
	sectionOf,
	setupServerAdmin,
	staffed,
	userIdOf,
} from "./testing";

let app: App;

beforeAll(async () => {
	app = await setupServerAdmin();
}, 120_000);

beforeEach(async () => {
	await resetServerAdmin();
});

/** Two servers (the second tagged `mvm`) with ADMIN and PLAYER on both. */
async function twoServers(): Promise<[SimServer, SimServer]> {
	const pub = await createSimServer(app, { name: "Titan.TF | Pub" });
	const mvm = await createSimServer(app, { name: "Titan.TF | MvM" });
	await GameServerModel.updateOne(
		{ _id: mvm.serverId },
		{ $set: { tags: ["mvm"] } }
	);
	for (const sim of [pub, mvm]) {
		sim.connect(ADMIN, "Admin");
		sim.connect(PLAYER, "Victim");
		// biome-ignore lint/performance/noAwaitInLoops: two servers, in order
		await heartbeat(sim, 2);
	}
	return [pub, mvm];
}

/** The error code a call is refused with, or null when it goes through. */
async function codeOf(call: Promise<unknown>): Promise<string | null> {
	const error = await call.then(
		() => null,
		(e: unknown) => e
	);
	return error ? ((error as { code?: string }).code ?? "ERROR") : null;
}

/** In `twoServers`, ADMIN is the staff member limited to a mode. */
const MOD_ON_MODE = ADMIN;

async function rolesOn(sim: SimServer, steamId = ADMIN) {
	return sectionOf<{ flags?: string; immunity?: number; servers?: string[] }>(
		await sim.snapshot(steamId, { sections: ["roles"] }),
		"roles"
	);
}

async function bansOn(sim: SimServer, steamId = PLAYER) {
	return sectionOf<{ active?: { reason: string; servers: string[] } | null }>(
		await sim.snapshot(steamId, { sections: ["bans"] }),
		"bans"
	);
}

async function grant(servers: string[], role: "admin" | "mod" = "admin") {
	await upsertStaff(await userIdOf(ADMIN), ADMIN, {
		expiresAt: null,
		flags: "bcdefgjk:80",
		nickname: "Admin",
		role,
		servers,
	});
}

describe("roles section scope", () => {
	test("a grant for one server gives flags there only, no site-role fallback elsewhere", async () => {
		const [pub, mvm] = await twoServers();
		await grant([pub.serverId]);
		expect(
			(await RoleGrantModel.findOne({ steamId: ADMIN }).lean())?.servers
		).toEqual([pub.serverId]);

		const here = await rolesOn(pub);
		expect(here.flags).toBe(ADMIN_GAME_FLAGS);
		expect(here.immunity).toBe(80);
		expect(here.servers).toEqual([pub.serverId]);

		const there = await rolesOn(mvm);
		// Staff flags still confer Titan+ (`rt`), never admin letters.
		expect(there.flags?.replace(/[rt]/g, "")).toBe("");
		expect(there.immunity).toBe(0);
	});

	test("a mode entry (tag:mvm) covers every server with that tag", async () => {
		const [pub, mvm] = await twoServers();
		await grant(["tag:mvm"]);
		expect((await rolesOn(mvm)).flags).toBe(ADMIN_GAME_FLAGS);
		expect((await rolesOn(pub)).flags?.replace(/[rt]/g, "")).toBe("");
	});

	test("all servers: no scope stored, flags everywhere", async () => {
		const [pub, mvm] = await twoServers();
		await grant(["*"]);
		const row = await RoleGrantModel.findOne({ steamId: ADMIN }).lean();
		expect(row?.servers ?? []).toEqual([]);
		for (const sim of [pub, mvm]) {
			// biome-ignore lint/performance/noAwaitInLoops: two servers
			const roles = await rolesOn(sim);
			expect(roles.flags).toBe(ADMIN_GAME_FLAGS);
			expect(roles.servers).toEqual(["*"]);
		}
	});

	test("in-game rights follow the scope (no ban right on other servers)", async () => {
		const [pub, mvm] = await twoServers();
		await grant([pub.serverId], "mod");
		const userId = await userIdOf(ADMIN);
		const pubDoc = { _id: pub.serverId, tags: [] };
		const mvmDoc = { _id: mvm.serverId, tags: ["mvm"] };
		expect((await staffRights(ADMIN, userId, new Date(), pubDoc)).ban).toBe(
			true
		);
		const elsewhere = await staffRights(ADMIN, userId, new Date(), mvmDoc);
		expect(elsewhere.ban).toBe(false);
		expect(elsewhere.unban).toBe(false);
	});

	test("an expired grant for one server gives no rights elsewhere before the site role is demoted", async () => {
		const [pub, mvm] = await twoServers();
		await grant([pub.serverId]);
		// Expired, and the expiry job has not demoted `User.role` yet.
		await RoleGrantModel.updateOne(
			{ steamId: ADMIN },
			{ $set: { expiresAt: new Date(Date.now() - 60_000) } }
		);
		const userId = await userIdOf(ADMIN);
		await UserModel.updateOne({ _id: userId }, { $set: { role: "admin" } });
		const elsewhere = await staffRights(ADMIN, userId, new Date(), {
			_id: mvm.serverId,
			tags: ["mvm"],
		});
		expect(elsewhere.ban).toBe(false);
		expect(elsewhere.unban).toBe(false);
		expect(elsewhere.flags.replace(/[rt]/g, "")).toBe("");
		expect(elsewhere.servers).toEqual([pub.serverId]);
	});

	test("admins and root get every flag but root (a–t), mods their own letters; nobody gets z (#1312)", async () => {
		const [pub] = await twoServers();
		await grant(["*"]);
		expect(await rolesOn(pub)).toMatchObject({
			flags: ADMIN_GAME_FLAGS,
			immunity: 80,
		});
		await upsertStaff(await userIdOf(PLAYER), PLAYER, {
			expiresAt: null,
			flags: "z",
			nickname: "Owner",
			role: "root",
		});
		// The owner keeps immunity 100 in place of `z`.
		expect(await rolesOn(pub, PLAYER)).toMatchObject({
			flags: ADMIN_GAME_FLAGS,
			immunity: 100,
		});
		await grant(["*"], "mod");
		const mod = await rolesOn(pub);
		expect(mod.flags?.replace(/[rt]/g, "")).toBe("cdefgjko");
	});

	test("a grant can't name a server or a mode that does not exist", async () => {
		await twoServers();
		const userId = await userIdOf(ADMIN);
		const input = {
			expiresAt: null,
			flags: "bcdefgjk:80",
			nickname: "Admin",
			role: "admin" as const,
		};
		expect(
			await codeOf(
				upsertStaff(userId, ADMIN, { ...input, servers: ["tag:nope"] })
			)
		).toBe("UNKNOWN_SERVER");
		expect(
			await codeOf(
				upsertStaff(userId, ADMIN, {
					...input,
					servers: ["0123456789abcdef01234567"],
				})
			)
		).toBe("UNKNOWN_SERVER");
		expect(await RoleGrantModel.countDocuments({ steamId: ADMIN })).toBe(0);
	});

	test("a deleted server in a grant does not stop a later edit of the role", async () => {
		const [pub, mvm] = await twoServers();
		const servers = [pub.serverId, mvm.serverId];
		await grant(servers);
		await GameServerModel.deleteOne({ _id: mvm.serverId });

		expect(await codeOf(grant(servers, "mod"))).toBeNull();
		expect((await rolesOn(pub)).flags?.replace(/[rt]/g, "")).toBe("cdefgjko");
		// A new entry still has to exist.
		const unknown = "0123456789abcdef01234567";
		expect(await codeOf(grant([...servers, unknown]))).toBe("UNKNOWN_SERVER");
	});
});

describe("bans by staff limited to some servers", () => {
	/** `staffed` server whose mod (flags: ban, unban) is limited to it, and a second server. */
	async function limitedMod() {
		const sim = await staffed(app);
		const other = await createSimServer(app, { name: "Titan.TF | Other" });
		await upsertStaff(await userIdOf(MOD), MOD, {
			expiresAt: null,
			flags: "deo:10",
			nickname: "Mod",
			role: "mod",
			servers: [sim.serverId],
		});
		return { other, sim };
	}

	const webBan = async (servers?: string[]) =>
		banFromWebsite(
			{ id: await userIdOf(MOD), name: "Mod", steamId: MOD },
			{
				expiresInMinutes: 60,
				reason: "Cheating",
				servers,
				target: {
					id: await userIdOf(PLAYER),
					label: "Victim",
					steamId: PLAYER,
				},
			}
		);

	test("an in-game ban takes the scope of the grant and is no website ban", async () => {
		const { other, sim } = await limitedMod();
		const row = sim.emit("admin.ban", MOD, banPayload());
		const flush = await sim.flush();
		expect(resultOf(sim, flush, row).status).toBe("applied");
		const ban = await BanModel.findOne({ steamId: PLAYER }).lean();
		expect(ban?.servers).toEqual([sim.serverId]);
		const user = await UserModel.findOne({ steamId: PLAYER })
			.select({ banned: 1 })
			.lean();
		expect(user?.banned ?? false).toBe(false);
		expect((await bansOn(sim)).active).toMatchObject({ reason: "Cheating" });
		other.connect(PLAYER, "Victim");
		await heartbeat(other, 1);
		expect((await bansOn(other)).active ?? null).toBeNull();
	});

	test("an in-game unban never clears a website ban that has no ban row", async () => {
		const { sim } = await limitedMod();
		await UserModel.updateOne(
			{ steamId: PLAYER },
			{ $set: { banned: true, banReason: "Site ban" } }
		);
		const row = sim.emit("admin.unban", MOD, { targetSteamId: PLAYER });
		const flush = await sim.flush();
		expect(resultOf(sim, flush, row).status).toBe("rejected");
		const user = await UserModel.findOne({ steamId: PLAYER })
			.select({ banned: 1 })
			.lean();
		expect(user?.banned).toBe(true);
	});

	test("a website ban has to stay inside the grant", async () => {
		const { other, sim } = await limitedMod();
		expect(await codeOf(webBan())).toBe("OUTSIDE_STAFF_SCOPE");
		expect(await codeOf(webBan(["*"]))).toBe("OUTSIDE_STAFF_SCOPE");
		expect(await codeOf(webBan([other.serverId]))).toBe("OUTSIDE_STAFF_SCOPE");
		expect(await codeOf(webBan([sim.serverId, other.serverId]))).toBe(
			"OUTSIDE_STAFF_SCOPE"
		);
		expect(await codeOf(webBan(["tag:mvm"]))).toBe("OUTSIDE_STAFF_SCOPE");
		expect(await BanModel.countDocuments({ steamId: PLAYER })).toBe(0);

		expect(await codeOf(webBan([sim.serverId]))).toBeNull();
		const bans = await BanModel.find({ steamId: PLAYER }).lean();
		expect(bans.map((b) => b.servers)).toEqual([[sim.serverId]]);
		const user = await UserModel.findOne({ steamId: PLAYER })
			.select({ banned: 1 })
			.lean();
		expect(user?.banned ?? false).toBe(false);
	});

	test("an IP ban reaches every server: staff limited to some can't set or lift one", async () => {
		await limitedMod();
		const actor = { id: await userIdOf(MOD), name: "Mod", steamId: MOD };
		const ip = "192.0.2.10";
		expect(
			await codeOf(
				banIpFromWebsite(actor, { expiresInDays: 7, ip, reason: "Evasion" })
			)
		).toBe("OUTSIDE_STAFF_SCOPE");
		expect(
			await codeOf(
				banPlayerWithIp(actor, {
					expiresInDays: 1,
					reason: "Cheating",
					target: {
						id: String(await userIdOf(PLAYER)),
						label: "Victim",
						steamId: PLAYER,
					},
				})
			)
		).toBe("OUTSIDE_STAFF_SCOPE");
		expect(await IpBanModel.countDocuments()).toBe(0);
		expect(await BanModel.countDocuments({ steamId: PLAYER })).toBe(0);

		// Set by someone else (here: by nobody, as a StAC ban is).
		const other = await IpBanModel.create({
			ip,
			reason: "Evasion",
			source: "stac",
		});
		expect(
			await codeOf(
				liftIpBan({ ...actor, role: "admin" }, String(other._id), "Appeal")
			)
		).toBe("OUTSIDE_STAFF_SCOPE");
		const row = await IpBanModel.findById(other._id).lean();
		expect(row?.revokedAt ?? null).toBeNull();
	});

	test("staff limited to a mode may ban on a server of that mode", async () => {
		const [pub, mvm] = await twoServers();
		await upsertStaff(await userIdOf(MOD_ON_MODE), MOD_ON_MODE, {
			expiresAt: null,
			flags: "do:10",
			nickname: "Admin",
			role: "mod",
			servers: ["tag:mvm"],
		});
		const ban = async (servers: string[]) =>
			banFromWebsite(
				{
					id: await userIdOf(MOD_ON_MODE),
					name: "Admin",
					steamId: MOD_ON_MODE,
				},
				{
					expiresInMinutes: 60,
					reason: "Griefing",
					servers,
					target: {
						id: await userIdOf(PLAYER),
						label: "Victim",
						steamId: PLAYER,
					},
				}
			);
		expect(await codeOf(ban([pub.serverId]))).toBe("OUTSIDE_STAFF_SCOPE");
		expect(await codeOf(ban([mvm.serverId]))).toBeNull();
		expect(await codeOf(ban(["tag:mvm"]))).toBeNull();
	});

	test("a ban can't name a server or a mode that does not exist", async () => {
		const sim = await staffed(app);
		expect(await codeOf(webBan(["tag:nope"]))).toBe("UNKNOWN_SERVER");
		expect(await codeOf(webBan(["0123456789abcdef01234567"]))).toBe(
			"UNKNOWN_SERVER"
		);
		expect(await codeOf(webBan([sim.serverId]))).toBeNull();
	});
});

describe("bans section scope", () => {
	test("a ban limited to a mode is active on those servers only", async () => {
		const [pub, mvm] = await twoServers();
		await BanModel.create({
			expiresAt: new Date(Date.now() + 3_600_000),
			reason: "Griefing MvM",
			servers: ["tag:mvm"],
			steamId: PLAYER,
		});
		expect((await bansOn(mvm)).active).toMatchObject({
			reason: "Griefing MvM",
			servers: ["tag:mvm"],
		});
		expect((await bansOn(pub)).active ?? null).toBeNull();
	});

	test("an unscoped ban is active everywhere and says so", async () => {
		const [pub, mvm] = await twoServers();
		await BanModel.create({
			permanent: true,
			reason: "Cheating",
			steamId: PLAYER,
		});
		for (const sim of [pub, mvm]) {
			// biome-ignore lint/performance/noAwaitInLoops: two servers
			expect((await bansOn(sim)).active).toMatchObject({ servers: ["*"] });
		}
	});
});

describe("rolesCheckSkipped alert", () => {
	test("a join without a live roles answer opens the server's alert", async () => {
		const sim = await staffed(app, "Titan.TF | Roles skip");
		const reason = "API unreachable (timeout or 5xx), cached flags kept";
		sim.emit("admin.log", PLAYER, {
			kind: "rolesCheckSkipped",
			message: reason,
			name: "Victim",
		});
		await sim.flush();
		const alerts = await GameAlertModel.find({
			kind: "rolesCheckSkipped",
			resolvedAt: null,
			serverId: sim.serverId,
		}).lean<{ data?: { lastReason?: string } }[]>();
		expect(alerts).toHaveLength(1);
		expect(alerts[0]?.data?.lastReason).toBe(reason);
		expect(
			await GameAlertModel.countDocuments({ kind: "banCheckSkipped" })
		).toBe(0);
	});
});
