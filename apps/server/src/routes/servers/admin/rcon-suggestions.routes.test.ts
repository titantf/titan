// The console box (titantf/titan#1477): it suggests commands of the game,
// SourceMod and our plugins, follows the staff server limit, and a password
// in a command is never suggested, listed, logged or kept.

import { beforeEach, describe, expect, test } from "bun:test";
import {
	RCON_HIDDEN,
	type RconCatalog,
	type RconContext,
} from "@hype/contracts/staff-rcon";
import {
	GameServerModel,
	mongoose,
	RconCommandModel,
	RoleGrantModel,
	ServerLiveModel,
	ServerLogModel,
	ServerPluginsModel,
} from "@hype/db";

import { errorCode } from "../../../testing/test-client";
import { loadParityAdminSuite } from "../../admin/parity-admin.fixtures";

const { call, makeUser, staff } = await loadParityAdminSuite();
const { updateLive } = await import(
	"../../../services/servers/live-state/store"
);
const { ackRconCommand, claimRconCommands } = await import(
	"../../../services/servers/game"
);

const RCON = "/api/servers/admin/rcon";
const SECRET = "hunter2-not-for-logs";
const SECRET_WORDS_RE = /passw|token|secret|webhook/i;

let serverId = "";
let otherId = "";

async function server(serial: number): Promise<string> {
	const doc = await GameServerModel.create({
		address: `10.8.1.${serial}:27015`,
		alias: `Rcon ${serial}`,
		legacyId: 900 + serial,
		trust: "official",
	});
	return String(doc._id);
}

const catalog = async (id = serverId) =>
	(await (
		await call("GET", `${RCON}/catalog?serverId=${id}`, { user: staff.admin })
	).json()) as RconCatalog;

const context = async () =>
	(await (
		await call("GET", `${RCON}/context?serverId=${serverId}`, {
			user: staff.admin,
		})
	).json()) as RconContext;

const run = (command: string) =>
	call("POST", RCON, { body: { command, serverId }, user: staff.admin });

beforeEach(async () => {
	await Promise.all([
		GameServerModel.deleteMany({}),
		RconCommandModel.deleteMany({}),
		RoleGrantModel.deleteMany({}),
		ServerLiveModel.deleteMany({}),
		ServerPluginsModel.deleteMany({}),
		ServerLogModel.deleteMany({}),
	]);
	serverId = await server(1);
	otherId = await server(2);
});

describe("what the box suggests", () => {
	test("commands and settings of TF2, SourceMod and our plugins, once each", async () => {
		const { entries } = await catalog();
		const byName = new Map(entries.map((entry) => [entry.name, entry]));
		expect(byName.size).toBe(entries.length);

		expect(byName.get("changelevel")).toMatchObject({
			args: "<map>",
			defaultValue: null,
			source: "tf2",
		});
		expect(byName.get("mp_friendlyfire")).toMatchObject({
			defaultValue: "0",
			source: "tf2",
			values: ["0", "1"],
		});
		expect(byName.get("sm plugins reload")?.args).toBe("<plugin>");
		expect(byName.get("sm_kick")).toMatchObject({
			args: "<player> [reason]",
			source: "sourcemod",
		});
		expect(byName.get("sm_restartmap")?.source).toBe("titan");
		expect(byName.get("titan_site_url")).toMatchObject({
			defaultValue: "https://titan.tf",
			source: "titan",
		});
		for (const entry of entries) {
			expect(entry.name).not.toBe("");
			expect(entry.description).not.toBe("");
		}
	});

	test("no name that holds a secret", async () => {
		const { entries } = await catalog();
		expect(
			entries.map((e) => e.name).filter((name) => SECRET_WORDS_RE.test(name))
		).toEqual([]);
		expect(entries.map((e) => e.name)).not.toContain("titan_partner_key");
	});

	test("a command of a plugin the server does not run is marked", async () => {
		await ServerPluginsModel.create({
			plugins: [
				{ file: "basecommands.smx", status: "running" },
				{ file: "funcommands.smx", status: "disabled" },
			],
			reportedAt: new Date(),
			serverId,
		});
		const missing = new Map(
			(await catalog()).entries.map((entry) => [entry.name, entry.missing])
		);
		expect(missing.get("sm_kick")).toBe(false);
		expect(missing.get("sm_beacon")).toBe(true);
		expect(missing.get("sm_restartmap")).toBe(true);
		expect(missing.get("status")).toBe(false);
		// The other server never reported: nothing is known to be missing.
		const other = await catalog(otherId);
		expect(other.entries.some((entry) => entry.missing)).toBe(false);
	});

	test("the players on the server and your own last commands", async () => {
		await updateLive(new mongoose.Types.ObjectId(serverId), (d) => {
			d.plugin.at = new Date();
			d.playerList = [
				{
					class: 1,
					joinedAt: null,
					name: "meanie",
					score: 0,
					steamId: "76561197960265974",
					team: 2,
				},
			];
			return d;
		});
		await run("sm_say one");
		await run("sm_say two");
		await run("sm_say one");
		await call("POST", RCON, {
			body: { command: "sm_say theirs", serverId },
			user: await makeUser("admin"),
		});

		const { players, recent } = await context();
		expect(players).toEqual([{ name: "meanie", steam3: "[U:1:246]" }]);
		expect([...recent].sort()).toEqual(["sm_say one", "sm_say two"]);
	});
});

describe("a password in a command", () => {
	test("is never suggested, listed or logged", async () => {
		expect((await run(`rcon_password ${SECRET}`)).status).toBe(201);
		expect((await run(`sv_password "${SECRET}"; status`)).status).toBe(201);

		expect((await context()).recent).toEqual([]);
		const list = await (await call("GET", RCON, { user: staff.admin })).text();
		expect(list).toContain(RCON_HIDDEN);
		expect(list).not.toContain(SECRET);
		const logs = JSON.stringify(await ServerLogModel.find({}).lean());
		expect(logs).toContain("rcon_password");
		expect(logs).not.toContain(SECRET);
	});

	test("reaches the server once and is not kept after that", async () => {
		await run(`sv_password ${SECRET}`);
		const id = new mongoose.Types.ObjectId(serverId);
		const [claimed] = await claimRconCommands(id);
		expect(claimed?.command).toBe(`sv_password ${SECRET}`);
		await ackRconCommand(
			id,
			claimed?.id ?? "",
			`"sv_password" = "${SECRET}" ( def. "" )`
		);

		const kept = await RconCommandModel.findOne({}).lean();
		expect(kept?.issued).toBe(true);
		expect(kept?.response).toContain(RCON_HIDDEN);
		expect(JSON.stringify(kept)).not.toContain(SECRET);
	});
});

describe("who may ask", () => {
	test("staff limited to one server get only that one", async () => {
		const admin = await makeUser("admin");
		await RoleGrantModel.create({
			flags: "b",
			nickname: "Limited admin",
			servers: [serverId],
			steamId: admin.steamId,
		});
		for (const path of ["catalog", "context"]) {
			// biome-ignore lint/performance/noAwaitInLoops: two calls in order
			const own = await call("GET", `${RCON}/${path}?serverId=${serverId}`, {
				user: admin,
			});
			expect(own.status).toBe(200);
			const other = await call("GET", `${RCON}/${path}?serverId=${otherId}`, {
				user: admin,
			});
			expect(other.status).toBe(403);
			expect(await errorCode(other)).toBe("OUTSIDE_STAFF_SCOPE");
		}
	});

	test("moderators can't", async () => {
		const res = await call("GET", `${RCON}/catalog?serverId=${serverId}`, {
			user: staff.mod,
		});
		expect(res.status).toBe(403);
	});
});
