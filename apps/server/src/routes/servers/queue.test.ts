// The server queue over HTTP (#510): real app, real MongoDB, live server state
// as the plugin sends it.
import { beforeEach, describe, expect, test } from "bun:test";
import type { PartyState } from "@hype/contracts/party";
import type { ServerQueueState } from "@hype/contracts/server-queue";

import {
	call,
	codeOf,
	makeUser,
	setupAppDatabase,
	type TestUser,
} from "../market/testing/posts-http";

const {
	GameServerModel,
	PartyModel,
	ProfileModel,
	ServerLiveModel,
	ServerQueueModel,
	UserModel,
	mongoose,
} = await import("@hype/db");
const { clearCache } = await import("../../services/stats/cache");
const { seedLive } = await import("../../services/servers/live-state/testing");
const { checkQueue, QUEUE_RESERVE_MS } = await import(
	"../../services/servers/queue/service"
);

setupAppDatabase();

type ObjectId = InstanceType<typeof mongoose.Types.ObjectId>;

let users: TestUser[] = [];

beforeEach(async () => {
	clearCache();
	await Promise.all([
		GameServerModel.deleteMany({}),
		PartyModel.deleteMany({}),
		ServerLiveModel.deleteMany({}),
		ServerQueueModel.deleteMany({}),
	]);
	users = await Promise.all(Array.from({ length: 6 }, () => makeUser()));
});

const strangers = (count: number, from = 0) =>
	Array.from({ length: count }, (_, n) =>
		String(76_561_198_900_000_000n + BigInt(from + n))
	);

/** What the server says now: who is on it. */
async function live(
	id: ObjectId,
	steamIds: string[],
	slots = 24,
	more: { connecting?: number; reserved?: number } = {}
) {
	await seedLive(id, {
		hostname: "[SG] Dustbowl #1",
		map: "cp_dustbowl",
		playerList: steamIds.map((steamId, n) => ({
			class: 3,
			name: `P${n}`,
			score: 0,
			sessionTime: 60,
			steamId,
			team: 2,
		})),
		players: steamIds.length,
		slots,
		...more,
	});
	clearCache();
}

let port = 27_015;
async function makeServer(
	steamIds: string[] = [],
	slots = 24,
	more: { reserved?: number } = {}
) {
	port += 1;
	const { _id } = await GameServerModel.create({
		address: `203.0.113.10:${port}`,
	});
	await live(_id, steamIds, slots, more);
	return _id;
}

async function answer(res: Response): Promise<ServerQueueState> {
	expect(res.status).toBe(200);
	return (await res.json()) as ServerQueueState;
}

const join = async (user: TestUser, ...ids: ObjectId[]) =>
	answer(
		await call("POST", "/servers/queue", {
			body: { serverIds: ids.map(String), title: "Dustbowl" },
			user,
		})
	);
const check = async (user: TestUser) =>
	answer(await call("POST", "/servers/queue/check", { user }));
const read = async (user: TestUser) =>
	answer(await call("GET", "/servers/queue", { user }));
const leave = async (user: TestUser) =>
	expect((await call("POST", "/servers/queue/leave", { user })).status).toBe(
		200
	);

/** Several players join one after the other; the last answer. */
async function joinAll(list: TestUser[], id: ObjectId) {
	const [first, ...rest] = list;
	if (!first) {
		throw new Error("nobody to join");
	}
	let last = await join(first, id);
	for (const user of rest) {
		// biome-ignore lint/performance/noAwaitInLoops: the order in the queue is what is tested
		last = await join(user, id);
	}
	return last;
}

describe("joining", () => {
	test("needs a sign-in, a listed server and no ban", async () => {
		const id = await makeServer();
		const body = { serverIds: [String(id)], title: "Dustbowl" };
		expect((await call("GET", "/servers/queue")).status).toBe(401);
		expect((await call("POST", "/servers/queue", { body })).status).toBe(401);

		const [user, banned] = users as [TestUser, TestUser];
		const unknown = await call("POST", "/servers/queue", {
			body: { ...body, serverIds: ["0123456789abcdef01234567"] },
			user,
		});
		expect(unknown.status).toBe(409);
		expect(await codeOf(unknown)).toBe("QUEUE_NO_SERVER");

		await UserModel.updateOne({ _id: banned.id }, { $set: { banned: true } });
		const refused = await call("POST", "/servers/queue", {
			body,
			user: banned,
		});
		expect(refused.status).toBe(403);
		expect(await ServerQueueModel.countDocuments()).toBe(0);
	});

	test("waits, counts down and survives a refresh", async () => {
		const id = await makeServer(strangers(2));
		const [one, two] = users as [TestUser, TestUser];
		expect((await read(one)).state).toBe("idle");
		expect(await join(one, id)).toMatchObject({
			match: null,
			needed: 2,
			state: "waiting",
			title: "Dustbowl",
			waitingFor: "players",
		});
		const { joinedAt } = await read(one);
		await join(two, id);
		expect(await read(one)).toMatchObject({
			joinedAt,
			needed: 1,
			state: "waiting",
		});
	});

	test("a party that needs a Titan+ seat is told, not kept waiting", async () => {
		const id = await makeServer([], 3, { reserved: 1 });
		const [leader, ...others] = users.slice(0, 3) as [TestUser, ...TestUser[]];
		const party = async (path: string, user: TestUser, body: unknown) => {
			const res = await call("POST", `/servers/party${path}`, { body, user });
			expect(res.status).toBe(200);
			return ((await res.json()) as PartyState).party;
		};
		const code = (await party("", leader, {}))?.code;
		for (const user of others) {
			// biome-ignore lint/performance/noAwaitInLoops: one after the other
			await party("/join", user, { code });
		}
		for (const user of others) {
			// biome-ignore lint/performance/noAwaitInLoops: one after the other
			await party("/ready", user, { ready: true });
		}
		const res = await call("POST", "/servers/queue", {
			body: { serverIds: [String(id)], title: "Dustbowl" },
			user: leader,
		});
		expect(res.status).toBe(409);
		expect(await codeOf(res)).toBe("PARTY_TOO_BIG");
		expect(await ServerQueueModel.countDocuments()).toBe(0);
	});
});

describe("connecting", () => {
	test("enough players: everybody gets the same server", async () => {
		const id = await makeServer(strangers(2));
		const [one, two, three] = users as [TestUser, TestUser, TestUser];
		const last = await joinAll([one, two, three], id);
		expect(last.state).toBe("matched");
		expect(last.match?.connectUrl).toStartWith("steam://connect/");
		const others = await Promise.all([check(one), check(two), read(three)]);
		expect(others.map((state) => state.match)).toEqual([
			last.match,
			last.match,
			last.match,
		]);
	});

	test("a game that is on takes one player at once", async () => {
		const id = await makeServer(strangers(8));
		expect((await join(users[0] as TestUser, id)).state).toBe("matched");
	});

	test("Not now frees the seat for the next player", async () => {
		const id = await makeServer(strangers(5), 6);
		const [one, two] = users as [TestUser, TestUser];
		expect((await join(one, id)).state).toBe("matched");
		expect(await join(two, id)).toMatchObject({
			state: "waiting",
			waitingFor: "seat",
		});
		await leave(one);
		expect((await read(one)).state).toBe("idle");
		expect((await check(two)).state).toBe("matched");
	});

	test("many checks at the same moment never give a seat twice", async () => {
		const id = await makeServer(strangers(5), 8);
		await Promise.all(users.map((user) => join(user, id)));
		await Promise.all(users.map((user) => check(user)));
		const states = await Promise.all(users.map((user) => read(user)));
		expect(states.filter((one) => one.state === "matched")).toHaveLength(3);
		expect(states.filter((one) => one.waitingFor === "seat")).toHaveLength(3);
	});

	test("matched players who load in do not fill the server twice", async () => {
		const id = await makeServer([], 10, { reserved: 1 });
		expect((await joinAll(users.slice(0, 5), id)).state).toBe("matched");
		await live(id, [], 10, { connecting: 5, reserved: 1 });
		expect((await join(users[5] as TestUser, id)).state).toBe("matched");
	});

	test("a closed page is not counted", async () => {
		const id = await makeServer(strangers(3));
		const [one, two] = users as [TestUser, TestUser];
		await join(one, id);
		await ServerQueueModel.updateOne(
			{ steamId: one.steamId },
			{ $set: { seenAt: new Date(Date.now() - 120_000) } }
		);
		expect(await join(two, id)).toMatchObject({ needed: 1, state: "waiting" });
		// They open the site again: that completes the game.
		expect((await check(one)).state).toBe("matched");
	});
});

describe("after the match", () => {
	test("on the server: the queue is done", async () => {
		const id = await makeServer(strangers(5));
		const [one] = users as [TestUser];
		await join(one, id);
		await live(id, [...strangers(5), one.steamId]);
		expect((await check(one)).state).toBe("arrived");
		expect((await check(one)).state).toBe("idle");
	});

	test("too late: the place is given back", async () => {
		const id = await makeServer(strangers(5));
		const [one] = users as [TestUser];
		await join(one, id);
		const late = await checkQueue(
			{ steamId: one.steamId, userId: new mongoose.Types.ObjectId(one.id) },
			new Date(Date.now() + QUEUE_RESERVE_MS + 1000)
		);
		expect(late.state).toBe("expired");
		expect(await ServerQueueModel.countDocuments()).toBe(0);
	});

	test("the server filled up or went down: back at the old place", async () => {
		const id = await makeServer(strangers(5), 6);
		const [one] = users as [TestUser];
		const { joinedAt } = await join(one, id);
		await live(id, strangers(6), 6);
		expect(await check(one)).toMatchObject({
			joinedAt,
			state: "waiting",
			waitingFor: "seat",
		});
		await ServerLiveModel.deleteMany({});
		clearCache();
		expect(await check(one)).toMatchObject({
			joinedAt,
			state: "waiting",
			waitingFor: "server",
		});
	});

	test("only Titan+ seats left: back at the old place, members go on", async () => {
		const kept = { reserved: 1 };
		const id = await makeServer(strangers(7), 10, kept);
		const [one, member] = users as [TestUser, TestUser];
		await ProfileModel.updateOne(
			{ userId: member.id },
			{ $set: { plusUntil: new Date(Date.now() + 86_400_000) } }
		);
		const { joinedAt } = await join(one, id);
		expect((await join(member, id)).state).toBe("matched");
		await live(id, strangers(9), 10, kept);
		expect(await check(one)).toMatchObject({
			joinedAt,
			state: "waiting",
			waitingFor: "seat",
		});
		expect((await check(member)).state).toBe("matched");
	});

	test("another server of the playlist takes over", async () => {
		const first = await makeServer(strangers(9));
		const second = await makeServer(strangers(6, 50));
		const [one] = users as [TestUser];
		const { match } = await join(one, first, second);
		await ServerLiveModel.deleteOne({ serverId: first });
		clearCache();
		const next = await check(one);
		expect(next.state).toBe("matched");
		expect(next.match?.id).not.toBe(match?.id);
		expect(next.match?.connectUrl).not.toBe(match?.connectUrl);
	});
});
