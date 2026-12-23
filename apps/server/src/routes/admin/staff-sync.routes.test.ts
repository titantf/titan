// Staff sync (docs/game/STAFF-SYNC.md): /admin/staff grants and website bans
// limited to some servers, the audit log row of every change, and the
// `sm_reloadadmins` refresh queued to the ONLINE servers the change covers.
import { beforeEach, describe, expect, test } from "bun:test";
import {
	BanModel,
	GameServerModel,
	RconCommandModel,
	RoleGrantModel,
	ServerLiveModel,
	ServerLogModel,
	UserModel,
} from "@hype/db";

import { errorCode } from "../../testing/test-client";
import { loadParityAdminSuite } from "./parity-admin.fixtures";

const { call, makeUser, staff } = await loadParityAdminSuite();
const { getActiveBan } = await import("../../services/core/bans");
const { updateLive } = await import("../../services/servers/live-state/store");
const { STAFF_SYNC_COMMAND, STAFF_SYNC_JOB } = await import(
	"../../services/admin/staff-sync"
);

let serial = 0;

/** A registry server; `live` marks a plugin heartbeat just now. */
async function server(alias: string, tags: string[], live: boolean) {
	serial += 1;
	const doc = await GameServerModel.create({
		address: `10.9.0.${serial}:27015`,
		alias,
		legacyId: 900 + serial,
		tags,
		trust: "official",
	});
	if (live) {
		await updateLive(doc._id, (d) => {
			d.plugin.at = new Date();
			return d;
		});
	}
	return { id: String(doc._id), label: `#${900 + serial}` };
}

/** Pending refresh commands per server id. */
async function refreshes() {
	const rows = await RconCommandModel.find({
		command: STAFF_SYNC_COMMAND,
		issued: false,
	}).lean();
	for (const row of rows) {
		expect(row.issuerJob).toBe(STAFF_SYNC_JOB);
	}
	return rows.map((r) => String(r.serverId)).sort();
}

/** Admin XP pay notes (services/admin-xp) are logged after the action itself. */
const ADMIN_XP_LINE = / team XP: /;

const lastAudit = async () =>
	(
		await ServerLogModel.findOne({
			hostname: "Website",
			message: { $not: ADMIN_XP_LINE },
		})
			.sort({ _id: -1 })
			.lean()
	)?.message ?? "";

beforeEach(async () => {
	await Promise.all([
		GameServerModel.deleteMany({}),
		ServerLiveModel.deleteMany({}),
		RconCommandModel.deleteMany({}),
	]);
});

describe("server admins (/admin/staff)", () => {
	test("a grant for some servers is stored, logged and refreshes only the online servers it covers", async () => {
		const pub = await server("Pub", ["pub"], true);
		const mvm = await server("MvM", ["mvm"], true);
		const offline = await server("Pub 2", ["pub"], false);
		const target = await makeUser("user");

		const res = await call("PUT", `/api/admin/staff/${target.id}`, {
			body: {
				flags: "bcdefgjk:80",
				nickname: "Pub admin",
				role: "admin",
				servers: [pub.id, offline.id],
			},
			user: staff.root,
		});
		expect(res.status).toBe(200);
		const body = (await res.json()) as {
			refreshed: number;
			staff: { servers: string[] };
		};
		expect(body.refreshed).toBe(1);
		expect(body.staff.servers).toEqual([pub.id, offline.id].sort());
		const grant = await RoleGrantModel.findOne({
			steamId: target.steamId,
		}).lean();
		expect(grant?.servers).toEqual([pub.id, offline.id].sort());
		expect(await refreshes()).toEqual([pub.id]);
		const audit = await lastAudit();
		expect(audit).toContain(`on servers ${pub.label}, ${offline.label}`);
		expect(audit).toContain("bcdefgjk:80");

		// Widened to every server: MvM gets its refresh, Pub already has one waiting.
		const wide = await call("PUT", `/api/admin/staff/${target.id}`, {
			body: { nickname: "Pub admin", role: "admin", servers: ["*"] },
			user: staff.root,
		});
		expect(((await wide.json()) as { refreshed: number }).refreshed).toBe(1);
		expect(await refreshes()).toEqual([pub.id, mvm.id].sort());
		expect(
			(await RoleGrantModel.findOne({ steamId: target.steamId }).lean())
				?.servers ?? []
		).toEqual([]);
		expect(await lastAudit()).toContain("on all servers");
	});

	test("a mode scope covers every server of that mode; removal refreshes them", async () => {
		const pub = await server("Pub", ["pub"], true);
		const mvm = await server("MvM", ["mvm"], true);
		const target = await makeUser("user");
		await call("PUT", `/api/admin/staff/${target.id}`, {
			body: { nickname: "MvM mod", role: "mod", servers: ["tag:mvm"] },
			user: staff.root,
		});
		expect(await refreshes()).toEqual([mvm.id]);
		expect(await lastAudit()).toContain("on mode mvm");
		await RconCommandModel.deleteMany({});

		const removed = await call("DELETE", `/api/admin/staff/${target.id}`, {
			body: { reason: "stepped down" },
			user: staff.root,
		});
		expect(removed.status).toBe(200);
		expect(((await removed.json()) as { refreshed: number }).refreshed).toBe(1);
		expect(await refreshes()).toEqual([mvm.id]);
		expect(await refreshes()).not.toContain(pub.id);
		expect(await lastAudit()).toContain("stepped down");
	});

	test("only root edits grants; a malformed scope is refused", async () => {
		const target = await makeUser("user");
		const asAdmin = await call("PUT", `/api/admin/staff/${target.id}`, {
			body: { nickname: "x", role: "mod", servers: ["*"] },
			user: staff.admin,
		});
		expect(asAdmin.status).toBe(403);
		const bad = await call("PUT", `/api/admin/staff/${target.id}`, {
			body: { nickname: "x", role: "mod", servers: ["not a server"] },
			user: staff.root,
		});
		expect(bad.status).toBe(400);
		expect(await errorCode(bad)).toBeTruthy();
	});
});

describe("server choices (/admin/staff/servers)", () => {
	test("mods get the servers (online first) and the modes; players are refused", async () => {
		const offline = await server("Pub 2", ["pub"], false);
		const live = await server("MvM", ["mvm"], true);
		const res = await call("GET", "/api/admin/staff/servers", {
			user: staff.mod,
		});
		expect(res.status).toBe(200);
		const body = (await res.json()) as {
			modes: { id: string }[];
			servers: { id: string; live: boolean }[];
		};
		expect(body.servers.map((s) => [s.id, s.live])).toEqual([
			[live.id, true],
			[offline.id, false],
		]);
		expect(body.modes.map((m) => m.id).sort()).toEqual(["tag:mvm", "tag:pub"]);
		const player = await makeUser("user");
		expect(
			(await call("GET", "/api/admin/staff/servers", { user: player })).status
		).toBe(403);
	});
});

describe("bans limited to some servers", () => {
	test("a mod bans for a custom length on one mode: game only, logged, refreshed", async () => {
		const pub = await server("Pub", ["pub"], true);
		const mvm = await server("MvM", ["mvm"], true);
		const player = await makeUser("user");
		const before = Date.now();
		const res = await call("POST", `/api/admin/users/${player.id}/ban`, {
			body: { expiresInMinutes: 90, reason: "griefing", servers: ["tag:mvm"] },
			user: staff.mod,
		});
		expect(res.status).toBe(200);
		expect(((await res.json()) as { refreshed: number }).refreshed).toBe(1);
		expect(await refreshes()).toEqual([mvm.id]);
		expect(await refreshes()).not.toContain(pub.id);

		const row = await BanModel.findOne({ steamId: player.steamId }).lean();
		expect(row?.servers).toEqual(["tag:mvm"]);
		const length = (row?.expiresAt?.getTime() ?? 0) - before;
		expect(length).toBeGreaterThan(89 * 60_000);
		expect(length).toBeLessThan(91 * 60_000);
		// Not a website ban: still signed in, no site-wide ban.
		expect((await UserModel.findById(player.id).lean())?.banned).toBeFalsy();
		expect(await getActiveBan(player.steamId)).toBeNull();
		expect(await lastAudit()).toContain("on mode mvm for 90 minutes");

		const detail = (await (
			await call("GET", `/api/admin/users/${player.id}`, { user: staff.mod })
		).json()) as { serverBan: { servers: string[] } | null };
		expect(detail.serverBan?.servers).toEqual(["tag:mvm"]);

		const lifted = await call("POST", `/api/admin/users/${player.id}/unban`, {
			body: { reason: "wrong player" },
			user: staff.mod,
		});
		expect(lifted.status).toBe(200);
		expect(
			(await BanModel.findOne({ steamId: player.steamId }).lean())?.revokedAt
		).toBeTruthy();
		expect(await lastAudit()).toContain("wrong player");
	});

	test("a ban on every server is still a website ban and refreshes every online server", async () => {
		const pub = await server("Pub", ["pub"], true);
		const mvm = await server("MvM", ["mvm"], true);
		const player = await makeUser("user");
		const res = await call("POST", `/api/admin/users/${player.id}/ban`, {
			body: { expiresInDays: 1, reason: "cheating", servers: ["*"] },
			user: staff.mod,
		});
		expect(res.status).toBe(200);
		expect(await refreshes()).toEqual([pub.id, mvm.id].sort());
		expect((await UserModel.findById(player.id).lean())?.banned).toBe(true);
		expect((await getActiveBan(player.steamId))?.reason).toBe("cheating");
		expect(
			(await BanModel.findOne({ steamId: player.steamId }).lean())?.servers ??
				[]
		).toEqual([]);
	});
});
