// The long-poll reads of /api/game/v1 against the real app, the test database
// and its change stream: `POST /players:revs?wait&since` and `GET /rcon?wait`
// are answered by the commit that concerns the calling server, never hand a
// console command to two calls or to a call that is gone, and behave as
// before for a plugin that sends no `wait`.
import {
	afterAll,
	afterEach,
	beforeAll,
	describe,
	expect,
	test,
} from "bun:test";
import {
	GameServerModel,
	mongoose,
	ProfileModel,
	RconCommandModel,
	ServerBoostModel,
} from "@hype/db";
import {
	LONG_POLL,
	RconClaimResponseSchema,
	RevsResponseSchema,
} from "@hype/game-contract";

const { setupGameTests } = await import("../../services/game/testing/setup");
const { createSimServer } = await import("../../services/game/testing/sim");
type Sim = Awaited<ReturnType<typeof createSimServer>>;

const app = await setupGameTests();
const { beginDrain, resetDrain } = await import("../../lib/drain");
const { bumpRevs } = await import("../../services/game/core/revs");
const { wakeListenerCount } = await import(
	"../../services/game/long-poll/wake"
);
const { liveFeedState, startLive, stopLive } = await import(
	"../../services/live/runtime"
);
const { queueRconCommand, setGameVersion } = await import(
	"../../services/servers/game"
);
const { LONG_POLLS_PER_SERVER, openLongPolls } = await import("./auth");

const A = "76561198000004321";
const B = "76561198000004322";
const VERSION = {
	build: 7,
	buildName: "winter",
	commit: "a1baad9a",
	major: 2,
	minor: 4,
	required: false,
	revision: 1,
};

interface Answer<T> {
	body: T;
	ms: number;
	status: number;
}
type Revs = ReturnType<typeof RevsResponseSchema.parse>;
type Claim = ReturnType<typeof RconClaimResponseSchema.parse>;

const { sleep } = await import("../../services/live/test-helpers");

/** One call with the server's token; `ms` is how long the answer took. */
async function call<T>(
	sim: Sim,
	method: string,
	path: string,
	body?: unknown,
	signal?: AbortSignal
): Promise<Answer<T>> {
	const started = Date.now();
	const res = await app.request(`/api/game/v1${path}`, {
		body: body === undefined ? undefined : JSON.stringify(body),
		headers: {
			authorization: `Bearer ${sim.token}`,
			...(body === undefined ? {} : { "content-type": "application/json" }),
		},
		method,
		signal,
	});
	return {
		body: (await res.json()) as T,
		ms: Date.now() - started,
		status: res.status,
	};
}

const revsOf = (
	sim: Sim,
	query: string,
	steamIds: string[],
	signal?: AbortSignal
) => call<Revs>(sim, "POST", `/players:revs${query}`, { steamIds }, signal);
const rconOf = (sim: Sim, query = "", signal?: AbortSignal) =>
	call<Claim>(sim, "GET", `/rcon${query}`, undefined, signal);
const codeOf = (answer: Answer<unknown>) =>
	(answer.body as { error?: { code?: string } }).error?.code;

/** A server with player A in a session. */
async function serverWithPlayer(): Promise<Sim> {
	const sim = await createSimServer(app);
	sim.connect(A, "Alice");
	await sim.flush();
	return sim;
}

const nextRev = (() => {
	let inc = 0;
	return () => {
		inc += 1;
		// Ahead of the cluster time, so `$max` always raises the rev.
		return `${Math.floor(Date.now() / 1000) + 5}${String(inc).padStart(6, "0")}`;
	};
})();

beforeAll(async () => {
	await startLive();
	const deadline = Date.now() + 10_000;
	while (liveFeedState() !== "live" && Date.now() < deadline) {
		// biome-ignore lint/performance/noAwaitInLoops: wait for the change stream
		await sleep(50);
	}
	expect(liveFeedState()).toBe("live");
}, 120_000);

afterEach(() => {
	// Every answered call gave back its slot and its wake-up listener.
	expect(openLongPolls()).toBe(0);
	expect(wakeListenerCount()).toBe(0);
});

afterAll(async () => {
	await stopLive();
});

describe("POST /players:revs", () => {
	test("without wait it answers at once, as for a plugin that does not long-poll", async () => {
		const sim = await serverWithPlayer();
		const answer = await revsOf(sim, "", [A, B]);
		expect(answer.status).toBe(200);
		const body = RevsResponseSchema.parse(answer.body);
		expect(Object.keys(body.revs)).toEqual([A]);
		expect(body.wait).toBe(0);
		expect(body.cursor).toBeDefined();
		expect(body.version?.version).toBe("0.0.0.0");
		// The alias path is the same handler.
		const alias = await call<Revs>(sim, "POST", "/players/revs?wait=0", {
			steamIds: [A],
		});
		expect(alias.body.cursor).toBe(body.cursor as string);
	});

	test("a first call (no since) and an unknown cursor are answered at once", async () => {
		const sim = await serverWithPlayer();
		const first = await revsOf(sim, "?wait=20", [A]);
		expect(first.ms).toBeLessThan(2000);
		expect(first.body.wait).toBe(20);
		const unknown = await revsOf(sim, "?wait=20&since=from.another.process", [
			A,
		]);
		expect(unknown.status).toBe(200);
		expect(unknown.ms).toBeLessThan(2000);
		expect(unknown.body.cursor).toBe(first.body.cursor as string);
	});

	test("a held call is answered by a rev of a listed player on this server", async () => {
		const sim = await serverWithPlayer();
		const { cursor } = (await revsOf(sim, "", [A])).body;
		const held = revsOf(sim, `?wait=10&since=${cursor}`, [A]);
		await sleep(300);
		const rev = nextRev();
		await bumpRevs(A, ["wallet"], rev);
		const answer = await held;
		expect(answer.ms).toBeGreaterThanOrEqual(300);
		expect(answer.ms).toBeLessThan(3000);
		expect(answer.body.revs[A]?.wallet).toBe(rev);
		expect(answer.body.cursor).not.toBe(cursor as string);
		expect(answer.body.wait).toBe(10);
	});

	test("a rev of a player who is not on this server does not answer it", async () => {
		const sim = await serverWithPlayer();
		const { cursor } = (await revsOf(sim, "", [A, B])).body;
		const held = revsOf(sim, `?wait=1&since=${cursor}`, [A, B]);
		await sleep(100);
		await bumpRevs(B, ["wallet"], nextRev());
		const answer = await held;
		expect(answer.ms).toBeGreaterThanOrEqual(950);
		// The timeout answer: every listed rev, the same cursor, `wait`.
		expect(Object.keys(answer.body.revs)).toEqual([A]);
		expect(Object.keys(answer.body.revs[A] ?? {}).length).toBeGreaterThan(1);
		expect(answer.body.cursor).toBe(cursor as string);
		expect(answer.body.wait).toBe(1);
	});

	test("a new build answers a held call, also one that lists no player", async () => {
		const sim = await createSimServer(app);
		const { cursor } = (await revsOf(sim, "", [])).body;
		const held = revsOf(sim, `?wait=10&since=${cursor}`, []);
		await sleep(200);
		await setGameVersion({ ...VERSION, build: Math.floor(Date.now() / 1000) });
		const answer = await held;
		expect(answer.ms).toBeLessThan(3000);
		expect(answer.body.revs).toEqual({});
		expect(answer.body.cursor).not.toBe(cursor as string);
		expect(answer.body.version?.commit).toBe(VERSION.commit);
		expect(answer.body.version).not.toHaveProperty("updatedAt");
	});

	test("a boost placed on the server answers a held call (#6311)", async () => {
		const sim = await createSimServer(app);
		const before = (await revsOf(sim, "", [])).body;
		const userId = new mongoose.Types.ObjectId();
		await ProfileModel.create({
			name: "Booster",
			plusUntil: new Date(Date.now() + 86_400_000),
			steamId: "76561198000004399",
			userId,
		});
		const held = revsOf(sim, `?wait=10&since=${before.cursor}`, []);
		await sleep(200);
		const node = await GameServerModel.findOne({}).sort({ _id: -1 }).lean();
		await ServerBoostModel.create({
			placedAt: new Date(),
			serverId: node?._id,
			slot: 1,
			userId,
		});
		const answer = await held;
		expect(answer.ms).toBeLessThan(3000);
		expect(answer.body.boostRev).not.toBe(before.boostRev as string);
		expect(answer.body.cursor).not.toBe(before.cursor as string);
	});

	test("a bad wait or cursor is a 400", async () => {
		const sim = await createSimServer(app);
		for (const query of [
			`?wait=${LONG_POLL.maxWaitSeconds + 1}`,
			"?wait=-1",
			"?wait=1.5",
			"?wait=20&since=a%26b",
			`?since=${"a".repeat(LONG_POLL.maxCursorLength + 1)}`,
		]) {
			// biome-ignore lint/performance/noAwaitInLoops: one probe after another
			const answer = await revsOf(sim, query, []);
			expect([query, answer.status, codeOf(answer)]).toEqual([
				query,
				400,
				"VALIDATION_ERROR",
			]);
		}
	});

	test("one more open call than allowed is refused, and a call that is gone frees its place", async () => {
		const sim = await createSimServer(app);
		const { cursor } = (await revsOf(sim, "", [])).body;
		const gone = new AbortController();
		const open = Array.from({ length: LONG_POLLS_PER_SERVER }, () =>
			revsOf(sim, `?wait=10&since=${cursor}`, [], gone.signal)
		);
		await sleep(200);
		expect(openLongPolls()).toBe(LONG_POLLS_PER_SERVER);
		const refused = await revsOf(sim, `?wait=10&since=${cursor}`, []);
		expect([refused.status, codeOf(refused)]).toEqual([429, "RATE_LIMITED"]);
		// Another kind of long-poll of the same server has its own places.
		expect((await rconOf(sim, "?wait=0")).status).toBe(200);
		gone.abort();
		await Promise.all(open);
		expect(openLongPolls()).toBe(0);
		expect((await revsOf(sim, `?wait=0&since=${cursor}`, [])).status).toBe(200);
	});
});

describe("GET /rcon", () => {
	test("without wait it answers at once, as for a plugin that does not long-poll", async () => {
		const sim = await createSimServer(app);
		const answer = await rconOf(sim);
		expect(answer.status).toBe(200);
		expect(RconClaimResponseSchema.parse(answer.body)).toEqual({
			items: [],
			wait: 0,
		});
		expect(answer.ms).toBeLessThan(2000);
	});

	test("a queued command is answered at once and claimed", async () => {
		const sim = await createSimServer(app);
		const command = await queueRconCommand({
			command: "sm_say hello",
			serverId: sim.serverId,
		});
		const answer = await rconOf(sim, "?wait=20");
		expect(answer.ms).toBeLessThan(2000);
		expect(answer.body).toEqual({
			items: [{ command: "sm_say hello", id: String(command._id) }],
			wait: 20,
		});
		expect((await RconCommandModel.findById(command._id).lean())?.issued).toBe(
			true
		);
	});

	test("a command queued during the hold answers it", async () => {
		const sim = await createSimServer(app);
		const held = rconOf(sim, "?wait=10");
		await sleep(300);
		const command = await queueRconCommand({
			command: "status",
			serverId: sim.serverId,
		});
		const answer = await held;
		expect(answer.ms).toBeGreaterThanOrEqual(300);
		expect(answer.ms).toBeLessThan(3000);
		expect(answer.body.items.map((item) => item.id)).toEqual([
			String(command._id),
		]);
	});

	test("commands inserted in a transaction answer it when the transaction commits", async () => {
		const sim = await createSimServer(app);
		const held = rconOf(sim, "?wait=10");
		await sleep(200);
		const serverId = new mongoose.Types.ObjectId(sim.serverId);
		let answeredAt = 0;
		held.then(() => {
			answeredAt = Date.now();
		});
		let beforeCommit = 0;
		await mongoose.connection.transaction(async (session) => {
			await RconCommandModel.insertMany(
				[
					{ command: "sm_give 1", issuerJob: "website_job", serverId },
					{ command: "sm_give 2", issuerJob: "website_job", serverId },
				],
				{ session }
			);
			await sleep(400);
			expect(answeredAt).toBe(0);
			beforeCommit = Date.now();
		});
		const answer = await held;
		expect(answeredAt).toBeGreaterThanOrEqual(beforeCommit);
		expect(answer.ms).toBeLessThan(3000);
		expect(answer.body.items.map((item) => item.command).sort()).toEqual([
			"sm_give 1",
			"sm_give 2",
		]);
	});

	test("a command for another server does not answer it; the timeout answer is empty", async () => {
		const sim = await createSimServer(app);
		const other = await createSimServer(app);
		const held = rconOf(sim, "?wait=1");
		await sleep(100);
		const command = await queueRconCommand({
			command: "status",
			serverId: other.serverId,
		});
		const answer = await held;
		expect(answer.ms).toBeGreaterThanOrEqual(950);
		expect(answer.body).toEqual({ items: [], wait: 1 });
		expect((await RconCommandModel.findById(command._id).lean())?.issued).toBe(
			false
		);
	});

	test("two open calls of one server never get the same command", async () => {
		const sim = await createSimServer(app);
		const held = [rconOf(sim, "?wait=2"), rconOf(sim, "?wait=2")];
		await sleep(200);
		const command = await queueRconCommand({
			command: "sm_kick #1",
			serverId: sim.serverId,
		});
		const answers = await Promise.all(held);
		const ids = answers.flatMap((answer) =>
			answer.body.items.map((item) => item.id)
		);
		expect(ids).toEqual([String(command._id)]);
	});

	test("a call that is gone claims nothing: the command waits for the next call", async () => {
		const sim = await createSimServer(app);
		const gone = new AbortController();
		const held = rconOf(sim, "?wait=10", gone.signal);
		await sleep(200);
		gone.abort();
		expect((await held).body.items).toEqual([]);
		const command = await queueRconCommand({
			command: "sm_ban #2",
			serverId: sim.serverId,
		});
		await sleep(300);
		expect((await RconCommandModel.findById(command._id).lean())?.issued).toBe(
			false
		);
		// Also when it is already gone as the call arrives.
		const late = await rconOf(sim, "?wait=10", gone.signal);
		expect(late.body.items).toEqual([]);
		expect((await RconCommandModel.findById(command._id).lean())?.issued).toBe(
			false
		);
		const next = await rconOf(sim, "?wait=10");
		expect(next.body.items.map((item) => item.id)).toEqual([
			String(command._id),
		]);
	});

	test("more commands than one answer carries come oldest first, the rest with the next call", async () => {
		const sim = await createSimServer(app);
		const serverId = new mongoose.Types.ObjectId(sim.serverId);
		const total = LONG_POLL.maxRconCommands + 3;
		const started = Date.now() - 60_000;
		await RconCommandModel.insertMany(
			Array.from({ length: total }, (_, i) => ({
				command: `say ${i}`,
				createdAt: new Date(started + i * 1000),
				serverId,
			}))
		);
		const first = await rconOf(sim, "?wait=20");
		expect(first.body.items.map((item) => item.command)).toEqual(
			Array.from({ length: LONG_POLL.maxRconCommands }, (_, i) => `say ${i}`)
		);
		const rest = await rconOf(sim, "?wait=20");
		expect(rest.ms).toBeLessThan(2000);
		expect(rest.body.items.map((item) => item.command)).toEqual(
			Array.from(
				{ length: 3 },
				(_, i) => `say ${LONG_POLL.maxRconCommands + i}`
			)
		);
	});

	test("a bad wait is a 400", async () => {
		const sim = await createSimServer(app);
		const answer = await rconOf(sim, `?wait=${LONG_POLL.maxWaitSeconds + 1}`);
		expect([answer.status, codeOf(answer)]).toEqual([400, "VALIDATION_ERROR"]);
	});
});

describe("when the process shuts down", () => {
	afterEach(resetDrain);

	test("held calls answer at once with what they have, and a later call is not held", async () => {
		const sim = await serverWithPlayer();
		const { cursor } = (await revsOf(sim, "", [A])).body;
		const revs = revsOf(sim, `?wait=20&since=${cursor}`, [A]);
		const rcon = rconOf(sim, "?wait=20");
		await sleep(300);
		expect(beginDrain()).toBeGreaterThanOrEqual(2);
		const [revsAnswer, rconAnswer] = await Promise.all([revs, rcon]);
		expect(revsAnswer.status).toBe(200);
		expect(revsAnswer.ms).toBeLessThan(3000);
		expect(revsAnswer.body.cursor).toBe(cursor as string);
		expect(rconAnswer.status).toBe(200);
		expect(rconAnswer.ms).toBeLessThan(3000);
		expect(rconAnswer.body).toEqual({ items: [], wait: 20 });

		// A command queued now is not lost: a call that still reaches this
		// instance claims it, without being held.
		const command = await queueRconCommand({
			command: "status",
			serverId: sim.serverId,
		});
		const late = await rconOf(sim, "?wait=20");
		expect(late.ms).toBeLessThan(2000);
		expect(late.body.items.map((item) => item.id)).toEqual([
			String(command._id),
		]);
		const lateRevs = await revsOf(sim, `?wait=20&since=${cursor}`, [A]);
		expect(lateRevs.ms).toBeLessThan(2000);
	});
});
