// "Challenge now" over HTTP (#1894): real app, real MongoDB, live server state
// as the plugin sends it, and the plugin's answers to the command.
import { beforeEach, describe, expect, test } from "bun:test";
import type {
	ChallengeState,
	ChallengeTargets,
} from "@hype/contracts/challenge-now";

import {
	call,
	codeOf,
	makeUser,
	setupAppDatabase,
	type TestUser,
} from "../market/testing/posts-http";

const {
	ChallengeNowModel,
	EventModel,
	GameServerModel,
	MapPoolModel,
	MapPoolServerModel,
	RconCommandModel,
	ServerLiveModel,
	ServerQueueModel,
	UserModel,
	mongoose,
} = await import("@hype/db");
const { clearCache } = await import("../../services/stats/cache");
const { setFlag } = await import("../../services/core/flags");
const { ackRconCommand, claimRconCommands } = await import(
	"../../services/servers/game"
);
const { seedLive } = await import("../../services/servers/live-state/testing");
const { checkChallenge } = await import(
	"../../services/servers/challenge-now/service"
);
const { loadQueueServers } = await import("../../services/servers/queue/world");
const { RESERVE_MS } = await import(
	"../../services/servers/challenge-now/steps"
);

setupAppDatabase();

type ObjectId = InstanceType<typeof mongoose.Types.ObjectId>;

const MISSION = {
	kind: "mission",
	map: "mvm_decoy",
	mission: "mvm_decoy_advanced2",
} as const;
const COMMAND_RE =
	/^sm_challenge_load ([0-9a-f]{12}) \d{10} mvm_decoy mvm_decoy_advanced2$/;
const STRANGER = "76561198900000001";

let users: TestUser[] = [];
let poolId: ObjectId;

beforeEach(async () => {
	clearCache();
	await Promise.all([
		ChallengeNowModel.deleteMany({}),
		EventModel.deleteMany({}),
		GameServerModel.deleteMany({}),
		MapPoolModel.deleteMany({}),
		MapPoolServerModel.deleteMany({}),
		RconCommandModel.deleteMany({}),
		ServerLiveModel.deleteMany({}),
		ServerQueueModel.deleteMany({}),
	]);
	await setFlag("challengeNow", true, new mongoose.Types.ObjectId());
	const pool = await MapPoolModel.create({
		maps: [
			{ group: "", map: "mvm_coaltown" },
			{ group: "", map: "mvm_decoy" },
		],
		name: "MvM",
	});
	poolId = pool._id;
	users = await Promise.all([makeUser(), makeUser()]);
});

/** What the server says now. */
async function live(
	id: ObjectId,
	{
		connecting = 0,
		map = "mvm_coaltown",
		mission = "",
		steamIds = [] as string[],
	} = {}
) {
	await seedLive(id, {
		connecting,
		hostname: "MvM",
		map,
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
}
const LOADED = { map: "mvm_decoy", mission: "advanced2" };

let port = 28_015;
async function makeServer(steamIds: string[] = []) {
	port += 1;
	const { _id } = await GameServerModel.create({
		address: `203.0.113.10:${port}`,
		tags: ["mvm"],
	});
	await MapPoolServerModel.create({
		poolId,
		readPoolId: poolId,
		serverId: _id,
	});
	await live(_id, { steamIds });
	return _id;
}

async function answer(res: Response): Promise<ChallengeState> {
	expect(res.status).toBe(200);
	return (await res.json()) as ChallengeState;
}

const press = (
	user: TestUser | undefined,
	over: Record<string, unknown> = {}
) =>
	call("POST", "/servers/challenge", {
		body: { target: MISSION, title: "Disk Deletion", ...over },
		...(user ? { user } : {}),
	});
const start = async (user: TestUser, over: Record<string, unknown> = {}) =>
	answer(await press(user, over));
const check = async (user: TestUser) =>
	answer(await call("POST", "/servers/challenge/check", { user }));
const leave = (user: TestUser) =>
	call("POST", "/servers/challenge/leave", { user });
const read = async (user: TestUser) =>
	answer(await call("GET", "/servers/challenge", { user }));

/** The server takes its commands and answers each with `word`. */
async function gameAnswers(id: ObjectId, word: string) {
	const commands = await claimRconCommands(id);
	await Promise.all(
		commands.map(({ command, id: commandId }) =>
			ackRconCommand(
				id,
				commandId,
				`[challenge] ${COMMAND_RE.exec(command)?.[1]} ${word}\n`
			)
		)
	);
	return commands.map(({ command }) => command);
}

/** The ids of the servers that were told to change. */
const told = async () =>
	(await RconCommandModel.find({}).lean()).map((one) => String(one.serverId));

describe("asking", () => {
	test("needs a sign-in, no ban and a mission a server can run", async () => {
		await makeServer();
		const [user, banned] = users as [TestUser, TestUser];
		expect((await call("GET", "/servers/challenge")).status).toBe(401);
		expect((await press(undefined)).status).toBe(401);
		await UserModel.updateOne({ _id: banned.id }, { $set: { banned: true } });
		expect((await press(banned)).status).toBe(403);
		const unknown = await press(user, {
			target: { ...MISSION, mission: "mvm_decoy_nothing" },
		});
		expect(unknown.status).toBe(409);
		expect(await codeOf(unknown)).toBe("CHALLENGE_NO_SERVER");
		const command = await press(user, {
			target: { ...MISSION, map: "mvm_decoy;quit" },
		});
		expect(command.status).toBe(400);
		expect(await told()).toEqual([]);
	});

	test("the buttons know what can be asked for, and the switch", async () => {
		const id = await makeServer();
		const targets = async () => {
			clearCache();
			const res = await call("GET", "/servers/challenge/targets");
			expect(res.status).toBe(200);
			return (await res.json()) as ChallengeTargets;
		};
		const on = await targets();
		expect(on.missions.mvm_decoy).toContain(MISSION.mission);
		expect(on.places).toEqual([
			{ maps: ["mvm_coaltown", "mvm_decoy"], modes: ["MvM"] },
		]);
		expect(on.servers.map((one) => one.id)).toEqual([String(id)]);

		await setFlag("challengeNow", false, new mongoose.Types.ObjectId());
		expect(await targets()).toMatchObject({ on: false, places: [] });
		const off = await press(users[0]);
		expect(off.status).toBe(409);
		expect(await codeOf(off)).toBe("CHALLENGE_OFF");
	});
});

describe("from the press to the game", () => {
	test("an empty server changes, is kept, and the player arrives", async () => {
		const id = await makeServer();
		const [user] = users as [TestUser];
		expect(await start(user)).toMatchObject({
			match: null,
			state: "changing",
			title: "Disk Deletion",
		});
		const [command] = await gameAnswers(id, "changing");
		expect(command).toMatch(COMMAND_RE);
		expect((await check(user)).state).toBe("changing");
		// The map is up, the mission not yet.
		await live(id, { map: "mvm_decoy" });
		expect((await check(user)).state).toBe("changing");

		await live(id, LOADED);
		const ready = await check(user);
		expect(ready.state).toBe("ready");
		expect(ready.match?.connectUrl).toStartWith("steam://connect/");
		// A refresh, or a closed page, loses nothing.
		expect((await read(user)).match).toEqual(ready.match);

		await live(id, { ...LOADED, steamIds: [user.steamId] });
		expect((await check(user)).state).toBe("arrived");
		expect((await check(user)).state).toBe("idle");
		expect(await told()).toHaveLength(1);
	});

	test("the mission is on already: go there, nothing changes", async () => {
		await makeServer();
		const on = await makeServer();
		await live(on, { ...LOADED, steamIds: [STRANGER] });
		const state = await start(users[0] as TestUser);
		const server = await GameServerModel.findById(on).lean();
		expect(state.state).toBe("ready");
		expect(state.match?.connectUrl).toContain(server?.address ?? "missing");
		expect(await told()).toEqual([]);
	});

	test("the last seat: kept while they load in, given up when it is taken (#4040)", async () => {
		const id = await makeServer();
		const nine = Array.from({ length: 9 }, (_, n) =>
			String(BigInt(STRANGER) + BigInt(n))
		);
		await live(id, { ...LOADED, steamIds: nine });
		const [user] = users as [TestUser];
		const ready = await start(user);
		expect(ready.state).toBe("ready");
		await live(id, { ...LOADED, connecting: 1, steamIds: nine });
		expect(await check(user)).toEqual(ready);
		const ten = [...nine, String(BigInt(STRANGER) + 9n)];
		await live(id, { ...LOADED, steamIds: ten });
		expect((await check(user)).state).toBe("waiting");
	});

	test("pressed twice at once it is one request", async () => {
		await makeServer();
		await makeServer();
		const [user] = users as [TestUser];
		await Promise.all([press(user), press(user), press(user)]);
		await start(user);
		expect(await ChallengeNowModel.countDocuments()).toBe(1);
		expect(await told()).toHaveLength(1);
	});
});

describe("one server for one player", () => {
	test("two players at once never get the same server", async () => {
		await makeServer();
		await makeServer();
		const [one, two] = users as [TestUser, TestUser];
		await Promise.all([press(one), press(two)]);
		await Promise.all([check(one), check(two)]);
		const servers = await told();
		expect(servers).toHaveLength(2);
		expect(new Set(servers).size).toBe(2);
	});

	test("one server: the second waits in line and gets it next", async () => {
		const id = await makeServer();
		const [one, two] = users as [TestUser, TestUser];
		expect((await start(one)).state).toBe("changing");
		expect(await start(two)).toMatchObject({ line: 1, state: "waiting" });
		expect((await leave(one)).status).toBe(200);
		// The server had not taken the first command: it never runs.
		expect(await told()).toEqual([]);
		expect((await check(two)).state).toBe("changing");
		expect(await told()).toEqual([String(id)]);
	});

	test("no free server: in line, also after a refresh", async () => {
		const id = await makeServer([STRANGER]);
		const [one, two] = users as [TestUser, TestUser];
		expect(await start(one)).toMatchObject({ line: 1, state: "waiting" });
		expect(await start(two)).toMatchObject({ line: 2, state: "waiting" });
		expect(await read(two)).toMatchObject({ line: 2, state: "waiting" });
		expect(await told()).toEqual([]);
		await live(id);
		expect((await check(two)).state).toBe("waiting");
		expect((await check(one)).state).toBe("changing");
	});
});

describe("what is left alone", () => {
	test("a server with players, or one joining, is never told to change", async () => {
		await makeServer([STRANGER]);
		const joining = await makeServer();
		await live(joining, { connecting: 1 });
		expect((await start(users[0] as TestUser)).state).toBe("waiting");
		expect(await told()).toEqual([]);
	});

	test("somebody joins at the last moment: another server is picked", async () => {
		const ids = [await makeServer(), await makeServer()].map(String);
		const [user] = users as [TestUser];
		await start(user);
		const [picked = ""] = await told();
		await gameAnswers(new mongoose.Types.ObjectId(picked), "busy");
		await live(new mongoose.Types.ObjectId(picked), { steamIds: [STRANGER] });
		expect((await check(user)).state).toBe("changing");
		const [, next] = await told();
		expect(ids).toContain(next ?? "");
		expect(next).not.toBe(picked);
	});

	test("a server with an event or raid now or soon", async () => {
		const id = await makeServer();
		const server = await GameServerModel.findById(id).lean();
		const minutes = (n: number) => new Date(Date.now() + n * 60_000);
		const event = await EventModel.create({
			endAt: minutes(150),
			pending: false,
			serverIp: server?.address,
			startAt: minutes(30),
			title: "Raid",
		});
		const [user] = users as [TestUser];
		expect((await start(user)).state).toBe("waiting");
		expect(await told()).toEqual([]);
		await EventModel.updateOne(
			{ _id: event._id },
			{ $set: { startAt: minutes(120) } }
		);
		clearCache();
		expect((await check(user)).state).toBe("changing");
	});
});

describe("seats kept in the server queue and here (#4041)", () => {
	const queued = (serverId: ObjectId, steamId: string, ms = 60_000) =>
		ServerQueueModel.create({
			joinedAt: new Date(),
			matchId: "m",
			reservedUntil: new Date(Date.now() + ms),
			seenAt: new Date(),
			serverId,
			serverIds: [serverId],
			steamId,
			title: "Coaltown",
			userId: new mongoose.Types.ObjectId(),
		});

	test("a server the queue sent people to is not changed under them", async () => {
		const id = await makeServer();
		const place = await queued(id, STRANGER);
		const [user] = users as [TestUser];
		expect((await start(user)).state).toBe("waiting");
		expect(await told()).toEqual([]);
		// They never came.
		await ServerQueueModel.updateOne(
			{ _id: place._id },
			{ $set: { reservedUntil: new Date(Date.now() - 1000) } }
		);
		expect((await check(user)).state).toBe("changing");
	});

	test("the player's own place from the queue does not stand in the way", async () => {
		const id = await makeServer();
		const [user] = users as [TestUser];
		await queued(id, user.steamId);
		expect((await start(user)).state).toBe("changing");
	});

	test("the queue sees a kept server until the player is on it", async () => {
		const id = await makeServer();
		const [user] = users as [TestUser];
		const seen = async () =>
			(await loadQueueServers(new Date())).get(String(id));
		expect(await seen()).toMatchObject({ held: false, kept: 0 });
		expect((await start(user)).state).toBe("changing");
		expect(await seen()).toMatchObject({ held: true, kept: 1 });
		await live(id, { ...LOADED, steamIds: [user.steamId] });
		expect(await seen()).toMatchObject({ held: false, kept: 0 });
	});
});

describe("when it goes wrong", () => {
	test("a map that does not load: the next server, then the end", async () => {
		await makeServer();
		await makeServer();
		await makeServer();
		const [user] = users as [TestUser];
		await start(user);
		const states: string[] = [];
		for (let tries = 0; tries < 3; tries += 1) {
			// biome-ignore lint/performance/noAwaitInLoops: one server after the other is what is tested
			const last = (await told()).at(-1) ?? "";
			await gameAnswers(new mongoose.Types.ObjectId(last), "refused");
			states.push((await check(user)).state);
		}
		expect(states).toEqual(["changing", "changing", "failed"]);
		expect(new Set(await told()).size).toBe(3);
		expect((await read(user)).state).toBe("idle");
	});

	test("nobody joins: the server is free for the next player", async () => {
		const id = await makeServer();
		const [one, two] = users as [TestUser, TestUser];
		await live(id, LOADED);
		expect((await start(one)).state).toBe("ready");
		expect((await start(two)).state).toBe("waiting");
		const late = await checkChallenge(
			{ steamId: one.steamId, userId: new mongoose.Types.ObjectId(one.id) },
			new Date(Date.now() + RESERVE_MS + 1000)
		);
		expect(late.state).toBe("expired");
		expect((await check(two)).state).toBe("ready");
	});

	test("the page was closed: the server is given back by itself", async () => {
		const id = await makeServer();
		const [one, two] = users as [TestUser, TestUser];
		await live(id, LOADED);
		await start(one);
		await ChallengeNowModel.updateOne(
			{ steamId: one.steamId },
			{ $set: { holdUntil: new Date(Date.now() - 1000) } }
		);
		expect((await start(two)).state).toBe("ready");
	});
});
