// The live console (titantf/titan#1748): who may read it and send to it, which
// commands are refused or ask first, the staff log, and the Discord webhook,
// whose address never comes back.
import { beforeEach, describe, expect, test } from "bun:test";
import type {
	ConsoleFeed,
	ConsoleServerList,
} from "@hype/contracts/server-console";
import {
	GameServerModel,
	RateLimitModel,
	RconCommandModel,
	RoleGrantModel,
	ServerConsoleAccessModel,
	ServerConsoleBatchModel,
	ServerConsoleModel,
	ServerLogModel,
} from "@hype/db";

import type { SessionUser } from "../../../testing/session-users";
import { errorCode } from "../../../testing/test-client";
import { loadParityAdminSuite } from "../../admin/parity-admin.fixtures";

const { call, makeUser, staff, webhook } = await loadParityAdminSuite();
const { ackRconCommand, claimRconCommands } = await import(
	"../../../services/servers/game"
);
const { recordConsoleBatch } = await import(
	"../../../services/servers/console/store"
);
const { flushConsoleWebhook } = await import(
	"../../../services/servers/console/webhook"
);

const BASE = "/api/servers/admin/console";
const HOOK = "https://discord.com/api/webhooks/77/console-secret";

let serverId = "";
let otherId = "";

async function server(serial: number): Promise<string> {
	const doc = await GameServerModel.create({
		address: `10.8.2.${serial}:27015`,
		legacyId: 950 + serial,
		trust: "official",
	});
	return String(doc._id);
}

const list = (user: SessionUser) => call("GET", `${BASE}/servers`, { user });
const lines = (user: SessionUser, ids = serverId) =>
	call("GET", `${BASE}/lines?servers=${ids}`, { user });
const send = (user: SessionUser, command: string, confirmed = false) =>
	call("POST", `${BASE}/command`, {
		body: { command, confirmed, serverId },
		user,
	});
const setHook = (body: unknown, user = staff.admin) =>
	call("PUT", `${BASE}/${serverId}/webhook`, { body, user });
const allowMods = (mods: string) =>
	call("PUT", `${BASE}/access`, { body: { mods }, user: staff.root });
const feed = async (...texts: string[]) =>
	await recordConsoleBatch(serverId, {
		batchId: crypto.randomUUID(),
		dropped: 0,
		lines: texts.map((s) => ({ s, t: Date.now() })),
	});
const textsOf = async (res: Response) =>
	((await res.json()) as ConsoleFeed).servers[0]?.lines.map((l) => l.text);
const queued = async () =>
	(await RconCommandModel.find().lean()).map((row) => row.command);
const failures = async () =>
	(await ServerConsoleModel.findOne({ serverId }).lean())?.webhookFailures;
const logged = async () =>
	(await ServerLogModel.find().sort({ _id: 1 }).lean())
		.map((row) => row.message)
		.join("\n");

beforeEach(async () => {
	await Promise.all([
		GameServerModel.deleteMany({}),
		RateLimitModel.deleteMany({}),
		RconCommandModel.deleteMany({}),
		RoleGrantModel.deleteMany({}),
		ServerConsoleAccessModel.deleteMany({}),
		ServerConsoleBatchModel.deleteMany({}),
		ServerConsoleModel.deleteMany({}),
		ServerLogModel.deleteMany({}),
	]);
	serverId = await server(1);
	otherId = await server(2);
});

describe("who may use it", () => {
	test("players are refused everywhere", async () => {
		const player = await makeUser("user");
		const answers = await Promise.all([
			list(player),
			lines(player),
			call("GET", `${BASE}/history?server=${serverId}`, { user: player }),
			send(player, "status"),
			setHook({ address: HOOK }, player),
			setHook({ address: null }, player),
			call("PUT", `${BASE}/access`, { body: { mods: "send" }, user: player }),
		]);
		expect(answers.map((res) => res.status)).toEqual(answers.map(() => 403));
		expect(await queued()).toEqual([]);
		expect(webhook.posted).toEqual([]);
		expect(await ServerConsoleModel.findOne({ webhookSet: true })).toBeNull();
		expect(await ServerConsoleAccessModel.findOne()).toBeNull();
	});

	test("a refused player learns nothing about the servers or their lines", async () => {
		await setHook({ address: HOOK });
		await feed("World starts");
		const player = await makeUser("user");
		const bodies = await Promise.all(
			[await list(player), await lines(player)].map((res) => res.text())
		);
		for (const body of bodies) {
			expect(body).not.toContain("World starts");
			expect(body).not.toContain("10.8.2.1");
			expect(body).not.toContain("webhook");
		}
	});

	test("somebody who is not signed in is refused", async () => {
		const answers = await Promise.all([
			call("GET", `${BASE}/servers`),
			call("GET", `${BASE}/lines?servers=${serverId}`),
			call("GET", `${BASE}/history?server=${serverId}`),
			call("POST", `${BASE}/command`, {
				body: { command: "status", serverId },
			}),
			call("PUT", `${BASE}/${serverId}/webhook`, { body: { address: HOOK } }),
		]);
		expect(answers.map((res) => res.status)).toEqual(answers.map(() => 401));
		expect(await queued()).toEqual([]);
	});

	test("moderators get what an owner allows", async () => {
		const refused = await lines(staff.mod);
		expect(refused.status).toBe(403);
		expect(await errorCode(refused)).toBe("CONSOLE_NOT_ALLOWED");

		expect((await allowMods("read")).status).toBe(200);
		expect((await lines(staff.mod)).status).toBe(200);
		expect((await send(staff.mod, "status")).status).toBe(403);

		await allowMods("send");
		expect((await send(staff.mod, "status")).status).toBe(201);
		const other = await send(staff.mod, "mp_timelimit 5");
		expect(other.status).toBe(403);
		expect(await errorCode(other)).toBe("COMMAND_NOT_ALLOWED");
		expect(await queued()).toEqual(["status"]);
		expect((await setHook({ address: HOOK }, staff.mod)).status).toBe(403);
	});

	test("only an owner changes that", async () => {
		const res = await call("PUT", `${BASE}/access`, {
			body: { mods: "send" },
			user: staff.admin,
		});
		expect(res.status).toBe(403);
	});

	test("staff limited to some servers see and reach only those", async () => {
		const limited = await makeUser("admin", "Limited");
		await RoleGrantModel.create({
			flags: "b",
			nickname: "Limited",
			servers: [serverId],
			steamId: limited.steamId,
		});
		const { servers } = (await (
			await list(limited)
		).json()) as ConsoleServerList;
		expect(servers.map((row) => row.id)).toEqual([serverId]);
		expect((await lines(limited)).status).toBe(200);
		expect((await lines(limited, `${serverId},${otherId}`)).status).toBe(403);
	});
});

describe("the names", () => {
	test("the registry's name comes first, as on the other staff pages", async () => {
		await GameServerModel.updateOne(
			{ _id: serverId },
			{ $set: { alias: "titan.tf HK 2 | MvM" } }
		);
		const { servers } = (await (
			await list(staff.root)
		).json()) as ConsoleServerList;
		const nameOf = (id: string) => servers.find((row) => row.id === id)?.name;
		expect(nameOf(serverId)).toBe("titan.tf HK 2 | MvM");
		expect(nameOf(otherId)).toBe("10.8.2.2:27015");
	});
});

describe("commands", () => {
	test("are queued, logged and shown with who sent them", async () => {
		const res = await send(staff.admin, "status");
		expect(res.status).toBe(201);
		expect(await queued()).toEqual(["status"]);
		expect(await logged()).toContain('ran console command "status"');
		const shown = (await (await lines(staff.admin)).json()) as ConsoleFeed;
		expect(shown.servers[0]?.lines[0]).toMatchObject({
			kind: "commands",
			text: "> status",
		});
		expect(shown.servers[0]?.lines[0]?.by).toBeString();
	});

	test("the server's answer follows, without secrets", async () => {
		await send(staff.admin, "status");
		const id = (await RconCommandModel.findOne().lean())?.serverId;
		if (!id) {
			throw new Error("nothing queued");
		}
		const [claimed] = await claimRconCommands(id);
		await ackRconCommand(
			id,
			claimed?.id ?? "",
			'map: cp_badlands\n"sv_password" = "hunter2"'
		);
		const texts = (await textsOf(await lines(staff.admin)))?.join("\n");
		expect(texts).toContain('Answer to "status"');
		expect(texts).toContain("map: cp_badlands");
		expect(texts).not.toContain("hunter2");
	});

	test.each([
		"quit",
		"say hi; quit",
		'sm_rcon "say hi; quit"',
		"rcon_password",
		"sv_password hunter2",
	])("%p is refused, also when confirmed", async (command) => {
		const res = await send(staff.root, command, true);
		expect(res.status).toBe(400);
		expect(await errorCode(res)).toBe("COMMAND_REFUSED");
		expect(await queued()).toEqual([]);
	});

	test("a map change asks first", async () => {
		const asked = await send(staff.admin, "changelevel cp_badlands");
		expect(asked.status).toBe(409);
		expect(await errorCode(asked)).toBe("CONFIRM_NEEDED");
		expect(await queued()).toEqual([]);
		const sent = await send(staff.admin, "changelevel cp_badlands", true);
		expect(sent.status).toBe(201);
	});
});

describe("the Discord webhook", () => {
	test("the address is stored sealed and never sent back", async () => {
		expect((await setHook({ address: HOOK, kinds: ["chat"] })).status).toBe(
			200
		);
		expect(webhook.posted[0]?.url).toBe(`${HOOK}?wait=true`);
		const body = await (await list(staff.root)).text();
		expect(body).not.toContain("console-secret");
		const stored = await ServerConsoleModel.findOne()
			.select("+webhookSealed")
			.lean();
		expect(stored?.webhookSealed).toBeTruthy();
		expect(JSON.stringify(stored)).not.toContain("console-secret");
		expect(await logged()).not.toContain("console-secret");
		expect(await logged()).toContain("console webhook of Server #951 (chat)");
		const { servers } = JSON.parse(body) as ConsoleServerList;
		expect(servers.find((row) => row.id === serverId)?.webhook).toEqual({
			failing: false,
			kinds: ["chat"],
			set: true,
		});
	});

	test("an address Discord refuses is not kept", async () => {
		webhook.status = 404;
		const res = await setHook({ address: HOOK });
		expect(await errorCode(res)).toBe("WEBHOOK_REFUSED");
		expect(await ServerConsoleModel.findOne({ webhookSet: true })).toBeNull();
		expect((await setHook({ address: "https://example.com/x" })).status).toBe(
			400
		);
	});

	test("says when Discord is away or the channel is full", async () => {
		const messageOf = async (status: number) => {
			webhook.status = status;
			return JSON.stringify(await (await setHook({ address: HOOK })).json());
		};
		expect(await messageOf(503)).toContain("Discord did not answer");
		expect(await messageOf(429)).toContain("too many messages");
		expect(await messageOf(401)).toContain("Copy the webhook URL again");
		expect(await ServerConsoleModel.findOne({ webhookSet: true })).toBeNull();
	});

	test("a server that does not exist gets none", async () => {
		const res = await call("PUT", `${BASE}/${"a".repeat(24)}/webhook`, {
			body: { address: HOOK },
			user: staff.admin,
		});
		expect(res.status).toBe(404);
		expect(webhook.posted).toEqual([]);
	});

	test("posts the chosen lines together, once", async () => {
		await setHook({ address: HOOK, kinds: ["chat"] });
		webhook.posted.length = 0;
		await feed(
			"World starts",
			'"A<2><[U:1:3]><Red>" say "one"',
			'"A<2><[U:1:3]><Red>" say "two"'
		);
		await flushConsoleWebhook(serverId);
		expect(webhook.posted).toHaveLength(1);
		const content = String(webhook.posted[0]?.body.content);
		expect(content).toContain('say "one"');
		expect(content).toContain('say "two"');
		expect(content).not.toContain("World starts");
		// Not again, and not before the gap is over.
		await feed('"A<2><[U:1:3]><Red>" say "three"');
		await flushConsoleWebhook(serverId);
		expect(webhook.posted).toHaveLength(1);
		await flushConsoleWebhook(serverId, new Date(Date.now() + 60_000));
		expect(webhook.posted).toHaveLength(2);
		expect(String(webhook.posted[1]?.body.content)).not.toContain('"two"');
	});

	test("no secret and no full player address goes to Discord", async () => {
		await setHook({ address: HOOK });
		webhook.posted.length = 0;
		await feed(
			'"A<2><[U:1:3]><>" connected, address "203.0.113.77:27005"',
			'"sv_password" = "hunter2"',
			"posting to https://discord.com/api/webhooks/88/other-secret"
		);
		await flushConsoleWebhook(serverId);
		const content = String(webhook.posted[0]?.body.content);
		expect(content).toContain("203.0.x.x");
		expect(content).not.toContain("203.0.113.77");
		expect(content).not.toContain("hunter2");
		expect(content).not.toContain("other-secret");
	});

	test("a failed post is tried again later", async () => {
		await setHook({ address: HOOK });
		await feed("World starts");
		webhook.posted.length = 0;
		webhook.status = 500;
		await flushConsoleWebhook(serverId);
		webhook.status = 204;
		await flushConsoleWebhook(serverId, new Date(Date.now() + 3_600_000));
		expect(String(webhook.posted.at(-1)?.body.content)).toContain(
			"World starts"
		);
	});

	test("a full channel is no fault: it waits as long as Discord asks", async () => {
		await setHook({ address: HOOK });
		await feed("World starts");
		webhook.posted.length = 0;
		webhook.status = 429;
		webhook.retryAfter = "90";
		const start = Date.now();
		await flushConsoleWebhook(serverId, new Date(start));
		expect(await failures()).toBe(0);
		webhook.status = 204;
		await flushConsoleWebhook(serverId, new Date(start + 80_000));
		expect(webhook.posted).toHaveLength(1);
		await flushConsoleWebhook(serverId, new Date(start + 91_000));
		expect(webhook.posted).toHaveLength(2);
	});

	test("a deleted webhook is shown at once", async () => {
		await setHook({ address: HOOK });
		await feed("World starts");
		webhook.status = 404;
		await flushConsoleWebhook(serverId);
		const { servers } = (await (
			await list(staff.admin)
		).json()) as ConsoleServerList;
		expect(servers.find((row) => row.id === serverId)?.webhook?.failing).toBe(
			true
		);
	});

	test("a message Discord can not take does not hold up the next", async () => {
		await setHook({ address: HOOK });
		await feed("World starts");
		webhook.status = 400;
		await flushConsoleWebhook(serverId);
		await feed("World ends");
		webhook.posted.length = 0;
		webhook.status = 204;
		await flushConsoleWebhook(serverId, new Date(Date.now() + 60_000));
		expect(webhook.posted).toHaveLength(1);
		const content = String(webhook.posted[0]?.body.content);
		expect(content).toContain("World ends");
		expect(content).not.toContain("World starts");
		expect(await failures()).toBe(0);
	});

	test("can be taken away", async () => {
		await setHook({ address: HOOK });
		expect((await setHook({ address: null })).status).toBe(200);
		webhook.posted.length = 0;
		await feed("World starts");
		await flushConsoleWebhook(serverId, new Date(Date.now() + 60_000));
		expect(webhook.posted).toEqual([]);
		expect(await errorCode(await setHook({ kinds: ["chat"] }))).toBe(
			"WEBHOOK_MISSING"
		);
	});
});
