// Stop, restart, kill and the restore of a backup all take the game down
// (#3975, #3976): each asks first who plays, and a number of players that is
// not known counts as "somebody may play". The panel is a fake on this machine.
import {
	afterAll,
	beforeAll,
	beforeEach,
	describe,
	expect,
	test,
} from "bun:test";
import type { PowerState } from "@hype/contracts/staff-server-hosts";
import { serve } from "bun";

import {
	buildApp,
	connect,
	db,
	disconnect,
	errorCode,
	freshData,
	logMessages,
	send,
} from "./maps-commands.testing";

const { GameServerModel } = db;
const root = buildApp("root");

/** Every change the panel was asked for. */
const changes: string[] = [];
/** Null: the panel cannot say how many play. */
let players: number | null = 0;
let state: PowerState = "running";

const panel = serve({
	fetch(req) {
		const path = new URL(req.url).pathname.replace("/api/servers/test", "");
		if (req.method !== "GET") {
			changes.push(path);
			return Response.json({ ok: true });
		}
		return Response.json({
			state,
			stats: {
				cpuPercent: 12,
				diskTotalBytes: 1000,
				diskUsedBytes: 400,
				memoryBytes: 300,
				memoryLimitBytes: 900,
				players: players === null ? null : { max: 24, online: players },
				uptimeSeconds: 60,
			},
		});
	},
	hostname: "127.0.0.1",
	port: 0,
});

const ENV_KEYS = ["URL", "TOKEN", "SERVER", "WRITES"].map(
	(part) => `TITAN_HOSTAGENT_TEST_${part}`
);
let base = "";

beforeAll(connect, 60_000);
beforeEach(async () => {
	await freshData();
	const server = await GameServerModel.create({
		address: "10.0.0.5:27015",
		region: "SEA",
	});
	const id = String(server._id);
	base = `/admin/hosts/${id}`;
	process.env.TITAN_HOSTAGENT_TEST_URL = `http://127.0.0.1:${panel.port}`;
	process.env.TITAN_HOSTAGENT_TEST_TOKEN = "fake-panel-token-123";
	process.env.TITAN_HOSTAGENT_TEST_SERVER = id;
	process.env.TITAN_HOSTAGENT_TEST_WRITES = "on";
	changes.length = 0;
	players = 0;
	state = "running";
});
afterAll(async () => {
	for (const key of ENV_KEYS) {
		delete process.env[key];
	}
	panel.stop(true);
	await disconnect();
});

const FORCED = { force: true, reason: "Plugin update" };
const stop = (body: object = {}) =>
	send(root, "POST", `${base}/power`, { action: "stop", ...body });
const restore = (body: object = {}) =>
	send(root, "POST", `${base}/backups/b1/restore`, body);

/** The code and the words of a refusal. */
async function refusal(res: Response) {
	const message = JSON.stringify(await res.clone().json());
	return { code: await errorCode(res), message, status: res.status };
}

describe("the number of players is not known", () => {
	test("a stop and a restore say so and need a reason", async () => {
		players = null;
		for (const act of [stop, restore]) {
			// biome-ignore lint/performance/noAwaitInLoops: one request at a time keeps failures readable
			const refused = await refusal(await act());
			expect(refused.status).toBe(409);
			expect(refused.code).toBe("PLAYERS_ONLINE");
			expect(refused.message).toContain("unknown");
			expect(refused.message).toContain("Give a reason");
		}
		expect(changes).toEqual([]);
		expect((await stop(FORCED)).status).toBe(200);
		expect((await restore(FORCED)).status).toBe(200);
		expect(changes).toEqual(["/power", "/backups/b1/restore"]);
	});

	test("nobody can play on a server that is stopped", async () => {
		players = null;
		state = "stopped";
		expect((await restore()).status).toBe(200);
		expect(changes).toEqual(["/backups/b1/restore"]);
	});
});

describe("restoring a backup", () => {
	test("is refused while people play, and logs the reason when forced", async () => {
		players = 2;
		const refused = await refusal(await restore());
		expect(refused.status).toBe(409);
		expect(refused.code).toBe("PLAYERS_ONLINE");
		expect(refused.message).toContain("2 players are on");
		// A reason that is too short is no reason.
		expect((await restore({ force: true, reason: "no" })).status).toBe(409);
		expect(changes).toEqual([]);
		expect((await restore(FORCED)).status).toBe(200);
		expect(changes).toEqual(["/backups/b1/restore"]);
		const log = await logMessages();
		expect(
			log.some(
				(m) =>
					m.includes("restored backup b1") &&
					m.includes("reason: Plugin update")
			)
		).toBe(true);
	});

	test("needs no reason on an empty server, as a stop", async () => {
		expect((await restore()).status).toBe(200);
		expect((await stop()).status).toBe(200);
	});
});
