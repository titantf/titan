// Joins, leaves and hops in the other servers' chat and on the website
// (titantf/titan#1569): one line per move, none for a reconnect or a restart,
// many at once together, never on the server it is about.
import { beforeAll, beforeEach, describe, expect, test } from "bun:test";

import {
	ChatMessageModel,
	ChatPlayerLineModel,
	FeatureFlagModel,
	GamePresenceModel,
	GameServerModel,
	mongoose,
	RateLimitModel,
} from "@hype/db";

import type { App } from "../../../app";
import { listMessages } from "../../chat/messages";
import { playerLinesIn } from "../../chat/player-line-reads";
import {
	COMBINE_OVER,
	FRESH_MS,
	isNews,
	PLAYER_LINES,
	type PlayerMove,
	RELAYED_PER_MINUTE,
	type SessionMove,
	settleJoin,
	settleLeave,
	writePlayerLines,
} from "../../chat/player-lines";
import { clearChatServerNames } from "../../chat/server-names";
import { makeUser } from "../../commerce/test-helpers";
import { clearFlagsCache, setFlag } from "../../core/flags";
import { seedLive } from "../../servers/live-state/testing";
import { createSimServer, type SimServer } from "../testing/sim";
import {
	A,
	B,
	C,
	getJson,
	resetPlayersChat,
	setupPlayersChat,
} from "./testing";

let app: App;

beforeAll(async () => {
	app = await setupPlayersChat();
}, 120_000);

beforeEach(async () => {
	await resetPlayersChat();
	await Promise.all([
		FeatureFlagModel.deleteMany({}),
		RateLimitModel.deleteMany({}),
	]);
	clearFlagsCache();
	clearChatServerNames();
});

const ago = (seconds: number) => new Date(Date.now() - seconds * 1000);

/** A server in `countryId` that is up since two minutes ago. */
async function makeServer(name: string, countryId = "US") {
	const sim = await createSimServer(app, { name });
	const row = await GameServerModel.findByIdAndUpdate(
		sim.serverId,
		{ countryId },
		{ returnDocument: "after" }
	).lean();
	if (!row) {
		throw new Error("no server");
	}
	await seedLive(row._id, { hostname: name }, ago(120));
	return { row, sim };
}
type Server = Awaited<ReturnType<typeof makeServer>>;

let sessions = 0;

/** A session on `server`, `from` to `to` seconds ago (no `to`: still open). */
async function session(
	{ row }: Server,
	steamId: string,
	from: number,
	to?: number,
	endedBy: "event" | "superseded" = "event"
): Promise<string> {
	sessions += 1;
	const sessionId = `install:${sessions}`;
	await GamePresenceModel.create({
		endedAt: to === undefined ? null : ago(to),
		endedBy: to === undefined ? null : endedBy,
		installId: "install",
		lastSeenAt: ago(to ?? 0),
		serverId: row._id,
		sessionId,
		startedAt: ago(from),
		steamId,
	});
	return sessionId;
}

const moveOf = (
	{ row }: Server,
	steamId: string,
	sessionId: string,
	secondsAgo: number
): SessionMove => ({
	at: ago(secondsAgo),
	lateMs: 0,
	server: {
		_id: row._id,
		address: row.address,
		name: row.alias ?? "",
		suspended: false,
		trust: "official",
	},
	sessionId,
	steamId,
});

const joined = async (server: Server, steamId: string, secondsAgo = 4) =>
	settleJoin(
		moveOf(
			server,
			steamId,
			await session(server, steamId, secondsAgo),
			secondsAgo
		)
	);

const left = async (server: Server, steamId: string, reason = "Disconnect") =>
	settleLeave(
		moveOf(server, steamId, await session(server, steamId, 600, 45), 45),
		reason
	);

const twoServers = async () => ({
	hk: await makeServer("Titan.TF [HK] | Machine Attacks", "HK"),
	sg: await makeServer("Titan.TF [SG] | Dustbowl", "SG"),
});

interface Page {
	items: { message: string; name: string; serverName: string }[];
	nextCursor: string;
}

const listen = async (sim: SimServer, after?: string, wait = 0) =>
	(
		await getJson<Page>(
			sim,
			`/chat/messages${after ? `?after=${after}&wait=${wait}` : ""}`
		)
	).body;

describe("what a session start or end was (#1569)", () => {
	test("a first join is a join; from another server just now is one hop", async () => {
		const { hk, sg } = await twoServers();
		expect(await joined(hk, A)).toMatchObject({
			channel: hk.row.address,
			kind: "join",
			steamId: A,
		});
		await session(sg, B, 600, 20);
		expect(await joined(hk, B)).toMatchObject({
			channel: hk.row.address,
			fromChannel: sg.row.address,
			kind: "hop",
		});
		// The server crashed: its session was only closed by the next one.
		await session(sg, C, 600, 4, "superseded");
		expect(await joined(hk, C)).toMatchObject({ kind: "hop" });
	});

	test("back on the same server is no line, unless chat said they left", async () => {
		const { hk } = await twoServers();
		await session(hk, A, 600, 100);
		expect(await joined(hk, A)).toBeNull();
		await session(hk, B, 600, 100);
		await writePlayerLines([
			{
				channel: hk.row.address,
				kind: "leave",
				serverName: "x",
				steamId: B,
			},
		]);
		expect(await joined(hk, B)).toMatchObject({ kind: "join" });
	});

	test("a leave is told when they stay away, not after a hop or a restart", async () => {
		const { hk, sg } = await twoServers();
		expect(await left(hk, A)).toMatchObject({
			channel: hk.row.address,
			kind: "leave",
		});
		await session(sg, B, 30);
		expect(await left(hk, B)).toBeNull();
		expect(await left(hk, C, "Server is restarting")).toBeNull();
	});

	test("private players, hidden servers and late reports say nothing", async () => {
		const { hk, sg } = await twoServers();
		await makeUser({}, { settings: { privateProfile: true }, steamId: A });
		expect(await joined(hk, A)).toBeNull();
		expect(await left(hk, A)).toBeNull();
		await GameServerModel.updateOne({ _id: sg.row._id }, { enabled: false });
		expect(await joined(sg, B)).toBeNull();
		const move = moveOf(hk, B, "install:0", 1);
		expect(isNews(move)).toBe(true);
		expect(isNews({ ...move, lateMs: FRESH_MS + 1 })).toBe(false);
		expect(isNews({ ...move, steamId: "" })).toBe(false);
	});
});

describe("the lines (#1569)", () => {
	const idOf = (n: number) => String(76_561_198_000_000_300n + BigInt(n));
	const moves = (server: Server, count: number, first = 0): PlayerMove[] =>
		Array.from({ length: count }, (_, n) => ({
			channel: server.row.address,
			kind: "join",
			serverName: server.row.alias ?? "",
			steamId: idOf(first + n),
		}));

	test("a few players get a line each, more share one, one player is limited", async () => {
		const { hk } = await twoServers();
		await writePlayerLines(moves(hk, COMBINE_OVER));
		expect(await ChatPlayerLineModel.countDocuments({})).toBe(COMBINE_OVER);
		await ChatPlayerLineModel.deleteMany({});
		await writePlayerLines(moves(hk, COMBINE_OVER + 2, 10));
		expect(await playerLinesIn("global", {})).toMatchObject([
			{ count: COMBINE_OVER + 2, kind: "join" },
		]);
		await ChatPlayerLineModel.deleteMany({});
		for (let n = 0; n < PLAYER_LINES + 2; n += 1) {
			// biome-ignore lint/performance/noAwaitInLoops: one after the other is the point
			await writePlayerLines(moves(hk, 1, 50));
		}
		expect(await ChatPlayerLineModel.countDocuments({})).toBe(PLAYER_LINES);
	});

	test("the game servers print a limited number, none with the flag off", async () => {
		const { hk } = await twoServers();
		for (let n = 0; n < RELAYED_PER_MINUTE + 2; n += 1) {
			// biome-ignore lint/performance/noAwaitInLoops: one after the other is the point
			await writePlayerLines(moves(hk, 1, n));
		}
		const relayed = () => ChatPlayerLineModel.countDocuments({ relayed: true });
		expect(await relayed()).toBe(RELAYED_PER_MINUTE);
		await RateLimitModel.deleteMany({});
		await setFlag("crossServerChat", false, new mongoose.Types.ObjectId());
		await writePlayerLines(moves(hk, 1, 100));
		expect(await relayed()).toBe(RELAYED_PER_MINUTE);
	});

	test("a hop: one line for the others, none on its two servers, no message", async () => {
		const { hk, sg } = await twoServers();
		const other = await makeServer("Titan.TF | Other");
		await makeUser({}, { name: "\u0007FF0000Kiwi", steamId: A });
		const [atHk, atSg, atOther] = await Promise.all([
			listen(hk.sim),
			listen(sg.sim),
			listen(other.sim),
		]);
		await session(sg, A, 600, 20);
		const hop = await joined(hk, A);
		expect(hop?.kind).toBe("hop");
		await writePlayerLines(hop ? [hop] : []);
		const page = await listen(other.sim, atOther.nextCursor, 5);
		expect(page.items).toMatchObject([
			{
				message: "Kiwi moved from SG - Dustbowl to HK - Machine Attacks",
				name: "",
				serverName: "Global",
			},
		]);
		expect((await listen(hk.sim, atHk.nextCursor, 1)).items).toEqual([]);
		expect((await listen(sg.sim, atSg.nextCursor, 1)).items).toEqual([]);
		expect(await ChatMessageModel.countDocuments({})).toBe(0);
	});

	test("the website keeps them, without players the viewer blocked", async () => {
		const { hk, sg } = await twoServers();
		await makeUser({}, { name: "Kiwi", steamId: A });
		await writePlayerLines([
			{
				channel: hk.row.address,
				fromChannel: sg.row.address,
				fromServerName: sg.row.alias ?? "",
				kind: "hop",
				serverName: hk.row.alias ?? "",
				steamId: A,
			},
		]);
		const line = {
			author: { name: "Kiwi", steamId: A },
			from: "[SG] Dustbowl",
			kind: "hop",
			serverName: "[HK] Machine Attacks",
		};
		const poll = (channel: string) =>
			listMessages(channel, { eventsAfter: ago(60) }, null);
		expect((await poll("global")).events).toMatchObject([line]);
		expect((await poll(sg.row.address)).events).toMatchObject([line]);
		expect(await playerLinesIn("global", {}, new Set([A]))).toEqual([]);
	});
});
