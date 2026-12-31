// The website tools that act on one game server follow the server limit of
// the actor's staff grant, like bans do (docs/game/STAFF-SYNC.md): console
// commands, the registry and plugin tokens, game API trust and events, which
// servers play a map pool, and the exceptions of a server.

import { beforeEach, describe, expect, test } from "bun:test";
import { randomUUID } from "node:crypto";
import {
	GameEventModel,
	GameInstallModel,
	GameServerModel,
	MapPoolServerModel,
	mongoose,
	RconCommandModel,
	RoleGrantModel,
	ServerConfigModel,
	ServerLiveModel,
	ServerLogModel,
	ServerTemplateModel,
} from "@hype/db";

import type { SessionUser } from "../../../testing/session-users";
import { errorCode } from "../../../testing/test-client";
import { loadParityAdminSuite } from "../../admin/parity-admin.fixtures";

const { app, call, makeUser, staff } = await loadParityAdminSuite();
const { updateLive } = await import(
	"../../../services/servers/live-state/store"
);
const { rotateServerToken } = await import("../../../services/servers/game");

const RCON = "/api/servers/admin/rcon";
const SUSPEND = { reason: "plugin spams events" };
/** Staff log line of a suspend (an unsuspend reads "unsuspended"). */
const SUSPENDED_LOG = /" suspended game server /;
const REGISTRY = "/api/servers/admin/registry";
const POOLS = "/api/servers/admin/map-pools";
const TEMPLATES = "/api/servers/admin/templates";
const GAME = "/api/game/v1/admin";
const OUTSIDE = "OUTSIDE_STAFF_SCOPE";

let serial = 0;

/** A registry server with a plugin heartbeat just now. */
async function server(alias: string, tags: string[]) {
	serial += 1;
	const doc = await GameServerModel.create({
		address: `10.8.0.${serial}:27015`,
		alias,
		legacyId: 800 + serial,
		tags,
		trust: "official",
	});
	await updateLive(doc._id, (d) => {
		d.plugin.at = new Date();
		return d;
	});
	return String(doc._id);
}

/** An admin whose grant is limited to these servers or modes. */
async function limitedAdmin(servers: string[]): Promise<SessionUser> {
	const user = await makeUser("admin");
	await RoleGrantModel.create({
		flags: "b",
		nickname: "Limited admin",
		servers,
		steamId: user.steamId,
	});
	return user;
}

const idsOf = async (res: Response, key: "items" | "online") =>
	((await res.json()) as Record<string, { id: string }[]>)[key]
		?.map((row) => row.id)
		.sort();

async function expectOutside(res: Response) {
	expect(res.status).toBe(403);
	expect(await errorCode(res)).toBe(OUTSIDE);
}

let pub = "";
let mvm = "";

beforeEach(async () => {
	await Promise.all([
		GameEventModel.deleteMany({}),
		GameInstallModel.deleteMany({}),
		GameServerModel.deleteMany({}),
		MapPoolServerModel.deleteMany({}),
		RconCommandModel.deleteMany({}),
		RoleGrantModel.deleteMany({}),
		ServerConfigModel.deleteMany({}),
		ServerLiveModel.deleteMany({}),
		ServerTemplateModel.deleteMany({}),
	]);
	pub = await server("Pub", ["pub"]);
	mvm = await server("MvM", ["mvm"]);
});

describe("console commands", () => {
	test("an admin limited to one server sends commands only there", async () => {
		const admin = await limitedAdmin([pub]);

		const other = await call("POST", RCON, {
			body: { command: "sm_say hi", serverId: mvm },
			user: admin,
		});
		await expectOutside(other);
		expect(await RconCommandModel.countDocuments({})).toBe(0);

		const own = await call("POST", RCON, {
			body: { command: "sm_say hi", serverId: pub },
			user: admin,
		});
		expect(own.status).toBe(201);
		const rows = await RconCommandModel.find({}).lean();
		expect(rows.map((row) => String(row.serverId))).toEqual([pub]);
	});

	test("the picker and the recent list show only the servers of the grant", async () => {
		const admin = await limitedAdmin([pub]);
		for (const serverId of [pub, mvm]) {
			// biome-ignore lint/performance/noAwaitInLoops: two calls in order
			const res = await call("POST", RCON, {
				body: { command: `sm_say ${serverId}`, serverId },
				user: staff.admin,
			});
			expect(res.status).toBe(201);
		}

		const mine = (await (await call("GET", RCON, { user: admin })).json()) as {
			online: { id: string }[];
			recent: { command: string }[];
		};
		expect(mine.online.map((row) => row.id)).toEqual([pub]);
		expect(mine.recent.map((row) => row.command)).toEqual([`sm_say ${pub}`]);

		const all = (await (
			await call("GET", RCON, { user: staff.admin })
		).json()) as { online: { id: string }[]; recent: unknown[] };
		expect(all.online.map((row) => row.id).sort()).toEqual([pub, mvm].sort());
		expect(all.recent).toHaveLength(2);
	});

	test("a mode limit covers the servers of that mode", async () => {
		const admin = await limitedAdmin(["tag:mvm"]);
		const own = await call("POST", RCON, {
			body: { command: "sm_say hi", serverId: mvm },
			user: admin,
		});
		expect(own.status).toBe(201);
		await expectOutside(
			await call("POST", RCON, {
				body: { command: "sm_say hi", serverId: pub },
				user: admin,
			})
		);
	});

	test("an admin for every server, with or without a grant row, is not limited", async () => {
		const wide = await limitedAdmin(["*"]);
		for (const user of [wide, staff.admin, staff.root]) {
			// biome-ignore lint/performance/noAwaitInLoops: three calls in order
			const res = await call("POST", RCON, {
				body: { command: "sm_say hi", serverId: mvm },
				user,
			});
			expect(res.status).toBe(201);
		}
	});
});

describe("registry and plugin tokens", () => {
	test("a limited admin sees and edits only the servers of the grant", async () => {
		const admin = await limitedAdmin([pub]);

		expect(
			await idsOf(await call("GET", REGISTRY, { user: admin }), "items")
		).toEqual([pub]);
		expect(
			await idsOf(await call("GET", REGISTRY, { user: staff.admin }), "items")
		).toEqual([pub, mvm].sort());

		await expectOutside(
			await call("PATCH", `${REGISTRY}/${mvm}`, {
				body: { featured: true },
				user: admin,
			})
		);
		await expectOutside(
			await call("POST", `${REGISTRY}/${mvm}/token`, {
				body: {},
				user: admin,
			})
		);
		await expectOutside(
			await call("POST", REGISTRY, {
				body: { address: "10.8.9.9:27015", region: "SEA" },
				user: admin,
			})
		);
		const other = await GameServerModel.findById(mvm)
			.select("+apiKeyHash featured")
			.lean();
		expect(other?.featured).toBe(false);
		expect(other?.apiKeyHash ?? "").toBe("");
		expect(await GameServerModel.countDocuments({})).toBe(2);

		const edit = await call("PATCH", `${REGISTRY}/${pub}`, {
			body: { featured: true },
			user: admin,
		});
		expect(edit.status).toBe(200);
		const token = await call("POST", `${REGISTRY}/${pub}/token`, {
			body: {},
			user: admin,
		});
		expect(token.status).toBe(200);
	});
});

describe("game API tools", () => {
	test("trust, suspend, unsuspend and sync follow the grant", async () => {
		const admin = await limitedAdmin([pub]);

		await expectOutside(
			await call("POST", `${GAME}/servers/${mvm}/trust`, {
				body: { capabilities: [] },
				user: admin,
			})
		);
		await expectOutside(
			await call("POST", `${GAME}/servers/${mvm}/suspend`, {
				body: SUSPEND,
				user: admin,
			})
		);
		await expectOutside(
			await call("POST", `${GAME}/servers/${mvm}/unsuspend`, { user: admin })
		);
		await expectOutside(
			await call("GET", `${GAME}/servers/${mvm}/sync`, { user: admin })
		);
		const outside = await GameServerModel.findById(mvm).lean();
		expect(outside?.suspendedAt ?? null).toBeNull();

		const allowed: [string, string, unknown, SessionUser][] = [
			["POST", `${GAME}/servers/${pub}/trust`, { capabilities: [] }, admin],
			["POST", `${GAME}/servers/${pub}/suspend`, SUSPEND, admin],
			["POST", `${GAME}/servers/${pub}/unsuspend`, undefined, admin],
			["GET", `${GAME}/servers/${pub}/sync`, undefined, admin],
			["POST", `${GAME}/servers/${mvm}/unsuspend`, undefined, staff.admin],
		];
		for (const [method, path, body, user] of allowed) {
			// biome-ignore lint/performance/noAwaitInLoops: sequential sweep
			const res = await call(method, path, { body, user });
			expect({ path, status: res.status }).toEqual({ path, status: 200 });
		}
	});

	test("suspend refuses the server's calls until an unsuspend (#731)", async () => {
		const token = await rotateServerToken(pub, 0);
		const ping = () =>
			app.request("/api/game/v1/ping", {
				headers: { authorization: `Bearer ${token}` },
			});
		const suspend = () =>
			call("POST", `${GAME}/servers/${pub}/suspend`, {
				body: SUSPEND,
				user: staff.admin,
			});
		const logged = () =>
			ServerLogModel.countDocuments({ message: SUSPENDED_LOG });
		const logsBefore = await logged();
		expect((await ping()).status).toBe(200);

		expect((await suspend()).status).toBe(200);
		const refused = await ping();
		expect(refused.status).toBe(403);
		expect(await errorCode(refused)).toBe("SUSPENDED");
		const row = await GameServerModel.findById(pub).lean();
		expect(row?.suspendReason).toBe(SUSPEND.reason);
		expect(await logged()).toBe(logsBefore + 1);

		const twice = await suspend();
		expect(twice.status).toBe(409);
		expect(await errorCode(twice)).toBe("ALREADY_SUSPENDED");
		const blank = await call("POST", `${GAME}/servers/${pub}/suspend`, {
			body: { reason: " " },
			user: staff.admin,
		});
		expect(blank.status).toBe(400);
		const missing = await call(
			"POST",
			`${GAME}/servers/${new mongoose.Types.ObjectId()}/suspend`,
			{ body: SUSPEND, user: staff.admin }
		);
		expect(missing.status).toBe(404);

		const lifted = await call("POST", `${GAME}/servers/${pub}/unsuspend`, {
			user: staff.admin,
		});
		expect(lifted.status).toBe(200);
		expect((await ping()).status).toBe(200);
	});

	test("events are listed only for the servers of the grant", async () => {
		const admin = await limitedAdmin([pub]);
		await GameEventModel.collection.insertMany(
			[pub, mvm].map((serverId, seq) => ({
				class: "progress",
				eventId: randomUUID(),
				installId: randomUUID(),
				occurredAt: new Date(),
				receivedAt: new Date(),
				seq,
				serverId: new mongoose.Types.ObjectId(serverId),
				status: "applied",
				type: "test",
			}))
		);
		const servers = async (res: Response) =>
			((await res.json()) as { items: { serverId: string }[] }).items
				.map((row) => row.serverId)
				.sort();

		expect(
			await servers(await call("GET", `${GAME}/events`, { user: admin }))
		).toEqual([pub]);
		expect(
			await servers(
				await call("GET", `${GAME}/events?serverId=${pub}`, { user: admin })
			)
		).toEqual([pub]);
		await expectOutside(
			await call("GET", `${GAME}/events?serverId=${mvm}`, { user: admin })
		);
		expect(
			await servers(await call("GET", `${GAME}/events`, { user: staff.admin }))
		).toEqual([pub, mvm].sort());
	});

	test("an install moves only between servers of the grant", async () => {
		const admin = await limitedAdmin([pub]);
		const installId = randomUUID();
		await GameInstallModel.collection.insertOne({
			bootHistory: [],
			firstSeenAt: new Date(),
			installId,
			serverId: new mongoose.Types.ObjectId(mvm),
		});
		const bind = (user: SessionUser, serverId: string) =>
			call("POST", `${GAME}/installs/${installId}/bind`, {
				body: { serverId },
				user,
			});
		const boundTo = async () =>
			String((await GameInstallModel.findOne({ installId }).lean())?.serverId);

		// Not away from a server outside the grant, and not onto one.
		await expectOutside(await bind(admin, pub));
		expect(await boundTo()).toBe(mvm);
		expect((await bind(staff.admin, pub)).status).toBe(200);
		await expectOutside(await bind(admin, mvm));
		expect(await boundTo()).toBe(pub);
		expect((await bind(admin, pub)).status).toBe(200);
	});
});

describe("map pool servers", () => {
	test("a limited admin assigns only the servers of the grant", async () => {
		const admin = await limitedAdmin([pub]);
		const created = await call("POST", POOLS, {
			body: { name: "Scope pool" },
			user: staff.admin,
		});
		expect(created.status).toBe(201);
		const pool = ((await created.json()) as { id: string }).id;
		const assign = (user: SessionUser, serverIds: string[]) =>
			call("PUT", `${POOLS}/${pool}/servers`, { body: { serverIds }, user });
		const assigned = async () =>
			(await MapPoolServerModel.find({ poolId: pool }).lean())
				.map((link) => String(link.serverId))
				.sort();

		await expectOutside(await assign(admin, [mvm]));
		expect(await assigned()).toEqual([]);
		expect((await assign(admin, [pub])).status).toBe(200);
		expect((await assign(staff.admin, [pub, mvm])).status).toBe(200);
		// Taking a server outside the grant off the pool is refused too.
		await expectOutside(await assign(admin, [pub]));
		await expectOutside(await assign(admin, []));
		expect(await assigned()).toEqual([pub, mvm].sort());
		// The servers outside the grant stay as they are: nothing to refuse.
		expect((await assign(admin, [pub, mvm])).status).toBe(200);
	});
});

describe("server templates", () => {
	test("a limited admin offers sponsors only templates of the grant", async () => {
		const admin = await limitedAdmin([pub]);
		const created = await call("POST", TEMPLATES, {
			body: { name: "MvM" },
			user: staff.admin,
		});
		expect(created.status).toBe(201);
		const { id } = (await created.json()) as { id: string };
		const use = (serverIds: string[]) =>
			call("PUT", `${TEMPLATES}/${id}/servers`, {
				body: { serverIds },
				user: staff.admin,
			});
		const offer = () =>
			call("PUT", `${TEMPLATES}/${id}/sponsors`, {
				body: { sponsorPick: true },
				user: admin,
			});
		const offered = async () =>
			(await ServerTemplateModel.findById(id).lean())?.sponsorPick ?? false;

		expect((await use([mvm])).status).toBe(200);
		await expectOutside(await offer());
		expect(await offered()).toBe(false);
		expect((await use([pub])).status).toBe(200);
		expect((await offer()).status).toBe(200);
		expect(await offered()).toBe(true);
	});
});

describe("server configs", () => {
	test("a limited admin saves only what reaches the servers of the grant", async () => {
		const admin = await limitedAdmin([pub]);
		const save = (key: string) =>
			call("PATCH", `/api/servers/admin/configs/${key}`, {
				body: {
					revision: 0,
					settings: [{ name: "mp_timelimit", value: "30" }],
				},
				user: admin,
			});
		await expectOutside(await save(`server-${mvm}`));
		await expectOutside(await save("all"));
		expect(await ServerConfigModel.countDocuments({})).toBe(0);
		expect((await save(`server-${pub}`)).status).toBe(200);
	});
});
