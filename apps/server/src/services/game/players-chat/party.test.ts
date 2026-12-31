// Parties in game (titantf/titan#2202): what `!party` shows and does through
// the website's services, who wants to play what, the party's chat, and the
// notice when a server is ready.
import { beforeAll, beforeEach, expect, test } from "bun:test";
import { randomUUID } from "node:crypto";

import {
	BanModel,
	GamePlayerPushModel,
	GameServerModel,
	PartyMessageModel,
	PartyModel,
	ProfileModel,
	ServerQueueModel,
} from "@hype/db";
import {
	GAME_PARTY_LINE_MAX,
	type GamePartyActionBody,
	type GamePartyActionResult,
	type GamePartyChatResponse,
	type GamePartyCheckResponse,
	type GamePartyLineResult,
	type GamePartyState,
	type GamePartyWantsResponse,
	PARTY_READY_NOTICE,
} from "@hype/game-contract";

import type { App } from "../../../app";
import { seedLive } from "../../servers/live-state/testing";
import { clearCache } from "../../stats/cache";
import { setupGameTests } from "../testing/setup";
import { createSimServer, type SimServer } from "../testing/sim";
import { A, B, C, getJson, resetPlayersChat } from "./testing";

const DUSTBOWL = "mode:dustbowl";
const ADDRESS = "203.0.113.10:27016";
/** On no server of ours. */
const STRANGER = "76561198000000199";

let app: App;

beforeAll(async () => {
	app = await setupGameTests([
		"ChallengeNow",
		"Party",
		"PartyMessage",
		"ServerInterest",
		"ServerQueue",
	]);
}, 120_000);

beforeEach(async () => {
	await resetPlayersChat();
	clearCache();
});

/** Alpha and Bravo are on one server of ours. */
async function twoPlayers(): Promise<SimServer> {
	const sim = await createSimServer(app);
	sim.connect(A, "Alpha");
	sim.connect(B, "Bravo");
	await sim.heartbeat();
	await sim.flush();
	clearCache();
	return sim;
}

/**
 * Another server, on Dustbowl, with `count` people on it. Challenge now only
 * takes a server that says by its tags which mode it runs.
 */
async function dustbowl(count: number, tags: string[] = []): Promise<void> {
	const { _id } = await GameServerModel.create({ address: ADDRESS, tags });
	await seedLive(_id, {
		hostname: "[SG] Dustbowl #1",
		map: "cp_dustbowl",
		playerList: Array.from({ length: count }, (_, n) => ({
			class: 3,
			name: `P${n}`,
			score: 0,
			sessionTime: 60,
			steamId: String(76_561_198_900_000_000n + BigInt(n)),
			team: 2,
		})),
		players: count,
		slots: 24,
	});
	clearCache();
}

async function read(sim: SimServer, steamId = A): Promise<GamePartyState> {
	const { body, status } = await getJson<GamePartyState>(
		sim,
		`/players/${steamId}/party`
	);
	expect(status).toBe(200);
	return body;
}

async function press(
	sim: SimServer,
	steamId: string,
	body: GamePartyActionBody
): Promise<GamePartyActionResult> {
	const res = await sim.request("POST", `/players/${steamId}/party`, body);
	expect(res.status).toBe(200);
	return (await res.json()) as GamePartyActionResult;
}

async function does(
	sim: SimServer,
	steamId: string,
	body: GamePartyActionBody
): Promise<GamePartyState> {
	const { message, state, status } = await press(sim, steamId, body);
	expect({ message, status }).toMatchObject({ status: "ok" });
	return state;
}

/** Alpha leads a party with Bravo in it; its id. */
async function together(sim: SimServer): Promise<string> {
	const id = (await does(sim, A, { action: "start" })).party?.id ?? "";
	await does(sim, A, { action: "invite", steamId: B });
	await does(sim, B, { action: "join", partyId: id });
	return id;
}

async function say(
	sim: SimServer,
	steamId: string,
	text: string,
	id: string = randomUUID()
): Promise<GamePartyLineResult> {
	const res = await sim.request(
		"POST",
		`/players/${steamId}/party/chat/${id}`,
		{
			text,
		}
	);
	expect(res.status).toBe(200);
	return (await res.json()) as GamePartyLineResult;
}

async function chat(
	sim: SimServer,
	steamId: string
): Promise<GamePartyChatResponse> {
	return (
		await getJson<GamePartyChatResponse>(sim, `/players/${steamId}/party/chat`)
	).body;
}

async function wants(
	sim: SimServer,
	steamId: string
): Promise<GamePartyWantsResponse> {
	return (
		await getJson<GamePartyWantsResponse>(
			sim,
			`/players/${steamId}/party/wants`
		)
	).body;
}

async function check(sim: SimServer): Promise<GamePartyCheckResponse> {
	const res = await sim.request("POST", "/party/check", {});
	expect(res.status).toBe(200);
	return (await res.json()) as GamePartyCheckResponse;
}

const readyNotices = async (steamId: string) =>
	await GamePlayerPushModel.countDocuments({
		"notice.kind": PARTY_READY_NOTICE,
		steamId,
	});

test("invite, join, ready, hand over and leave, from one server", async () => {
	const sim = await twoPlayers();
	expect(await read(sim)).toEqual({
		go: null,
		here: null,
		invites: [],
		linked: true,
		party: null,
		play: { kind: "none", text: "", title: "" },
	});

	const id = (await does(sim, A, { action: "start" })).party?.id ?? "";
	await does(sim, A, { action: "invite", steamId: B });
	expect((await read(sim, B)).invites).toMatchObject([
		{ count: 1, from: "Alpha", id },
	]);

	const joined = await does(sim, B, { action: "join", partyId: id });
	expect(joined.invites).toEqual([]);
	expect(joined.party).toMatchObject({
		id,
		leading: false,
		members: [
			{ away: false, here: true, leader: true, name: "Alpha", steamId: A },
			{ away: false, here: true, leader: false, name: "Bravo", steamId: B },
		],
	});
	const ready = await does(sim, B, { action: "ready" });
	expect(ready.party?.members[1]?.ready).toBe(true);

	await does(sim, A, { action: "lead", steamId: B });
	expect((await read(sim, B)).party?.leading).toBe(true);
	expect((await does(sim, A, { action: "leave" })).party).toBeNull();
	await does(sim, B, { action: "leave" });
	expect(await PartyModel.countDocuments()).toBe(0);
});

test("a server made for the party takes it out of the queue", async () => {
	const sim = await twoPlayers();
	await dustbowl(0, ["class-wars"]);
	await together(sim);
	await does(sim, A, { action: "pick", target: DUSTBOWL });
	await does(sim, B, { action: "ready" });
	expect((await does(sim, A, { action: "play" })).play.kind).toBe("queue");
	expect(await ServerQueueModel.countDocuments()).toBeGreaterThan(0);

	await does(sim, A, { action: "pick", target: "map:cp_dustbowl" });
	await does(sim, B, { action: "ready" });
	expect((await does(sim, A, { action: "play" })).play.kind).toBe("challenge");
	expect(await ServerQueueModel.countDocuments({ matchId: null })).toBe(0);
});

test("an invite can be declined", async () => {
	const sim = await twoPlayers();
	const partyId = (await does(sim, A, { action: "start" })).party?.id ?? "";
	await does(sim, A, { action: "invite", steamId: B });
	const state = await does(sim, B, { action: "decline", partyId });
	expect(state).toMatchObject({ invites: [], party: null });
});

test("a rule that says no is an answer with its reason", async () => {
	const sim = await twoPlayers();
	await together(sim);
	const refused = [
		await press(sim, B, { action: "pick", target: null }),
		await press(sim, B, { action: "remove", steamId: A }),
		await press(sim, B, { action: "play" }),
		await press(sim, A, { action: "play" }),
		await press(sim, A, { action: "pick", target: "mode:nothing-here" }),
	];
	for (const { message, status } of refused) {
		expect(status).toBe("refused");
		expect(message).not.toBe("");
	}
	// Charlie is not on this server.
	expect(await press(sim, A, { action: "invite", steamId: C })).toMatchObject({
		message: "That player left this server.",
		status: "refused",
	});
	// An action without what it needs is a fault of the plugin.
	const res = await sim.request("POST", `/players/${A}/party`, {
		action: "join",
	});
	expect(res.status).toBe(400);
});

test("somebody in a party is asked before they change to another", async () => {
	const sim = await twoPlayers();
	sim.connect(C, "Charlie");
	await sim.heartbeat();
	await sim.flush();
	clearCache();
	// Nobody is asked about a party with only them in it.
	const old = (await does(sim, B, { action: "start" })).party?.id ?? "";
	await does(sim, B, { action: "invite", steamId: C });
	await does(sim, C, { action: "join", partyId: old });
	const partyId = (await does(sim, A, { action: "start" })).party?.id ?? "";
	await does(sim, A, { action: "invite", steamId: B });
	const asked = await press(sim, B, { action: "join", partyId });
	expect(asked.status).toBe("switch");
	expect(asked.state.party?.id).toBe(old);
	const state = await does(sim, B, { action: "join", leave: true, partyId });
	expect(state.party?.id).toBe(partyId);
});

test("the leader can pick what this server plays", async () => {
	const sim = await createSimServer(app, { tags: ["class-wars"] });
	sim.map = "cp_dustbowl";
	sim.connect(A, "Alpha");
	await sim.heartbeat();
	await sim.flush();
	clearCache();
	const { here } = await does(sim, A, { action: "start" });
	expect(here?.target).toBe("map:cp_dustbowl");
	const { party } = await does(sim, A, {
		action: "pick",
		target: here?.target,
	});
	expect(party).toMatchObject({ target: here?.target, title: here?.title });
});

test("a ready server tells every member in game, and keeps the way there", async () => {
	const sim = await twoPlayers();
	await dustbowl(10);
	await together(sim);
	await does(sim, A, { action: "pick", target: DUSTBOWL });
	expect(await press(sim, A, { action: "play" })).toMatchObject({
		status: "refused",
	});
	await does(sim, B, { action: "ready" });
	const state = await does(sim, A, { action: "play" });
	expect(state.play.kind).toBe("queue");
	expect(state.go).toMatchObject({
		address: ADDRESS,
		map: "Dustbowl",
		title: "Dustbowl",
	});
	expect(state.go?.seconds).toBeGreaterThan(0);
	expect((await read(sim, B)).go?.address).toBe(ADDRESS);

	const told = await GamePlayerPushModel.findOne({
		"notice.kind": PARTY_READY_NOTICE,
		steamId: B,
	}).lean();
	expect(told?.notice?.data).toMatchObject({
		address: ADDRESS,
		map: "Dustbowl",
		title: "Dustbowl",
	});
	expect(await readyNotices(A)).toBe(1);
	// Asking again tells nobody a second time.
	await check(sim);
	expect(await readyNotices(B)).toBe(1);
});

test("a waiting party goes on without an open page", async () => {
	const sim = await twoPlayers();
	await dustbowl(0);
	const idle = await check(sim);
	expect(idle.lines).toEqual([]);

	await together(sim);
	await does(sim, A, { action: "pick", target: DUSTBOWL });
	await does(sim, B, { action: "ready" });
	const { go, play } = await does(sim, A, { action: "play" });
	expect(go).toBeNull();
	expect(play).toMatchObject({ kind: "queue", title: "Dustbowl" });
	expect(play.text).not.toBe("");
	expect(await readyNotices(B)).toBe(0);

	const before = await ServerQueueModel.findOne({ steamId: A }).lean();
	const waiting = await check(sim);
	expect(waiting.checkInSeconds).toBeLessThan(idle.checkInSeconds);
	const after = await ServerQueueModel.findOne({ steamId: A }).lean();
	expect(after?.seenAt.getTime()).toBeGreaterThanOrEqual(
		before?.seenAt.getTime() ?? Number.POSITIVE_INFINITY
	);

	const stopped = await does(sim, A, { action: "stop" });
	expect(stopped.play.kind).toBe("none");
	expect(await ServerQueueModel.countDocuments()).toBe(0);
});

test("who wants to play what: on the list, a party to join, off the list", async () => {
	const sim = await twoPlayers();
	await dustbowl(0);
	await does(sim, A, { action: "want", target: DUSTBOWL });
	const row = async (steamId: string) =>
		(await wants(sim, steamId)).items.find((one) => one.target === DUSTBOWL);
	expect(await row(A)).toMatchObject({ count: 1, mine: true, party: null });
	expect(await row(B)).toMatchObject({ count: 1, mine: false });
	await does(sim, A, { action: "unwant", target: DUSTBOWL });
	expect(await row(B)).toBeUndefined();

	const { party } = await does(sim, A, { action: "start" });
	await does(sim, A, { action: "pick", target: DUSTBOWL });
	// Open parties are kept for some seconds, and the rows above read them.
	clearCache();
	expect((await wants(sim, A)).leading).toBe(true);
	expect((await row(B))?.party).toMatchObject({ count: 1, id: party?.id });
	expect(
		await press(sim, B, { action: "want", target: "nonsense" })
	).toMatchObject({ status: "refused" });
});

test("the party's chat: members alone, once per line, read when read", async () => {
	const sim = await twoPlayers();
	expect(await say(sim, A, "hi")).toMatchObject({ status: "refused" });
	const outside = await chat(sim, A);
	expect(outside.items).toEqual([]);
	expect(outside.message).not.toBe("");

	await together(sim);
	const id = randomUUID();
	expect(await say(sim, A, "  hello  ", id)).toEqual({
		message: "",
		status: "sent",
	});
	await say(sim, A, "  hello  ", id);
	expect(await PartyMessageModel.countDocuments({ text: "hello" })).toBe(1);

	expect((await read(sim, B)).party?.unread).toBeGreaterThan(0);
	const { items, message } = await chat(sim, B);
	expect(message).toBe("");
	expect(items.at(-1)).toEqual({
		event: false,
		mine: false,
		name: "Alpha",
		text: "hello",
	});
	expect(items).toContainEqual({
		event: true,
		mine: true,
		name: "Bravo",
		text: "joined",
	});
	expect((await read(sim, B)).party?.unread).toBe(0);

	const path = `/players/${A}/party/chat`;
	for (const [lineId, text] of [
		["not-a-uuid", "hi"],
		[randomUUID(), "   "],
		[randomUUID(), "a".repeat(GAME_PARTY_LINE_MAX + 1)],
	]) {
		// biome-ignore lint/performance/noAwaitInLoops: one line after the other, as typed
		const res = await sim.request("POST", `${path}/${lineId}`, { text });
		expect(res.status).toBe(400);
	}
});

test("a banned player can only get out", async () => {
	const sim = await twoPlayers();
	await together(sim);
	await BanModel.create({ permanent: true, steamId: B });
	clearCache();
	expect(await press(sim, B, { action: "ready" })).toMatchObject({
		message: "Banned players cannot use parties.",
		status: "banned",
	});
	expect(await say(sim, B, "hi")).toMatchObject({ status: "banned" });
	expect((await does(sim, B, { action: "leave" })).party).toBeNull();
});

test("who plays counts as there, without a page open", async () => {
	const sim = await twoPlayers();
	await together(sim);
	const old = new Date(Date.now() - 20 * 60_000);
	await PartyModel.updateOne({}, { $set: { "members.$[].seenAt": old } });
	await check(sim);
	const party = await PartyModel.findOne().orFail().lean();
	expect(party.members.map(({ seenAt }) => seenAt > old)).toEqual([true, true]);
});

test("without a titan.tf account there is nothing to do yet", async () => {
	const sim = await twoPlayers();
	await ProfileModel.updateOne({ steamId: A }, { $unset: { userId: 1 } });
	expect(await read(sim)).toMatchObject({ linked: false, party: null });
	expect(await press(sim, A, { action: "start" })).toMatchObject({
		message: "Sign in on titan.tf once to use parties.",
		status: "not_linked",
	});
	expect(await say(sim, A, "hi")).toMatchObject({ status: "not_linked" });
	expect((await wants(sim, A)).linked).toBe(false);
});

test("only the server the player is on may ask or press", async () => {
	const sim = await twoPlayers();
	const other = await createSimServer(app);
	for (const path of ["party", "party/wants", "party/chat"]) {
		// biome-ignore lint/performance/noAwaitInLoops: three short reads
		const { status } = await getJson(other, `/players/${A}/${path}`);
		expect(status).toBe(403);
	}
	const pressed = await other.request("POST", `/players/${A}/party`, {
		action: "start",
	});
	expect(pressed.status).toBe(403);
	const written = await other.request(
		"POST",
		`/players/${A}/party/chat/${randomUUID()}`,
		{ text: "hi" }
	);
	expect(written.status).toBe(403);
	expect((await getJson(sim, `/players/${STRANGER}/party`)).status).toBe(403);
	expect(await PartyModel.countDocuments()).toBe(0);
});
