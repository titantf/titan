// Making a test server costs money, so one name is one machine: a slow create,
// a second press and a create without an answer end with one server, and a
// server that is somebody's is never taken over. Alchemy is a fake here.
import {
	afterAll,
	beforeAll,
	beforeEach,
	describe,
	expect,
	test,
} from "bun:test";
import { serve, sleep } from "bun";

import {
	buildApp,
	connect,
	db,
	disconnect,
	errorCode,
	freshData,
	logMessages,
	STAFF_STEAM,
} from "./maps-commands.testing";

const { createWait } = await import("../../../services/servers/test-servers");

const { IdempotencyRecordModel, TestServerModel } = db;
const admin = buildApp("admin");
const BASE = "/admin/test-servers";
const NAME = "Test hats";
const INPUT = { name: "hats", region: "malaysiawest" };
/** Longer than the server waits for the panel in the tests below. */
const NO_ANSWER_MS = 200;

interface FakeServer {
	complimentary: { inbound: string; region: string };
	gameId: string;
	id: string;
	name: string;
	status: string;
}
const fakeServer = (over: Partial<FakeServer> = {}): FakeServer => ({
	complimentary: { inbound: "closed", region: "malaysiawest" },
	gameId: "tf2",
	id: "0123456789abcdef01234567",
	name: NAME,
	status: "active",
	...over,
});

let servers: FakeServer[] = [];
let creates = 0;
let listFails = false;
/** Called with the server a create makes; the panel answers when it ends. */
let onCreate: (made: FakeServer) => Promise<void> = () => Promise.resolve();

const panel = serve({
	async fetch(req) {
		if (req.method === "GET") {
			return listFails
				? Response.json({ error: { code: "down" } }, { status: 503 })
				: Response.json({ servers });
		}
		creates += 1;
		const made = fakeServer({ id: String(creates).padStart(24, "0") });
		await onCreate(made);
		return Response.json({ checkoutUrl: null, server: made });
	},
	hostname: "127.0.0.1",
	port: 0,
});

const ENV_KEYS = ["ALCHEMY_API_URL", "ALCHEMY_TEST_API_KEY", "ALCHEMY_API_KEY"];
const oldEnv = new Map(ENV_KEYS.map((key) => [key, process.env[key]]));
const WAIT_MS = createWait.ms;

beforeAll(connect, 60_000);
beforeEach(async () => {
	await freshData();
	process.env.ALCHEMY_API_URL = `http://127.0.0.1:${panel.port}`;
	process.env.ALCHEMY_TEST_API_KEY = "fake-test-key-123";
	delete process.env.ALCHEMY_API_KEY;
	createWait.ms = WAIT_MS;
	servers = [];
	creates = 0;
	listFails = false;
	onCreate = () => Promise.resolve();
});
afterAll(async () => {
	createWait.ms = WAIT_MS;
	for (const [key, value] of oldEnv) {
		if (value === undefined) {
			delete process.env[key];
		} else {
			process.env[key] = value;
		}
	}
	panel.stop(true);
	await disconnect();
});

const press = (key: string = crypto.randomUUID()) =>
	admin.request(BASE, {
		body: JSON.stringify(INPUT),
		headers: { "content-type": "application/json", "idempotency-key": key },
		method: "POST",
	});
const setUp = async () =>
	(await TestServerModel.find({}).lean()).map((row) => row.serverId);

describe("one name is one machine", () => {
	test("a second press during a slow create makes no second server", async () => {
		const asked = Promise.withResolvers<void>();
		const answer = Promise.withResolvers<void>();
		onCreate = () => {
			asked.resolve();
			return answer.promise;
		};
		const key = crypto.randomUUID();
		const first = press(key);
		await asked.promise;
		// The key is held for longer than the panel may take for its answer.
		const record = await IdempotencyRecordModel.findOne({ key }).lean<{
			lockedUntil: Date;
		}>();
		expect(record?.lockedUntil.getTime()).toBeGreaterThan(Date.now() + WAIT_MS);
		const again = await press();
		expect(again.status).toBe(409);
		expect(await errorCode(again)).toBe("TEST_SERVER_NAME_TAKEN");
		answer.resolve();
		expect((await first).status).toBe(201);
		expect(creates).toBe(1);
		expect(await setUp()).toHaveLength(1);
	});

	test("a create without an answer uses the server that came anyway", async () => {
		createWait.ms = NO_ANSWER_MS / 4;
		onCreate = (created) => {
			// It is there at once, but the answer comes too late.
			servers.push(created);
			return sleep(NO_ANSWER_MS);
		};
		const made = await press();
		expect(made.status).toBe(201);
		const id = "1".padStart(24, "0");
		expect(await made.json()).toEqual({ id, ok: true });
		expect(creates).toBe(1);
		expect(await setUp()).toEqual([id]);
		expect(await logMessages()).toEqual([
			`"Staff <${STAFF_STEAM}><>" made test server ${NAME} in Kuala Lumpur, Malaysia`,
		]);
	});

	test("the press after a lost create finishes that server", async () => {
		servers = [fakeServer({ name: "test  Hats" })];
		const made = await press();
		expect(made.status).toBe(201);
		expect(creates).toBe(0);
		expect(await setUp()).toEqual([fakeServer().id]);
		expect((await logMessages()).join()).toContain("already there");
	});
});

describe("nothing is made or taken over", () => {
	test("when the name is a server's with a setup, or no test server's", async () => {
		servers = [fakeServer()];
		await TestServerModel.create({
			name: NAME,
			requestedAt: new Date(),
			serverId: fakeServer().id,
			state: "ready",
		});
		expect(await errorCode(await press())).toBe("TEST_SERVER_NAME_TAKEN");
		await TestServerModel.deleteMany({});
		for (const over of [
			{ complimentary: { inbound: "open", region: "eastus" } },
			{ status: "deleting" },
		]) {
			servers = [fakeServer(over)];
			// biome-ignore lint/performance/noAwaitInLoops: one fake server at a time
			expect(await errorCode(await press())).toBe("TEST_SERVER_NAME_TAKEN");
		}
		expect(creates).toBe(0);
		expect(await setUp()).toEqual([]);
	});

	test("when the list of servers cannot be read", async () => {
		listFails = true;
		const res = await press();
		expect(res.status).toBe(502);
		expect(creates).toBe(0);
	});
});
