// server-admin events: admin.ban, admin.unban, admin.log, server.seed,
// server.rcon.ack (status events: status.test.ts) — applied, rejected, duplicate (sequential,
// concurrent, lost response) — and the roles / bans sections.
import { beforeAll, beforeEach, describe, expect, test } from "bun:test";

import {
	BanModel,
	GameEventModel,
	HeartbeatSeedModel,
	NotificationModel,
	ProfileModel,
	RconCommandModel,
	RoleGrantModel,
	ServerLogModel,
	SessionModel,
	UserModel,
} from "@hype/db";

import type { App } from "../../../app";
import { ADMIN_GAME_FLAGS, upsertStaff } from "../../admin/staff";
import { createSimServer } from "../testing/sim";
import {
	ADMIN,
	allResultsOf,
	banPayload,
	heartbeat,
	MOD,
	OTHER,
	PLAYER,
	resetServerAdmin,
	resultOf,
	sectionOf,
	setSiteRole,
	setupServerAdmin,
	staffed as staffedServer,
	userIdOf,
} from "./testing";

/** Admin XP pay notes (services/admin-xp) are logged beside the ban. */
const ADMIN_XP_LINE = / team XP: /;

let app: App;

beforeAll(async () => {
	app = await setupServerAdmin();
}, 120_000);

beforeEach(async () => {
	await resetServerAdmin();
});

const staffed = (name?: string) => staffedServer(app, name);
const ban = banPayload;

describe("admin.ban", () => {
	test("bans once: Ban + User mirror + sessions revoked + log + actor notified; duplicate answers", async () => {
		const sim = await staffed();
		const targetId = await userIdOf(PLAYER);
		await SessionModel.create({
			expiresAt: new Date(Date.now() + 86_400_000),
			token: "t-victim",
			userId: targetId,
		});
		const row = sim.emit("admin.ban", MOD, ban());
		const flush = await sim.flush({ duplicate: true });
		const [first, second] = allResultsOf(sim, flush, row);
		expect(first?.status).toBe("applied");
		expect(first?.result).toMatchObject({ permanent: false });
		expect(second).toMatchObject({ original: "applied", status: "duplicate" });
		expect(second?.result).toEqual(first?.result);

		const bans = await BanModel.find({ steamId: PLAYER }).lean();
		expect(bans).toHaveLength(1);
		expect(bans[0]?.reason).toBe("Cheating");
		expect(bans[0]?.lengthSeconds).toBe(3600);
		expect(String(bans[0]?.bannedById)).toBe(String(await userIdOf(MOD)));
		const user = await UserModel.findOne({ steamId: PLAYER }).lean();
		expect(user?.banned).toBe(true);
		expect(user?.banReason).toBe("Cheating");
		expect(user?.banExpires).toBeInstanceOf(Date);
		expect(await SessionModel.countDocuments({ userId: targetId })).toBe(0);
		const logs = await ServerLogModel.find({
			message: { $not: ADMIN_XP_LINE },
			steamId: MOD,
		}).lean();
		expect(logs).toHaveLength(1);
		expect(logs[0]?.hostname).toBe("Titan.TF | Upward");
		expect(logs[0]?.message).toContain(
			`banned "${PLAYER}" (Victim) for 60 minutes (Cheating)`
		);
		const notes = await NotificationModel.find({
			recipientId: await userIdOf(MOD),
		}).lean();
		expect(notes).toHaveLength(1);
		expect(notes[0]?.type).toBe("admin.ban.issued");

		const snap = await sim.snapshot(PLAYER, { sections: ["bans"] });
		const section = sectionOf<{
			active: { permanent: boolean; reason: string } | null;
			banned: boolean;
		}>(snap, "bans");
		expect(section.banned).toBe(true);
		expect(section.active?.reason).toBe("Cheating");
	});

	test("concurrent deliveries and a lost response still ban exactly once", async () => {
		const sim = await staffed();
		const row = sim.emit("admin.ban", MOD, ban(PLAYER, 0));
		const flush = await sim.flush({ concurrent: 3 });
		const results = allResultsOf(sim, flush, row);
		expect(results.filter((r) => r.status === "applied")).toHaveLength(1);
		// A "permanent" in-game ban is capped to 7 days (website extends it).
		expect(results.find((r) => r.status === "applied")?.result).toMatchObject({
			capped: true,
			permanent: false,
		});
		for (const r of results.filter((x) => x.status !== "applied")) {
			expect(["duplicate", "retry"]).toContain(r.status);
		}
		const lost = sim.emit(
			"admin.ban",
			MOD,
			ban(PLAYER, 30, { reason: "Again" })
		);
		await sim.flush({ dropResponse: true });
		const retry = await sim.flush();
		expect(resultOf(sim, retry, lost).status).toBe("duplicate");
		expect(await BanModel.countDocuments({ steamId: PLAYER })).toBe(2);
		// The 7-day ban is never shortened by the later 30 min ban.
		const user = await UserModel.findOne({ steamId: PLAYER }).lean();
		expect(user?.banned).toBe(true);
		expect(user?.banExpires?.getTime() ?? 0).toBeGreaterThan(
			Date.now() + 6 * 86_400_000
		);
		expect(
			await ServerLogModel.countDocuments({
				message: { $not: ADMIN_XP_LINE },
				steamId: MOD,
			})
		).toBe(2);
	});

	test("rights, immunity, presence and self are checked server-side", async () => {
		const sim = await staffed();
		sim.connect(ADMIN, "Admin");
		await sim.flush();
		await setSiteRole(ADMIN, "admin");

		// A plain player has no ban right.
		const forged = sim.emit("admin.ban", PLAYER, ban(MOD));
		// A mod cannot ban an admin.
		const immune = sim.emit("admin.ban", MOD, ban(ADMIN));
		// The target was never on this server.
		const absent = sim.emit("admin.ban", MOD, ban(OTHER));
		const self = sim.emit("admin.ban", MOD, ban(MOD));
		const flush = await sim.flush();
		expect(resultOf(sim, flush, forged)).toMatchObject({
			code: "FORBIDDEN",
			status: "rejected",
		});
		expect(resultOf(sim, flush, immune)).toMatchObject({
			code: "TARGET_IMMUNE",
			status: "rejected",
		});
		expect(resultOf(sim, flush, absent)).toMatchObject({
			code: "NOT_PRESENT",
			status: "rejected",
		});
		expect(resultOf(sim, flush, self)).toMatchObject({
			code: "SELF",
			status: "rejected",
		});
		expect(await BanModel.countDocuments()).toBe(0);
		expect(await UserModel.countDocuments({ banned: true })).toBe(0);
	});

	test("a RoleGrant ban flag is enough; a target that left < 1 h ago can be banned", async () => {
		const sim = await createSimServer(app);
		sim.connect(MOD, undefined, sim.now() - 150);
		sim.connect(PLAYER);
		await sim.flush();
		await RoleGrantModel.create({ flags: "bcd", immunity: 10, steamId: MOD });
		sim.disconnect(PLAYER);
		await sim.flush();
		const row = sim.emit("admin.ban", MOD, ban());
		const flush = await sim.flush();
		expect(resultOf(sim, flush, row).status).toBe("applied");
	});

	test("community servers have no admin capability", async () => {
		const sim = await createSimServer(app, { trust: "community" });
		sim.connect(MOD);
		sim.connect(PLAYER);
		await sim.flush();
		await setSiteRole(MOD, "root");
		const row = sim.emit("admin.ban", MOD, ban());
		const flush = await sim.flush();
		expect(resultOf(sim, flush, row)).toMatchObject({
			code: "FORBIDDEN_TYPE",
			status: "rejected",
		});
	});

	test("plausibility: minutes, reason and SteamID are validated", async () => {
		const sim = await staffed();
		const tooLong = sim.emit("admin.ban", MOD, ban(PLAYER, 99_999_999));
		const noReason = sim.emit(
			"admin.ban",
			MOD,
			ban(PLAYER, 5, { reason: "  " })
		);
		const badId = sim.emit("admin.ban", MOD, ban("123", 5));
		const flush = await sim.flush();
		for (const row of [tooLong, noReason, badId]) {
			expect(resultOf(sim, flush, row)).toMatchObject({
				code: "INVALID_PAYLOAD",
				status: "rejected",
			});
		}
	});
});

describe("admin.unban", () => {
	test("revokes active bans once; a second unban is NOT_BANNED", async () => {
		const sim = await staffed();
		sim.emit("admin.ban", MOD, ban(PLAYER, 0));
		await sim.flush();
		expect(
			(await BanModel.findOne({ steamId: PLAYER }).lean())?.permanent
		).toBe(false);
		// Unban needs admin (mod is not enough).
		const denied = sim.emit("admin.unban", MOD, { targetSteamId: PLAYER });
		const f1 = await sim.flush();
		expect(resultOf(sim, f1, denied)).toMatchObject({
			code: "FORBIDDEN",
			status: "rejected",
		});
		await setSiteRole(MOD, "admin");
		const ok = sim.emit("admin.unban", MOD, {
			reason: "Appeal accepted",
			targetSteamId: PLAYER,
		});
		const f2 = await sim.flush({ concurrent: 2 });
		const results = allResultsOf(sim, f2, ok);
		expect(results.filter((r) => r.status === "applied")).toHaveLength(1);
		expect(results.find((r) => r.status === "applied")?.result).toEqual({
			revoked: 1,
		});
		const row = await BanModel.findOne({ steamId: PLAYER }).lean();
		expect(row?.revokedAt).toBeInstanceOf(Date);
		expect((await UserModel.findOne({ steamId: PLAYER }).lean())?.banned).toBe(
			false
		);
		const again = sim.emit("admin.unban", MOD, { targetSteamId: PLAYER });
		const f3 = await sim.flush();
		expect(resultOf(sim, f3, again)).toMatchObject({
			code: "NOT_BANNED",
			status: "rejected",
		});
		const snap = await sim.snapshot(PLAYER, { sections: ["bans"] });
		expect(sectionOf(snap, "bans")).toEqual({ active: null, banned: false });
	});
});

describe("forged staff actors (a compromised token)", () => {
	test("a freshly started actor session can not ban", async () => {
		const sim = await createSimServer(app);
		await heartbeat(sim, 4);
		// session.start of the staff member and the ban in the same breath.
		sim.connect(MOD, "Mod");
		sim.connect(PLAYER, "Victim");
		await sim.flush();
		await setSiteRole(MOD, "admin");
		const row = sim.emit("admin.ban", MOD, ban(PLAYER, 0));
		const flush = await sim.flush();
		expect(resultOf(sim, flush, row)).toMatchObject({
			code: "ACTOR_NOT_ESTABLISHED",
			status: "rejected",
		});
		expect(await BanModel.countDocuments()).toBe(0);
	});

	test("in-game unban only lifts the actor's own bans", async () => {
		const sim = await staffed();
		const victimId = await userIdOf(PLAYER);
		await BanModel.create({
			bannedById: victimId,
			createdAt: new Date(),
			lengthSeconds: 0,
			permanent: true,
			reason: "Website ban",
			steamId: PLAYER,
			userId: victimId,
		});
		await UserModel.updateOne(
			{ steamId: PLAYER },
			{ $set: { banExpires: null, banned: true } }
		);
		await setSiteRole(MOD, "admin");
		const row = sim.emit("admin.unban", MOD, { targetSteamId: PLAYER });
		const flush = await sim.flush();
		expect(resultOf(sim, flush, row)).toMatchObject({
			code: "WEB_UNBAN_REQUIRED",
			status: "rejected",
		});
		expect((await UserModel.findOne({ steamId: PLAYER }).lean())?.banned).toBe(
			true
		);
	});
});

describe("admin.log", () => {
	test("LogAction and fail-open ban checks become ServerLog rows exactly once", async () => {
		const sim = await staffed("Titan.TF | Log");
		const action = sim.emit("admin.log", MOD, {
			kind: "action",
			message: '"Mod<2><[U:1:1]><>" turned on godmode for "Victim"',
			name: "Mod",
			targetSteamId: PLAYER,
		});
		const skipped = sim.emit("admin.log", PLAYER, {
			kind: "banCheckSkipped",
			message: "",
			name: "Victim",
		});
		const flush = await sim.flush({ duplicate: true });
		for (const row of [action, skipped]) {
			const [a, d] = allResultsOf(sim, flush, row);
			expect(a?.status).toBe("applied");
			expect(d?.status).toBe("duplicate");
		}
		const logs = await ServerLogModel.find({ hostname: "Titan.TF | Log" })
			.sort({ steamId: 1 })
			.lean();
		expect(logs).toHaveLength(2);
		expect(logs.map((l) => l.steamId).sort()).toEqual([MOD, PLAYER].sort());
		expect(logs.find((l) => l.steamId === PLAYER)?.message).toContain(
			"without a ban check"
		);
		const ev = await GameEventModel.findOne({
			type: "admin.log",
			steamId: PLAYER,
		}).lean();
		expect(ev?.class).toBe("admin");
	});

	test("an empty action message is rejected", async () => {
		const sim = await staffed();
		const row = sim.emit("admin.log", MOD, { kind: "action", message: "" });
		const flush = await sim.flush();
		expect(resultOf(sim, flush, row).status).toBe("rejected");
	});
});

describe("roles section", () => {
	test("RoleGrant (the /admin/staff record) + derived site role and Titan+; expired grants give nothing", async () => {
		const sim = await createSimServer(app);
		await heartbeat(sim, 3);
		sim.connect(ADMIN);
		sim.connect(PLAYER);
		sim.connect(OTHER);
		await sim.flush();
		// The admin console path: writes the RoleGrant, then `syncRoleGrant`
		// ({ authoritative: true }) derives User.role = admin from its flags and
		// (staff flags confer Titan+) a permanent `plusUntil` → `rt` in game.
		await upsertStaff(await userIdOf(ADMIN), ADMIN, {
			expiresAt: null,
			flags: "abcdfjkot:80",
			nickname: "Admin",
			role: "admin",
		});
		await RoleGrantModel.create({
			expiresAt: new Date(Date.now() - 60_000),
			flags: "z",
			steamId: OTHER,
		});
		const plusUntil = new Date(Date.now() + 7 * 86_400_000);
		await ProfileModel.updateOne({ steamId: PLAYER }, { $set: { plusUntil } });

		const admin = sectionOf<Record<string, unknown>>(
			await sim.snapshot(ADMIN, { sections: ["roles"] }),
			"roles"
		);
		// Admins hold every flag but root in game (#1312).
		expect(admin).toMatchObject({
			expiresAt: null,
			flags: ADMIN_GAME_FLAGS,
			immunity: 80,
			siteRole: "admin",
		});
		expect((await UserModel.findOne({ steamId: ADMIN }).lean())?.role).toBe(
			"admin"
		);
		const plus = sectionOf<Record<string, unknown>>(
			await sim.snapshot(PLAYER, { sections: ["roles"] }),
			"roles"
		);
		expect(plus).toMatchObject({
			expiresAt: Math.floor(plusUntil.getTime() / 1000),
			flags: "rt",
			siteRole: "user",
		});
		const expired = sectionOf<Record<string, unknown>>(
			await sim.snapshot(OTHER, { sections: ["roles"] }),
			"roles"
		);
		expect(expired).toMatchObject({ flags: "", immunity: 0, siteRole: "user" });
	});

	test("private: not served for a player who is not on the calling server", async () => {
		const sim = await createSimServer(app);
		const other = await createSimServer(app);
		other.connect(PLAYER);
		await other.flush();
		const snap = await sim.snapshot(PLAYER, { sections: ["roles"] });
		expect(sectionOf(snap, "roles")).not.toHaveProperty("flags");
	});
});

describe("server operations", () => {
	test("server.seed is applied once, then COOLDOWN", async () => {
		const sim = await createSimServer(app);
		const first = sim.emit("server.seed", PLAYER, {}, { immediate: true });
		const f1 = await sim.flush({ concurrent: 2 });
		expect(
			allResultsOf(sim, f1, first).filter((r) => r.status === "applied")
		).toHaveLength(1);
		const second = sim.emit("server.seed", PLAYER, {}, { immediate: true });
		const f2 = await sim.flush();
		expect(resultOf(sim, f2, second)).toMatchObject({
			code: "COOLDOWN",
			status: "rejected",
		});
		expect(await HeartbeatSeedModel.countDocuments()).toBe(1);
	});

	test("server.rcon.ack stores redacted output once; unknown commands are NOT_FOUND", async () => {
		const sim = await createSimServer(app);
		await RconCommandModel.create({
			command: "status",
			serverId: sim.serverId,
		});
		const claim = await sim.request("GET", "/rcon");
		const { items } = (await claim.json()) as {
			items: { command: string; id: string }[];
		};
		expect(items).toHaveLength(1);
		const id = items[0]?.id ?? "";
		const row = sim.emit("server.rcon.ack", null, {
			commandId: id,
			response: "token gs_abcdefghijklmnopqrstuvwxyz0123 leaked",
		});
		const unknown = sim.emit("server.rcon.ack", null, {
			commandId: "0123456789abcdef01234567",
			response: "x",
		});
		const flush = await sim.flush({ duplicate: true });
		const [a, d] = allResultsOf(sim, flush, row);
		expect(a?.status).toBe("applied");
		expect(d?.status).toBe("duplicate");
		expect(allResultsOf(sim, flush, unknown)[0]).toMatchObject({
			code: "NOT_FOUND",
			status: "rejected",
		});
		const doc = await RconCommandModel.findById(id).lean();
		expect(doc?.response).toBe("token gs_[redacted] leaked");
	});

	test("server.rcon.ack applies to a row queued with an empty response (#826)", async () => {
		const sim = await createSimServer(app);
		const queued = await RconCommandModel.create({
			command: "sv_tags",
			response: "",
			serverId: sim.serverId,
		});
		expect((await sim.request("GET", "/rcon")).status).toBe(200);
		const ack = sim.emit("server.rcon.ack", null, {
			commandId: String(queued._id),
			response: "sv_tags = 24/7",
		});
		const flush = await sim.flush();
		expect(allResultsOf(sim, flush, ack)[0]?.status).toBe("applied");
		const doc = await RconCommandModel.findById(queued._id).lean();
		expect(doc?.response).toBe("sv_tags = 24/7");
	});
});
