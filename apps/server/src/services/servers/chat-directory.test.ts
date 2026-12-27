// Who the chat shows "In this channel": the server's own player list, not
// sessions a lost leave event left open (#1456). Against the real database.
import {
	afterAll,
	beforeAll,
	beforeEach,
	describe,
	expect,
	test,
} from "bun:test";

import {
	GamePresenceModel,
	GameServerModel,
	mongoose,
	ServerLiveModel,
} from "@hype/db";

import {
	clearTestDatabase,
	resetTestDatabase,
	SERVER_TEST_DB_URL,
} from "../../testing/db";
import { chatServerDirectoryImpl } from "./chat-directory";
import { applyA2sAnswer, applyA2sMiss } from "./live-state/reduce-a2s";
import { updateLive } from "./live-state/store";
import { a2sInfo, seedLive } from "./live-state/testing";

const STAYS = "76561198000000021";
const TIMED_OUT = "76561198000000022";

beforeAll(async () => {
	await mongoose.connect(SERVER_TEST_DB_URL);
	await resetTestDatabase();
	await Promise.all(
		[GamePresenceModel, GameServerModel, ServerLiveModel].map((m) =>
			m.syncIndexes()
		)
	);
}, 60_000);

afterAll(async () => {
	await clearTestDatabase();
	await mongoose.disconnect();
});

beforeEach(async () => {
	await GamePresenceModel.deleteMany({});
	await GameServerModel.deleteMany({});
	await ServerLiveModel.deleteMany({});
});

let n = 0;
const makeServer = () => {
	n += 1;
	return GameServerModel.create({ address: `10.8.0.${n}:27015` });
};
type ServerId = Awaited<ReturnType<typeof makeServer>>["_id"];

const ago = (seconds: number) => new Date(Date.now() - seconds * 1000);

/** An open session last heard from a minute ago: its end never arrived. */
const openSession = (serverId: ServerId, steamId: string) => {
	n += 1;
	return GamePresenceModel.create({
		endedAt: null,
		installId: `install-${n}`,
		lastSeenAt: ago(60),
		serverId,
		sessionId: `install-${n}:1`,
		startedAt: ago(600),
		steamId,
	});
};

const lists = (serverId: ServerId, steamIds: string[], at = new Date()) =>
	seedLive(
		serverId,
		{
			playerList: steamIds.map((steamId) => ({
				class: 1,
				sessionTime: 60,
				steamId,
				team: 2,
			})),
			players: steamIds.length,
		},
		at
	);

/** The A2S poller's answer: `players` clients on the server. */
const answers = (serverId: ServerId, players: number, at = new Date()) =>
	updateLive(
		serverId,
		(doc) =>
			applyA2sAnswer(
				doc,
				{ info: a2sInfo({ players }), players: null, rttMs: 10 },
				at
			),
		at
	);

const playersIn = async (ip: string | null) =>
	(await chatServerDirectoryImpl.playersIn(ip)).sort();

describe("awayIn (#200)", () => {
	const reports = (serverId: ServerId, steamId: string, afk?: boolean) =>
		seedLive(serverId, {
			playerList: [
				{
					...(afk === undefined ? {} : { afk }),
					class: 1,
					sessionTime: 60,
					steamId,
					team: 2,
				},
			],
			players: 1,
		});
	const awayIn = async (ip: string | null) =>
		(await chatServerDirectoryImpl.awayIn?.(ip)) ?? [];

	test("AFK players of one server or of all, until they move", async () => {
		const [server, other] = await Promise.all([makeServer(), makeServer()]);
		await reports(server._id, STAYS, true);
		// An older plugin says nothing about AFK.
		await reports(other._id, TIMED_OUT);
		expect(await awayIn(server.address)).toEqual([STAYS]);
		expect(await awayIn(other.address)).toEqual([]);
		expect(await awayIn(null)).toEqual([STAYS]);
		await reports(server._id, STAYS, false);
		expect(await awayIn(server.address)).toEqual([]);
		expect(await awayIn(null)).toEqual([]);
	});

	test("an unknown server has nobody", async () => {
		expect(await awayIn("10.8.9.9:27015")).toEqual([]);
	});
});

describe("playersIn", () => {
	test("a player who timed out without a leave event is dropped, on the server and in Global", async () => {
		const server = await makeServer();
		await Promise.all([
			openSession(server._id, STAYS),
			openSession(server._id, TIMED_OUT),
		]);
		await lists(server._id, [STAYS, TIMED_OUT], ago(30));
		expect(await playersIn(server.address)).toEqual([STAYS, TIMED_OUT]);
		// The server no longer lists them; their session is still open.
		await lists(server._id, [STAYS]);
		expect(await playersIn(server.address)).toEqual([STAYS]);
		expect(await playersIn(null)).toEqual([STAYS]);
	});

	test("the last player crashed: gone once A2S counts nobody twice in a row", async () => {
		const server = await makeServer();
		await openSession(server._id, TIMED_OUT);
		await lists(server._id, [TIMED_OUT], ago(120));
		await answers(server._id, 1, ago(30));
		expect(await playersIn(server.address)).toEqual([TIMED_OUT]);
		await answers(server._id, 0, ago(15));
		expect(await playersIn(server.address)).toEqual([TIMED_OUT]);
		await answers(server._id, 0);
		expect(await playersIn(server.address)).toEqual([]);
		expect(await playersIn(null)).toEqual([]);
	});

	test("a server that stopped has nobody, whatever sessions are open", async () => {
		const server = await makeServer();
		await openSession(server._id, TIMED_OUT);
		await lists(server._id, [TIMED_OUT], ago(120));
		await answers(server._id, 1, ago(60));
		for (const seconds of [45, 30, 15]) {
			// biome-ignore lint/performance/noAwaitInLoops: polls are sequential
			await updateLive(
				server._id,
				(doc) => applyA2sMiss(doc, "A2S timeout", ago(seconds)),
				ago(seconds)
			);
		}
		expect(await playersIn(server.address)).toEqual([]);
	});

	test("a server without a current list still shows its players by their sessions", async () => {
		const [silent, late, listed] = await Promise.all([
			makeServer(),
			makeServer(),
			makeServer(),
		]);
		await openSession(silent._id, STAYS);
		await openSession(late._id, TIMED_OUT);
		// Up per A2S with one player on it, the plugin's list long overdue.
		await lists(late._id, [], ago(600));
		await answers(late._id, 1);
		await lists(listed._id, []);
		expect(await playersIn(silent.address)).toEqual([STAYS]);
		expect(await playersIn(late.address)).toEqual([TIMED_OUT]);
		expect(await playersIn(listed.address)).toEqual([]);
		expect(await playersIn(null)).toEqual([STAYS, TIMED_OUT]);
	});

	test("an unknown server has nobody", async () => {
		expect(await playersIn("10.8.9.9:27015")).toEqual([]);
	});
});
