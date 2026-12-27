// One staff message to all game servers (titantf/titan#2906): who may send it,
// that each online server gets it once, and that an offline one is named.
import { beforeEach, describe, expect, test } from "bun:test";
import type { ServerMessageList } from "@hype/contracts/server-messages";
import { SERVER_MESSAGE_MAX_AGE_MS } from "@hype/contracts/server-messages";
import {
	GameServerModel,
	mongoose,
	RateLimitModel,
	RconCommandModel,
	RoleGrantModel,
	ServerConsoleAccessModel,
	ServerConsoleBatchModel,
	ServerConsoleModel,
	ServerLiveModel,
	ServerLogModel,
	ServerMessageModel,
} from "@hype/db";

import type { SessionUser } from "../../../testing/session-users";
import { errorCode } from "../../../testing/test-client";
import { loadParityAdminSuite } from "../../admin/parity-admin.fixtures";

const { call, makeUser, staff } = await loadParityAdminSuite();
const { claimRconCommands } = await import("../../../services/servers/game");
const { seedLive } = await import(
	"../../../services/servers/live-state/testing"
);

const BASE = "/api/servers/admin/console";

let first = "";
let second = "";
let offline = "";

const idOf = (id: string) => new mongoose.Types.ObjectId(id);

async function server(serial: number, online: boolean): Promise<string> {
	const doc = await GameServerModel.create({
		address: `10.8.3.${serial}:27015`,
		legacyId: 960 + serial,
		trust: "official",
	});
	if (online) {
		await seedLive(doc._id, { hostname: `Server ${serial}`, map: "pl_upward" });
	}
	return String(doc._id);
}

const send = (user: SessionUser, body: Record<string, unknown> = {}) =>
	call("POST", `${BASE}/messages`, {
		body: { servers: "all", show: "chat", text: "Restart at 20:00", ...body },
		user,
	});
const messages = async (user: SessionUser) => {
	const res = await call("GET", `${BASE}/messages`, { user });
	expect(res.status).toBe(200);
	return ((await res.json()) as ServerMessageList).messages;
};
const statesFor = async (user: SessionUser) => {
	const [latest] = await messages(user);
	return Object.fromEntries(
		(latest?.servers ?? []).map(({ id, state }) => [id, state])
	);
};
const queued = async () =>
	(await RconCommandModel.find().sort({ command: 1 }).lean()).map((row) => ({
		command: row.command,
		server: String(row.serverId),
	}));

beforeEach(async () => {
	await Promise.all([
		GameServerModel.deleteMany({}),
		RateLimitModel.deleteMany({}),
		RconCommandModel.deleteMany({}),
		RoleGrantModel.deleteMany({}),
		ServerConsoleAccessModel.deleteMany({}),
		ServerConsoleBatchModel.deleteMany({}),
		ServerConsoleModel.deleteMany({}),
		ServerLiveModel.deleteMany({}),
		ServerLogModel.deleteMany({}),
		ServerMessageModel.deleteMany({}),
	]);
	first = await server(1, true);
	second = await server(2, true);
	offline = await server(3, false);
});

describe("one message to all servers", () => {
	test("each online server gets it once, and the offline one is named", async () => {
		const res = await send(staff.admin);
		expect(res.status).toBe(201);
		const rows = await queued();
		expect(rows.map((row) => row.command)).toEqual([
			"sm_say Restart at 20:00",
			"sm_say Restart at 20:00",
		]);
		expect(rows.map((row) => row.server).toSorted()).toEqual(
			[first, second].toSorted()
		);
		expect(await claimRconCommands(idOf(first))).toHaveLength(1);
		expect(await claimRconCommands(idOf(first))).toHaveLength(0);
		expect(await statesFor(staff.admin)).toEqual({
			[first]: "got",
			[offline]: "offline",
			[second]: "waiting",
		});
	});

	test("it is in the staff log and in each server's console", async () => {
		await send(staff.admin, { show: "center" });
		const log = (await ServerLogModel.find().lean()).map((row) => row.message);
		expect(log).toHaveLength(1);
		expect(log[0]).toContain('sent "Restart at 20:00" (Middle of the screen)');
		expect(log[0]).toContain("to 2 of 3 servers: #961, #962");
		const feeds = await ServerConsoleBatchModel.find().lean();
		expect(feeds.map((feed) => feed.lines[0]?.x)).toEqual([
			"> sm_csay Restart at 20:00",
			"> sm_csay Restart at 20:00",
		]);
	});

	test("a server that does not take it in time never shows it", async () => {
		await send(staff.admin);
		const old = new Date(Date.now() - SERVER_MESSAGE_MAX_AGE_MS - 1000);
		// The driver itself: mongoose keeps `createdAt` as it was.
		await RconCommandModel.collection.updateMany(
			{},
			{ $set: { createdAt: old } }
		);
		await ServerMessageModel.updateMany({}, { $set: { at: old } });
		expect(await claimRconCommands(idOf(first))).toHaveLength(0);
		expect(await statesFor(staff.admin)).toMatchObject({
			[first]: "missed",
			[offline]: "offline",
		});
	});

	test("only the picked servers get it, and the text is one safe line", async () => {
		const res = await send(staff.admin, {
			servers: [first],
			show: "menu",
			text: 'Vote now;\nquit "x"',
		});
		expect(res.status).toBe(201);
		expect(await queued()).toEqual([
			{ command: "sm_msay Vote now, quit 'x'", server: first },
		]);
	});

	test("nothing is sent without a text or an online server", async () => {
		const empty = await send(staff.admin, { text: " \n " });
		expect(empty.status).toBe(400);
		expect(await errorCode(empty)).toBe("MESSAGE_REFUSED");
		const off = await send(staff.admin, { servers: [offline] });
		expect(off.status).toBe(409);
		expect(await errorCode(off)).toBe("NO_SERVER_ONLINE");
		expect(await queued()).toEqual([]);
		expect(await messages(staff.admin)).toEqual([]);
	});
});

describe("who may send it", () => {
	test("players and moderators without the console are refused", async () => {
		const player = await makeUser("user");
		const answers = await Promise.all([
			send(player),
			send(staff.mod),
			call("GET", `${BASE}/messages`, { user: player }),
			call("GET", `${BASE}/messages`, { user: staff.mod }),
		]);
		expect(answers.map((res) => res.status)).toEqual([403, 403, 403, 403]);
		expect(await queued()).toEqual([]);
	});

	test("a moderator who may only read the console reads, and can not send", async () => {
		await ServerConsoleAccessModel.create({ key: "access", mods: "read" });
		expect((await send(staff.mod)).status).toBe(403);
		expect(await messages(staff.mod)).toEqual([]);
		await ServerConsoleAccessModel.updateOne({}, { $set: { mods: "send" } });
		expect((await send(staff.mod)).status).toBe(201);
	});

	test("staff limited to some servers reach and see only those", async () => {
		const limited = await makeUser("admin", "Limited");
		await RoleGrantModel.create({
			flags: "b",
			nickname: "Limited",
			servers: [first],
			steamId: limited.steamId,
		});
		expect((await send(limited, { servers: [second] })).status).toBe(403);
		expect((await send(limited)).status).toBe(201);
		expect((await queued()).map((row) => row.server)).toEqual([first]);
		await send(staff.admin);
		const seen = (await messages(limited)).flatMap((m) =>
			m.servers.map((s) => s.id)
		);
		expect(seen).toEqual([first, first]);
	});
});
