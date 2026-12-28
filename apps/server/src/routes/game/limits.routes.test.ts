// The limits of one game server fit a full one: 100 players at a round end.
import { beforeEach, expect, test } from "bun:test";

const { clearGameDb, setupGameTests } = await import(
	"../../services/game/testing/setup"
);
const { createSimServer } = await import("../../services/game/testing/sim");

const app = await setupGameTests();
const { memoryRateLimits } = await import("../../lib/http");

const PLAYER = "76561198000000411";
const MINUTE = 60_000;

beforeEach(async () => {
	await clearGameDb();
	memoryRateLimits.clear();
});

test("a server that sends a batch for every action of its players is not refused", async () => {
	const sim = await createSimServer(app);
	// Five a second for a minute.
	memoryRateLimits.hit(
		`game.batch:gs:${sim.serverId}`,
		MINUTE,
		Date.now(),
		300
	);
	sim.connect(PLAYER);
	const { responses } = await sim.flush();
	expect(responses.map((response) => response.status)).toEqual([200]);
});

test("a server that sends without end is still stopped", async () => {
	const sim = await createSimServer(app);
	memoryRateLimits.hit(
		`game.batch:gs:${sim.serverId}`,
		MINUTE,
		Date.now(),
		600
	);
	const res = await sim.request("POST", "/events:batch", {});
	expect(res.status).toBe(429);
	expect(Number(res.headers.get("retry-after"))).toBeGreaterThan(0);
});

test("the sign-in link of the in-game page does not share the limit of other reads", async () => {
	const sim = await createSimServer(app);
	sim.connect(PLAYER);
	await sim.flush();
	memoryRateLimits.hit(
		`game.other:gs:${sim.serverId}`,
		MINUTE,
		Date.now(),
		300
	);
	expect((await sim.request("GET", "/news")).status).toBe(429);
	const link = await sim.request("GET", `/players/${PLAYER}/motd-link`);
	expect(link.status).toBe(200);
});
