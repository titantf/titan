// A party ends up on one server, over HTTP (titantf/titan#2202): some of it is
// there already, seats are short, or a member has no page open. Real app, real
// MongoDB, live server state as the plugin sends it.
import { beforeEach, describe, expect, spyOn, test } from "bun:test";
import type { ChallengeState } from "@hype/contracts/challenge-now";
import { PARTY_AWAY_MS, type PartyState } from "@hype/contracts/party";
import type { ServerQueueState } from "@hype/contracts/server-queue";

import {
	call,
	makeUser,
	setupAppDatabase,
	type TestUser,
} from "../market/testing/posts-http";

const {
	ChallengeNowModel,
	GameServerModel,
	NotificationModel,
	PartyModel,
	ServerLiveModel,
	ServerQueueModel,
	mongoose,
} = await import("@hype/db");
const { clearCache } = await import("../../services/stats/cache");
const { setFlag } = await import("../../services/core/flags");
const { seedLive } = await import("../../services/servers/live-state/testing");

setupAppDatabase();

type ObjectId = InstanceType<typeof mongoose.Types.ObjectId>;

let leader: TestUser;
let friend: TestUser;
let other: TestUser;

beforeEach(async () => {
	clearCache();
	await Promise.all([
		ChallengeNowModel.deleteMany({}),
		GameServerModel.deleteMany({}),
		NotificationModel.deleteMany({}),
		PartyModel.deleteMany({}),
		ServerLiveModel.deleteMany({}),
		ServerQueueModel.deleteMany({}),
	]);
	[leader, friend, other] = (await Promise.all([
		makeUser(),
		makeUser(),
		makeUser(),
	])) as [TestUser, TestUser, TestUser];
});

const strangers = (count: number, from = 0) =>
	Array.from({ length: count }, (_, n) =>
		String(76_561_198_900_000_000n + BigInt(from + n))
	);

/** What a server says now: who is on it. */
async function live(
	id: ObjectId,
	steamIds: string[],
	mission = "",
	slots = 10
) {
	await seedLive(id, {
		hostname: "[SG] Dustbowl #1",
		map: mission ? "mvm_decoy" : "cp_dustbowl",
		mission,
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
	});
	clearCache();
}

let port = 30_015;
async function makeServer(steamIds: string[], mission = "") {
	port += 1;
	const { _id } = await GameServerModel.create({
		address: `203.0.113.14:${port}`,
		tags: mission ? ["mvm"] : [],
	});
	await live(_id, steamIds, mission);
	return _id;
}

async function ok(path: string, user: TestUser, body?: unknown) {
	const res = await call("POST", `/servers/party${path}`, { body, user });
	expect(res.status).toBe(200);
	return (await res.json()) as PartyState;
}

/** The leader's party with these players in it, all ready. Its code. */
async function together(...others: TestUser[]) {
	const { party } = await ok("", leader, {});
	for (const user of others) {
		// biome-ignore lint/performance/noAwaitInLoops: one after the other
		await ok("/join", user, { code: party?.code });
		await ok("/ready", user, { ready: true });
	}
	return party?.code;
}

async function queue(...ids: ObjectId[]) {
	const res = await call("POST", "/servers/queue", {
		body: { serverIds: ids.map(String), title: "Dustbowl" },
		user: leader,
	});
	expect(res.status).toBe(200);
}
const check = async (user: TestUser) =>
	(await (
		await call("POST", "/servers/queue/check", { user })
	).json()) as ServerQueueState;
const leave = (user: TestUser) =>
	call("POST", "/servers/queue/leave", { user });

const longAgo = () => new Date(Date.now() - PARTY_AWAY_MS - 1000);

/** Their page is closed for so long that they count as away. */
const away = async ({ steamId }: TestUser) =>
	await PartyModel.updateOne(
		{ "members.steamId": steamId },
		{ $set: { "members.$.seenAt": longAgo() } }
	);

/** The server that is kept for them. */
async function serverOf(user: TestUser) {
	const row = await ServerQueueModel.findOne({ steamId: user.steamId }).lean();
	return row?.serverId ? String(row.serverId) : null;
}

const DATA_DEMOLITION = {
	target: {
		kind: "mission",
		map: "mvm_decoy",
		mission: "mvm_decoy_advanced2",
	},
	title: "Data Demolition",
};

async function challenge(path: "" | "/check") {
	const res = await call("POST", `/servers/challenge${path}`, {
		...(path ? {} : { body: DATA_DEMOLITION }),
		user: leader,
	});
	expect(res.status).toBe(200);
	return ((await res.json()) as ChallengeState).state;
}

describe("the server fills up after some of the party arrived", () => {
	/** The leader is on the first server, which is full; the friend is not. */
	async function leftBehind() {
		const first = await makeServer(strangers(7));
		const second = await makeServer(strangers(6, 50));
		await together(friend);
		await queue(first, second);
		expect(await serverOf(friend)).toBe(String(first));
		await live(first, [leader.steamId, ...strangers(9)]);
		return first;
	}

	test("the rest wait for a seat there, not on another server", async () => {
		const first = await leftBehind();
		// The member asks before the leader's page or server does.
		expect(await check(friend)).toMatchObject({
			state: "waiting",
			waitingFor: "seat",
		});
		expect((await check(leader)).state).toBe("arrived");
		expect((await check(friend)).state).toBe("waiting");
		await live(first, [leader.steamId, ...strangers(8)]);
		expect((await check(friend)).state).toBe("matched");
		expect(await serverOf(friend)).toBe(String(first));
	});
});

describe("the leader plays there already", () => {
	test("with too few seats the whole party keeps waiting", async () => {
		const id = await makeServer([leader.steamId, ...strangers(8)]);
		await together(friend, other);
		await queue(id);
		expect((await check(leader)).state).toBe("waiting");
		expect(await ServerQueueModel.countDocuments({ matchId: null })).toBe(3);
		expect(await check(friend)).toMatchObject({
			mayLeave: true,
			state: "waiting",
		});
		await live(id, [leader.steamId, ...strangers(7)]);
		expect((await check(leader)).state).toBe("arrived");
		expect((await check(friend)).state).toBe("matched");
		expect((await check(other)).state).toBe("matched");
	});

	test("a member who does not want to wait leaves alone (#4941)", async () => {
		const id = await makeServer([leader.steamId, ...strangers(8)]);
		await together(friend, other);
		await queue(id);
		expect((await leave(friend)).status).toBe(200);
		expect((await check(friend)).state).toBe("idle");
		// The one free seat is enough now.
		expect((await check(other)).state).toBe("matched");
		expect(await serverOf(other)).toBe(String(id));
	});

	test("another server has room for all: the leader goes along", async () => {
		const first = await makeServer([leader.steamId, ...strangers(8)]);
		const second = await makeServer(strangers(6, 50));
		await together(friend, other);
		await queue(first, second);
		expect(await Promise.all([leader, friend, other].map(serverOf))).toEqual([
			String(second),
			String(second),
			String(second),
		]);
		expect((await check(leader)).state).toBe("matched");
	});

	test("a member who left pulls nobody to their server (#5030)", async () => {
		const first = await makeServer([leader.steamId, ...strangers(9)]);
		const second = await makeServer(strangers(10, 50));
		await together(friend, other);
		await queue(first, second);
		expect((await leave(friend)).status).toBe(200);
		await live(second, [friend.steamId, ...strangers(9, 50)]);
		expect(await check(other)).toMatchObject({
			state: "waiting",
			waitingFor: "seat",
		});
		await live(first, [leader.steamId, ...strangers(8)]);
		expect((await check(other)).state).toBe("matched");
		expect(await serverOf(other)).toBe(String(first));
	});

	test("Challenge now: the members wait for seats next to the leader", async () => {
		await setFlag("challengeNow", true, new mongoose.Types.ObjectId());
		const id = await makeServer([leader.steamId, ...strangers(8)], "advanced2");
		await together(friend, other);
		expect(await challenge("")).toBe("arrived");
		expect(await check(friend)).toMatchObject({
			state: "waiting",
			title: "Data Demolition",
			waitingFor: "seat",
		});
		await live(id, [leader.steamId, ...strangers(7)], "advanced2");
		expect((await check(friend)).state).toBe("matched");
		expect(await serverOf(other)).toBe(String(id));
	});

	test("Challenge now: nobody waits for a server that never has room for all", async () => {
		await setFlag("challengeNow", true, new mongoose.Types.ObjectId());
		const on = [leader.steamId, ...strangers(1)];
		const id = await makeServer(on, "advanced2");
		await live(id, on, "advanced2", 2);
		await together(friend, other);
		expect(await challenge("")).toBe("arrived");
		expect(await ServerQueueModel.countDocuments()).toBe(0);
	});
});

test("a member plays on a full server: they go along to the next one (#4950)", async () => {
	const first = await makeServer([friend.steamId, ...strangers(9)]);
	const second = await makeServer(strangers(8, 50));
	await together(friend, other);
	await queue(first, second);
	// Their own server asks first: they still belong to the party that waits.
	expect((await check(friend)).state).toBe("waiting");
	expect((await check(leader)).state).toBe("waiting");
	await live(second, strangers(6, 50));
	expect((await check(leader)).state).toBe("matched");
	expect(await Promise.all([leader, friend, other].map(serverOf))).toEqual([
		String(second),
		String(second),
		String(second),
	]);
});

test("a member who never came sends nobody to an empty server (#4943)", async () => {
	const id = await makeServer(strangers(3));
	await together(friend);
	await queue(id);
	expect(await serverOf(friend)).toBe(String(id));
	// The leader played there; the friend never came. Now it is empty.
	await ServerQueueModel.deleteOne({ steamId: leader.steamId });
	await ServerQueueModel.updateOne(
		{ steamId: friend.steamId },
		{ $set: { reservedUntil: longAgo() } }
	);
	await away(friend);
	await live(id, []);
	await queue(id);
	expect((await check(leader)).state).toBe("waiting");
	expect(await serverOf(leader)).toBeNull();
});

test("Challenge now counts who joined and left since the press", async () => {
	await setFlag("challengeNow", true, new mongoose.Types.ObjectId());
	await makeServer(strangers(10), "advanced2");
	const code = await together(friend);
	const counted = async () => (await ChallengeNowModel.findOne().lean())?.party;
	expect(await challenge("")).toBe("waiting");
	expect(await counted()).toBe(2);
	await ok("/join", other, { code });
	await challenge("/check");
	expect(await counted()).toBe(3);
	await ok("/leave", other);
	await ok("/leave", friend);
	await challenge("/check");
	expect(await counted()).toBe(1);
});

test("Challenge now: with one more member two seats are too few (#4952)", async () => {
	await setFlag("challengeNow", true, new mongoose.Types.ObjectId());
	const id = await makeServer(strangers(10), "advanced2");
	const code = await together(friend);
	expect(await challenge("")).toBe("waiting");
	await ok("/join", other, { code });
	await live(id, strangers(8), "advanced2");
	expect(await challenge("/check")).toBe("waiting");
	await live(id, strangers(7), "advanced2");
	expect(await challenge("/check")).toBe("ready");
	expect(await serverOf(friend)).toBe(String(id));
	expect(await serverOf(other)).toBe(String(id));
});

test("Challenge now: alone again, one seat is enough (#4952)", async () => {
	await setFlag("challengeNow", true, new mongoose.Types.ObjectId());
	const id = await makeServer(strangers(10), "advanced2");
	await together(friend);
	expect(await challenge("")).toBe("waiting");
	await live(id, strangers(9), "advanced2");
	expect(await challenge("/check")).toBe("waiting");
	await ok("/leave", friend);
	expect(await challenge("/check")).toBe("ready");
});

test("Challenge now pressed alone: friends who join later come along", async () => {
	await setFlag("challengeNow", true, new mongoose.Types.ObjectId());
	const id = await makeServer(strangers(10), "advanced2");
	expect(await challenge("")).toBe("waiting");
	await together(friend);
	await live(id, strangers(9), "advanced2");
	expect(await challenge("/check")).toBe("waiting");
	await live(id, strangers(8), "advanced2");
	expect(await challenge("/check")).toBe("ready");
	expect(await serverOf(friend)).toBe(String(id));
});

describe("the leader picks something else while the party waits", () => {
	const MISSION = "mission:mvm_decoy/mvm_decoy_advanced2";

	test("nobody waits in the queue for the old one", async () => {
		await makeServer([]);
		await makeServer(strangers(10), "advanced2");
		await together(friend);
		const res = await call("POST", "/servers/queue", {
			body: { target: "mode:dustbowl" },
			user: leader,
		});
		expect(res.status).toBe(200);
		expect((await check(friend)).state).toBe("waiting");
		// Who may join has nothing to do with it.
		await ok("/settings", leader, { joinMode: "invite" });
		expect(await ServerQueueModel.countDocuments()).toBe(2);
		await ok("/settings", leader, { target: MISSION });
		expect((await check(leader)).state).toBe("idle");
		expect((await check(friend)).state).toBe("idle");
	});

	test("Challenge now for the old one ends", async () => {
		await setFlag("challengeNow", true, new mongoose.Types.ObjectId());
		await makeServer([]);
		await makeServer(strangers(10), "advanced2");
		await together(friend);
		expect(await challenge("")).toBe("waiting");
		await ok("/settings", leader, { joinMode: "invite", target: MISSION });
		expect(await challenge("/check")).toBe("waiting");
		await ok("/settings", leader, { target: "mode:dustbowl" });
		expect(await challenge("/check")).toBe("idle");
	});
});

describe("a member with no page open (#4953)", () => {
	/** Three wait, the friend's page is closed, and now it can start. */
	async function closedPage() {
		const id = await makeServer(strangers(1));
		await together(friend, other);
		await queue(id);
		await away(friend);
		await live(id, strangers(2));
		return id;
	}

	test("is told that the server is ready, the others see it", async () => {
		const id = await closedPage();
		expect((await check(leader)).state).toBe("matched");
		expect(await serverOf(friend)).toBe(String(id));
		const told = await NotificationModel.find({
			type: "servers.challenge",
		}).lean();
		expect(told.map((one) => String(one.recipientId))).toEqual([friend.id]);
	});

	test("a notice that fails takes nobody's place away", async () => {
		const id = await closedPage();
		const create = spyOn(NotificationModel, "create").mockRejectedValue(
			new Error("no notice")
		);
		try {
			expect((await check(leader)).state).toBe("matched");
			expect(create).toHaveBeenCalled();
		} finally {
			create.mockRestore();
		}
		expect(await Promise.all([leader, friend, other].map(serverOf))).toEqual([
			String(id),
			String(id),
			String(id),
		]);
	});
});
