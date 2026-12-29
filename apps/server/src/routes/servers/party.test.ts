// Parties over HTTP (titantf/titan#2202): real app, real MongoDB, live server
// state as the plugin sends it. The rules alone: services/servers/party/rules.test.ts.
import { beforeEach, describe, expect, spyOn, test } from "bun:test";
import type { ChallengeState } from "@hype/contracts/challenge-now";
import {
	type OpenParties,
	PARTY_AWAY_MS,
	PARTY_GONE_MS,
	type PartyPreview,
	type PartyState,
} from "@hype/contracts/party";
import type { ServerQueueState } from "@hype/contracts/server-queue";

import {
	call,
	codeOf,
	makeUser,
	setupAppDatabase,
	type TestUser,
} from "../market/testing/posts-http";

const {
	ActivityModel,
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
		ActivityModel.deleteMany({}),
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

const post = (path: string, user: TestUser, body?: unknown) =>
	call("POST", `/servers/party${path}`, { body, user });

async function answer(res: Response): Promise<PartyState> {
	expect(res.status).toBe(200);
	return (await res.json()) as PartyState;
}

const ok = async (path: string, user: TestUser, body?: unknown) =>
	await answer(await post(path, user, body));

async function refuses(res: Response, status: number, code: string) {
	expect(res.status).toBe(status);
	expect(await codeOf(res)).toBe(code);
}

const read = async (user: TestUser) =>
	await answer(await call("GET", "/servers/party", { user }));

const start = async (settings: Record<string, unknown> = {}) => {
	const { party } = await ok("", leader, settings);
	if (!party) {
		throw new Error("no party");
	}
	return party;
};

/** The leader's party with these players in it. */
async function together(...others: TestUser[]) {
	const { code, id } = await start();
	for (const user of others) {
		// biome-ignore lint/performance/noAwaitInLoops: the order they join in counts
		await ok("/join", user, { code });
	}
	return { code, id };
}

const names = ({ party }: PartyState) =>
	party?.members.map((member) => member.steamId);

const silent = (user: TestUser, ms: number) =>
	PartyModel.updateOne(
		{ "members.steamId": user.steamId },
		{ $set: { "members.$.seenAt": new Date(Date.now() - ms) } }
	);

const strangers = (count: number) =>
	Array.from({ length: count }, (_, n) =>
		String(76_561_198_900_000_000n + BigInt(n))
	);

let port = 29_015;
async function makeServer(steamIds: string[], mission = "") {
	port += 1;
	const { _id } = await GameServerModel.create({
		address: `203.0.113.12:${port}`,
		tags: mission ? ["mvm"] : [],
	});
	await seedLive(_id, {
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
		slots: 10,
	});
	clearCache();
	return _id;
}

const queue = (user: TestUser, id: ObjectId) =>
	call("POST", "/servers/queue", {
		body: { serverIds: [String(id)], title: "Dustbowl" },
		user,
	});
const queueOf = async (user: TestUser) =>
	(await (
		await call("GET", "/servers/queue", { user })
	).json()) as ServerQueueState;

describe("starting and joining", () => {
	test("needs a sign-in; pressing twice makes one party", async () => {
		expect((await call("GET", "/servers/party")).status).toBe(401);
		expect(await read(leader)).toEqual({ invites: [], party: null });
		await Promise.all([post("", leader, {}), post("", leader, {})]);
		expect(await PartyModel.countDocuments()).toBe(1);
		expect((await read(leader)).party).toMatchObject({
			joinMode: "open",
			leading: true,
			members: [{ leader: true, ready: true, steamId: leader.steamId }],
		});
	});

	test("by link, without being friends, the same on every device", async () => {
		const { code } = await start({ joinMode: "invite" });
		const preview = await call("GET", `/servers/party/link/${code}`);
		expect(((await preview.json()) as PartyPreview).party).toMatchObject({
			count: 1,
		});
		const joined = await ok("/join", friend, { code: code.toLowerCase() });
		expect(names(joined)).toEqual([leader.steamId, friend.steamId]);
		expect(names(await read(leader))).toEqual(names(joined));
		// Joining again changes nothing.
		expect(names(await ok("/join", friend, { code }))).toEqual(names(joined));
	});

	test("invite only: the public list's id does not open it", async () => {
		const { id } = await start({ joinMode: "invite" });
		await refuses(
			await post("/join", friend, { id }),
			403,
			"PARTY_INVITE_ONLY"
		);
	});

	test("on request: the leader lets them in, or they take it back", async () => {
		const { id } = await start({ joinMode: "ask" });
		expect((await ok("/join", friend, { id })).party).toBeNull();
		await ok("/join", friend, { id });
		expect(
			await NotificationModel.countDocuments({ type: "party.request" })
		).toBe(1);
		const open = async () =>
			(await (
				await call("GET", "/servers/party/open", { user: friend })
			).json()) as OpenParties;
		expect((await open()).items).toMatchObject([{ asked: true, id }]);
		await ok("/requests/cancel", friend, { id });
		expect((await open()).items).toMatchObject([{ asked: false }]);

		await ok("/join", friend, { id });
		const body = { accept: true, steamId: friend.steamId };
		await refuses(await post("/requests", friend, body), 409, "PARTY_NONE");
		const { party } = await ok("/requests", leader, body);
		expect(party?.members).toHaveLength(2);
		expect(party?.requests).toHaveLength(0);
		expect((await read(friend)).party?.id).toBe(id);
	});

	test("one party per player: switching asks first", async () => {
		await together(friend);
		const { party } = await ok("", other, {});
		const body = { code: party?.code };
		await refuses(await post("/join", friend, body), 409, "PARTY_SWITCH");
		await ok("/join", friend, { ...body, leave: true });
		expect(names(await read(leader))).toEqual([leader.steamId]);
		// Alone in their own party: that one simply ends.
		await ok("/join", leader, body);
		expect(await PartyModel.countDocuments()).toBe(1);
	});

	test("many at once never get past the size", async () => {
		const { code } = await start();
		const users = await Promise.all(
			Array.from({ length: 13 }, () => makeUser())
		);
		const got = await Promise.all(
			users.map(async (user) => (await post("/join", user, { code })).status)
		);
		expect(got.filter((status) => status === 200)).toHaveLength(11);
		expect((await read(leader)).party?.members).toHaveLength(12);
	});
});

describe("invites", () => {
	test("one notice, shown on the site, joined or turned down", async () => {
		const body = { steamId: friend.steamId };
		await ok("/invites", leader, body);
		const { party } = await ok("/invites", leader, body);
		expect(party?.invited).toMatchObject([{ steamId: friend.steamId }]);
		expect(
			await NotificationModel.countDocuments({ type: "party.invite" })
		).toBe(1);
		const { invites } = await read(friend);
		expect(invites).toMatchObject([{ id: party?.id }]);
		expect(
			(await ok("/invites/decline", friend, { id: party?.id })).invites
		).toHaveLength(0);
		await ok("/settings", leader, { joinMode: "invite" });
		await ok("/invites", leader, body);
		expect(names(await ok("/join", friend, { id: party?.id }))).toHaveLength(2);
	});

	test("a block keeps two players apart", async () => {
		const { code, id } = await together(other);
		const blocked = await call("PUT", `/social/blocks/${friend.steamId}`, {
			body: { blocked: true },
			user: other,
		});
		expect(blocked.ok).toBe(true);
		await refuses(await post("/join", friend, { code }), 403, "PARTY_REFUSED");
		await refuses(await post("/join", friend, { id }), 403, "PARTY_REFUSED");
		expect(
			(await post("/invites", other, { steamId: friend.steamId })).status
		).toBe(403);
		const list = await call("GET", "/servers/party/open", { user: friend });
		expect(((await list.json()) as OpenParties).items).toHaveLength(0);
	});
});

describe("the leader", () => {
	test("only they change the party", async () => {
		const { code } = await together(friend);
		const body = { steamId: leader.steamId };
		for (const [path, sent] of [
			["/settings", { joinMode: "invite" }],
			["/remove", body],
			["/lead", body],
			["/code", undefined],
		] as const) {
			// biome-ignore lint/performance/noAwaitInLoops: one press after the other
			const res = await post(path, friend, sent);
			await refuses(res, 403, "PARTY_LEADER_ONLY");
		}
		expect((await read(leader)).party?.code).toBe(code);
	});

	test("removes somebody: their link is dead until invited again", async () => {
		const { code } = await together(friend);
		const { party } = await ok("/remove", leader, { steamId: friend.steamId });
		expect(party?.members).toHaveLength(1);
		expect((await read(friend)).party).toBeNull();
		await refuses(await post("/join", friend, { code }), 404, "PARTY_GONE");
		await refuses(
			await post("/join", friend, { id: party?.id }),
			403,
			"PARTY_REFUSED"
		);
	});

	test("hands over the lead, or leaves it to the next", async () => {
		await together(friend, other);
		await ok("/lead", leader, { steamId: other.steamId });
		expect((await read(other)).party?.leading).toBe(true);
		await ok("/leave", other);
		expect((await read(leader)).party?.leading).toBe(true);
		await ok("/leave", leader);
		await ok("/leave", friend);
		expect(await PartyModel.countDocuments()).toBe(0);
	});

	test("picks what they play: Ready starts over", async () => {
		await makeServer([]);
		await together(friend);
		await ok("/ready", friend, { ready: true });
		const { party } = await ok("/settings", leader, {
			target: "mode:dustbowl",
		});
		expect(party).toMatchObject({ target: "mode:dustbowl", title: "Dustbowl" });
		expect(party?.members.map((member) => member.ready)).toEqual([true, false]);
		await refuses(
			await post("/settings", leader, { target: "mode:nothing-here" }),
			409,
			"PARTY_TARGET"
		);
	});

	test("one feed post for a party others can join", async () => {
		await makeServer([]);
		await start({ joinMode: "invite", target: "mode:dustbowl" });
		const posts = () => ActivityModel.find({ type: "lfg.party" }).lean();
		expect(await posts()).toHaveLength(0);
		await ok("/settings", leader, { joinMode: "open" });
		await ok("/settings", leader, { joinMode: "ask" });
		expect(await posts()).toMatchObject([
			{
				payload: { players: 11, target: "mode:dustbowl", title: "Dustbowl" },
			},
		]);
	});

	test("silent for too long: out, and the next one leads", async () => {
		await together(friend);
		await silent(leader, PARTY_GONE_MS + 1000);
		const { party } = await ok("/check", friend);
		expect(party).toMatchObject({ leading: true });
		expect(party?.members).toHaveLength(1);
	});
});

describe("playing together", () => {
	test("a check reads the live servers twice, not six times (#4614)", async () => {
		const id = await makeServer([friend.steamId]);
		await together(friend);
		const reads = spyOn(ServerLiveModel, "find");
		try {
			const { party } = await ok("/check", leader);
			const on = party?.members.map((one) => one.playingOn?.id);
			expect(on).toEqual([undefined, String(id)]);
			expect(reads).toHaveBeenCalledTimes(2);
		} finally {
			reads.mockRestore();
		}
	});

	test("ready, queue, and everybody gets the same server", async () => {
		const id = await makeServer(strangers(3));
		await together(friend);
		await refuses(await queue(friend, id), 409, "PARTY_LEADER_PICKS");
		await refuses(await queue(leader, id), 409, "PARTY_NOT_READY");
		await ok("/ready", friend, { ready: true });
		expect((await queue(leader, id)).status).toBe(200);
		const [mine, theirs] = await Promise.all([
			queueOf(leader),
			queueOf(friend),
		]);
		expect(mine.state).toBe("matched");
		expect(theirs.match).toEqual(mine.match);
		// The next game asks for Ready again.
		const { party } = await read(leader);
		expect(party?.members.map((one) => one.ready)).toEqual([true, false]);
		expect(party?.play).toMatchObject({ kind: "queue" });
	});

	test("the target is enough to queue, and the party plays it", async () => {
		await makeServer([]);
		await together(friend);
		await ok("/ready", friend, { ready: true });
		const res = await call("POST", "/servers/queue", {
			body: { target: "mode:dustbowl" },
			user: leader,
		});
		expect(res.status).toBe(200);
		expect(await queueOf(friend)).toMatchObject({
			state: "waiting",
			title: "Dustbowl",
		});
		const { party } = await read(friend);
		expect(party).toMatchObject({ target: "mode:dustbowl", title: "Dustbowl" });
		expect(party?.map).toBe("cp_dustbowl");
	});

	test("the leader waits alone on the server: the party comes there", async () => {
		const id = await makeServer([leader.steamId]);
		await together(friend);
		await ok("/ready", friend, { ready: true });
		expect((await queue(leader, id)).status).toBe(200);
		expect((await queueOf(friend)).state).toBe("matched");
		expect((await queueOf(leader)).state).toBe("idle");
	});

	test("the queue follows the members", async () => {
		const id = await makeServer([]);
		const { code } = await together(friend);
		await ok("/ready", friend, { ready: true });
		await queue(leader, id);
		expect((await queueOf(friend)).state).toBe("waiting");
		await ok("/join", other, { code });
		expect((await queueOf(other)).state).toBe("waiting");
		await ok("/leave", other);
		expect((await queueOf(other)).state).toBe("idle");
		await refuses(
			await call("POST", "/servers/queue/leave", { user: friend }),
			409,
			"PARTY_LEADER_PICKS"
		);
		await call("POST", "/servers/queue/leave", { user: leader });
		expect((await queueOf(friend)).state).toBe("idle");
	});

	test("away players stay behind and hold nobody up", async () => {
		const id = await makeServer(strangers(6));
		await together(friend, other);
		await ok("/ready", friend, { ready: true });
		await silent(other, PARTY_AWAY_MS + 1000);
		expect((await queue(leader, id)).status).toBe(200);
		expect((await queueOf(friend)).state).toBe("matched");
		expect((await queueOf(other)).state).toBe("idle");
	});

	test("Challenge now takes the members who are there", async () => {
		await setFlag("challengeNow", true, new mongoose.Types.ObjectId());
		await makeServer(strangers(2), "advanced2");
		await together(friend);
		await ok("/ready", friend, { ready: true });
		const res = await call("POST", "/servers/challenge", {
			body: {
				target: {
					kind: "mission",
					map: "mvm_decoy",
					mission: "mvm_decoy_advanced2",
				},
				title: "Data Demolition",
			},
			user: leader,
		});
		expect(res.status).toBe(200);
		const { match, state } = (await res.json()) as ChallengeState;
		expect(state).toBe("ready");
		expect(await ChallengeNowModel.findOne().lean()).toMatchObject({
			party: 2,
		});
		const theirs = await queueOf(friend);
		expect(theirs.state).toBe("matched");
		expect(theirs.match?.connectUrl).toBe(match?.connectUrl ?? "missing");
		expect((await read(friend)).party?.play).toMatchObject({ kind: "queue" });
	});

	test("Challenge now brings the party to a leader who plays it already", async () => {
		await setFlag("challengeNow", true, new mongoose.Types.ObjectId());
		const id = await makeServer(
			[leader.steamId, other.steamId, ...strangers(2)],
			"advanced2"
		);
		await together(friend, other);
		await ok("/ready", friend, { ready: true });
		await ok("/ready", other, { ready: true });
		const res = await call("POST", "/servers/challenge", {
			body: {
				target: {
					kind: "mission",
					map: "mvm_decoy",
					mission: "mvm_decoy_advanced2",
				},
				title: "Data Demolition",
			},
			user: leader,
		});
		expect(res.status).toBe(200);
		expect(((await res.json()) as ChallengeState).state).toBe("arrived");
		expect(await ChallengeNowModel.countDocuments()).toBe(0);
		expect((await queueOf(friend)).state).toBe("matched");
		const rows = await ServerQueueModel.find().lean();
		expect(rows.map((row) => row.steamId)).toEqual([friend.steamId]);
		expect(String(rows[0]?.serverId)).toBe(String(id));
		expect(
			await NotificationModel.countDocuments({ type: "servers.challenge" })
		).toBe(1);
	});
});
