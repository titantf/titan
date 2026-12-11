// Game API v1 (docs/game/ARCHITECTURE.md): two demo servers talk to
// /api/game/v1 exactly as titan-api does — the trust tier set by an admin,
// `ping` + `bootstrap` with a stable install id, a v1 heartbeat whose player
// list is the set of open sessions, and one `events:batch` per server
// (`session.start` per connected player, their flushed `counters.delta`, and
// a player who already left: `session.start` → `session.end`). The staff page
// /admin/servers/game-api then has installs, open sessions, applied events
// and budget usage to show.
import type { Seeder, SeedUser } from "../context";
import { rng, seedKey } from "../context";
import type { DemoServer } from "./servers";
import {
	applyTrust,
	DEMO_SERVERS,
	heartbeatPlayers,
	sendHeartbeat,
	serverTokens,
} from "./servers";

/** The demo servers that speak the Game API v1 (`installId` = titan-api's SQLite identity). */
export const GAME_DEMO_SERVERS: {
	address: string;
	installId: string;
	pluginVersion: string;
}[] = [
	{
		address: "sg1.demo.titan.tf:27015",
		installId: seedKey("game-install:sg1"),
		pluginVersion: "3.1.0.1",
	},
	{
		address: "us1.demo.titan.tf:27015",
		installId: seedKey("game-install:us1"),
		pluginVersion: "3.1.0.1",
	},
];

interface Envelope {
	id: string;
	occurredAt: number;
	payload: Record<string, unknown>;
	prevSeq: number | null;
	seq: number;
	sessionId: string | null;
	steamId: string | null;
	type: string;
	v: number;
}

/** titan-api's outbox: per-install seq, per-player chains (`prevSeq`). */
class Outbox {
	readonly events: Envelope[] = [];
	private readonly chain = new Map<string, number>();
	private nextSeq: number;
	private readonly installId: string;
	readonly sessions = new Map<string, string>();

	constructor(installId: string, firstSeq: number) {
		this.installId = installId;
		this.nextSeq = firstSeq;
	}

	push(
		type: string,
		steamId: string,
		payload: Record<string, unknown>,
		occurredAt: number
	): Envelope {
		const seq = this.nextSeq;
		this.nextSeq += 1;
		const id = `${this.installId}:${seq}`;
		if (type === "session.start") {
			this.sessions.set(steamId, id);
		}
		const envelope: Envelope = {
			id,
			occurredAt,
			payload:
				type === "session.start" ? { ...payload, sessionId: id } : payload,
			prevSeq: this.chain.get(steamId) ?? null,
			seq,
			sessionId: this.sessions.get(steamId) ?? null,
			steamId,
			type,
			v: 1,
		};
		this.chain.set(steamId, seq);
		this.events.push(envelope);
		return envelope;
	}
}

interface BatchResult {
	results: { code?: string; id: string; status: string }[];
}

async function playSession(
	s: Seeder,
	index: number,
	demo: DemoServer,
	game: (typeof GAME_DEMO_SERVERS)[number],
	token: string,
	connected: SeedUser[],
	left: SeedUser | undefined
): Promise<void> {
	const headers = { authorization: `Bearer ${token}` };
	const r = rng(`game:${demo.address}`);
	// Plugin start: clock + seq floor, then the server configuration.
	const ping = await s.call<{ seqFloor?: number }>(
		null,
		"GET",
		`/game/v1/ping?installId=${game.installId}`,
		undefined,
		{ headers }
	);
	await s.call(null, "GET", "/game/v1/bootstrap", undefined, { headers });

	// A fresh install: every event lies within the last 10 minutes
	// (`firstSeenSlackSeconds`) and in seq order (`monotonicSlackSeconds`).
	const now = Math.floor(Date.now() / 1000);
	const outbox = new Outbox(game.installId, (ping.seqFloor ?? 0) + 1);
	const start = (u: SeedUser, at: number) =>
		outbox.push(
			"session.start",
			u.steamId,
			{
				country: "SG",
				ip: "",
				map: demo.map,
				name: u.name,
				team: 2 + (outbox.events.length % 2),
			},
			at
		);
	if (left) {
		start(left, now - 540);
		outbox.push(
			"session.end",
			left.steamId,
			{
				map: demo.map,
				reason: "Disconnect by user.",
				sessionId: outbox.sessions.get(left.steamId),
				sessionSeconds: 120,
			},
			now - 420
		);
	}
	for (const [i, u] of connected.entries()) {
		start(u, now - 360 + i * 10);
	}
	// One flushed counter window per connected player (titan-players / titan-stats).
	for (const u of connected) {
		outbox.push(
			"counters.delta",
			u.steamId,
			{
				counters: [
					{ delta: r.int(240, 480), key: "playtime:red" },
					{ delta: r.int(3, 25), key: "stat:kills" },
					{ delta: r.int(0, 2), key: "stat:roundsWon" },
				],
				from: now - 300,
				to: now - 60,
			},
			now - 60
		);
	}
	const batch = await s.call<BatchResult>(
		null,
		"POST",
		"/game/v1/events:batch",
		{
			events: outbox.events,
			server: {
				bootId: seedKey(`game-boot:${demo.address}`),
				installId: game.installId,
				map: demo.map,
				pluginVersion: game.pluginVersion,
			},
		},
		{ headers }
	);
	const failed = batch.results.filter(
		(e) => !(e.status === "applied" || e.status === "duplicate")
	);
	if (failed.length > 0) {
		s.log(
			`! ${demo.host}: ${failed.length} game events not applied`,
			JSON.stringify(failed.slice(0, 3))
		);
	}
	// The heartbeat corroborates the open sessions (§5.4) and the revs poll
	// is what the plugin runs every 20 s.
	await sendHeartbeat(s, index, token);
	await s.call(
		null,
		"POST",
		"/game/v1/players:revs",
		{ steamIds: connected.map((u) => u.steamId) },
		{ headers }
	);
}

export async function seedGame(s: Seeder): Promise<void> {
	await applyTrust(s);
	const tokens = await serverTokens(s);
	for (const game of GAME_DEMO_SERVERS) {
		const index = DEMO_SERVERS.findIndex((d) => d.address === game.address);
		const demo = DEMO_SERVERS[index];
		const token = tokens.get(game.address);
		if (!(demo && token)) {
			continue;
		}
		const connected = heartbeatPlayers(s, index);
		// Somebody who played earlier today and already left.
		const left = s.players[20 + index];
		await playSession(s, index, demo, game, token, connected, left);
	}
}
