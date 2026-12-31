// Simulated game server (ARCHITECTURE.md §14.1), used by every game test.
// It reproduces the plugin's outbox semantics — install id, per-install seq,
// per-player chain (`prevSeq`), connection-scoped sessions, ack-delete,
// retries — and posts through the real app (`createApp().request()`).
//
// Chaos options of `flush()`: `duplicate`, `dropResponse`, `order: "reverse"`,
// `only` (send a subset, e.g. a successor before its predecessor), `split`,
// `concurrent` (the same batch N times in parallel); `clockOffset` shifts the
// sim's clock; `cloneInstall()` copies the SQLite state (install id + seq) as
// a cloned server box would.
import { randomUUID } from "node:crypto";

import { GameServerModel } from "@hype/db";
import type { BatchResponse, EventResult, Trust } from "@hype/game-contract";

import type { App } from "../../../app";
import { rotateServerToken } from "../../servers/game";
import { batchTuning } from "../core/batch";

export interface OutboxRow {
	attempts: number;
	immediate: boolean;
	occurredAt: number;
	payload: Record<string, unknown>;
	prevSeq: number | null;
	seq: number;
	sessionId: string | null;
	steamId: string | null;
	type: string;
	v: number;
}

export interface FlushOptions {
	/** Send the same batch N times in parallel (concurrent duplicates). */
	concurrent?: number;
	/** Apply on the server but "lose" the response: rows stay queued. */
	dropResponse?: boolean;
	/** Send the batch, then the identical batch again. */
	duplicate?: boolean;
	/** Only send rows matching this filter. */
	only?: (row: OutboxRow) => boolean;
	/** Row order inside the batch. */
	order?: "seq" | "reverse";
	/** Keep the one-batch-per-install lease on for `concurrent` (default off). */
	singleFlight?: boolean;
	/** Split into batches of this many rows (sequential requests). */
	split?: number;
}

export interface FlushResult {
	/** Every response of this flush (in request order). */
	responses: { body: BatchResponse | null; status: number }[];
	/** Result per event id of the LAST processed response. */
	results: Map<string, EventResult>;
}

interface SimState {
	bootId: string;
	chain: Map<string, number>;
	installId: string;
	nextSeq: number;
	outbox: OutboxRow[];
	sessions: Map<string, string>;
}

let addressCounter = 0;

export class SimServer {
	readonly app: App;
	clockOffset = 0;
	readonly counters = new Map<string, Map<string, number>>();
	map = "pl_upward";
	pluginVersion = "3.1.0.1";
	readonly serverId: string;
	readonly state: SimState;
	token: string;

	constructor(app: App, serverId: string, token: string, state?: SimState) {
		this.app = app;
		this.serverId = serverId;
		this.token = token;
		this.state = state ?? {
			bootId: randomUUID(),
			chain: new Map(),
			installId: randomUUID(),
			nextSeq: 1,
			outbox: [],
			sessions: new Map(),
		};
	}

	get installId() {
		return this.state.installId;
	}

	get outbox(): readonly OutboxRow[] {
		return this.state.outbox;
	}

	/** Unix seconds of the sim's (possibly skewed) clock. */
	now(): number {
		return Math.floor(Date.now() / 1000) + this.clockOffset;
	}

	eventId(seq: number) {
		return `${this.state.installId}:${seq}`;
	}

	sessionOf(steamId: string): string | null {
		return this.state.sessions.get(steamId) ?? null;
	}

	/** Raw HTTP call against /api/game/v1 with this server's token. */
	async request(
		method: string,
		path: string,
		body?: unknown,
		headers: Record<string, string> = {}
	): Promise<Response> {
		return await this.app.request(`/api/game/v1${path}`, {
			body: body === undefined ? undefined : JSON.stringify(body),
			headers: {
				authorization: `Bearer ${this.token}`,
				...(body === undefined ? {} : { "content-type": "application/json" }),
				...headers,
			},
			method,
		});
	}

	/** Queue an event (the plugin's TitanAPI_Emit). Lazily starts a session. */
	emit(
		type: string,
		steamId: string | null,
		payload: Record<string, unknown>,
		options: { immediate?: boolean; occurredAt?: number; v?: number } = {}
	): OutboxRow {
		if (
			steamId &&
			!this.state.sessions.has(steamId) &&
			type !== "session.start"
		) {
			this.connect(steamId);
		}
		return this.push(type, steamId, payload, options);
	}

	private push(
		type: string,
		steamId: string | null,
		payload: Record<string, unknown>,
		options: { immediate?: boolean; occurredAt?: number; v?: number } = {}
	): OutboxRow {
		const seq = this.state.nextSeq;
		this.state.nextSeq += 1;
		// Server-scoped rows chain per type (as titan-api does since outbox v2);
		// the end of an MvM mission and the money after a wave share the chain of the waves.
		const ofWaves = type === "mvm.mission.complete" || type === "mvm.wave.cash";
		const chainKey = steamId ?? `#${ofWaves ? "mvm.wave" : type}`;
		const row: OutboxRow = {
			attempts: 0,
			immediate: options.immediate ?? false,
			occurredAt: options.occurredAt ?? this.now(),
			payload,
			prevSeq: this.state.chain.get(chainKey) ?? null,
			seq,
			sessionId: steamId ? (this.state.sessions.get(steamId) ?? null) : null,
			steamId,
			type,
			v: options.v ?? 1,
		};
		this.state.chain.set(chainKey, seq);
		this.state.outbox.push(row);
		return row;
	}

	/** A human connects: `session.start` (its own id is the session id). */
	connect(
		steamId: string,
		name = `Player ${steamId.slice(-4)}`,
		occurredAt?: number,
		country = "SG"
	): string {
		const seq = this.state.nextSeq;
		const sessionId = this.eventId(seq);
		this.state.sessions.set(steamId, sessionId);
		this.push(
			"session.start",
			steamId,
			{
				country,
				ip: "127.0.0.1",
				map: this.map,
				name,
				sessionId,
				team: 2,
			},
			{ occurredAt }
		);
		return sessionId;
	}

	/** Allocate a seq in a player's chain and lose it (never sent). */
	skipSeq(steamId: string | null): number {
		const seq = this.state.nextSeq;
		this.state.nextSeq += 1;
		this.state.chain.set(steamId ?? "#", seq);
		return seq;
	}

	/** The connection ends: counters flushed, then `session.end`. */
	disconnect(
		steamId: string,
		reason = "Disconnect by user.",
		loading: { entered?: boolean; loadSeconds?: number } = {}
	): void {
		this.flushCounters(steamId);
		const sessionId = this.state.sessions.get(steamId);
		if (!sessionId) {
			return;
		}
		this.push("session.end", steamId, {
			map: this.map,
			reason,
			sessionId,
			sessionSeconds: 60,
			...loading,
		});
		this.state.sessions.delete(steamId);
	}

	/** Map change: sessions survive, nothing is emitted (§4.5). */
	mapChange(map: string): void {
		for (const steamId of this.state.sessions.keys()) {
			this.flushCounters(steamId);
		}
		this.map = map;
	}

	/** TitanAPI_AddCounter. */
	counter(steamId: string, key: string, delta: number): void {
		const map = this.counters.get(steamId) ?? new Map<string, number>();
		map.set(key, (map.get(key) ?? 0) + delta);
		this.counters.set(steamId, map);
	}

	/** Turn pending counters into one `counters.delta` event per player. */
	flushCounters(steamId?: string, window?: { from: number; to: number }): void {
		const ids = steamId ? [steamId] : [...this.counters.keys()];
		for (const id of ids) {
			const map = this.counters.get(id);
			if (!map || map.size === 0) {
				continue;
			}
			const to = window?.to ?? this.now();
			this.emit("counters.delta", id, {
				counters: [...map].map(([key, delta]) => ({ delta, key })),
				from: window?.from ?? to - 15,
				to,
			});
			this.counters.delete(id);
		}
	}

	envelope(row: OutboxRow) {
		return {
			id: this.eventId(row.seq),
			occurredAt: row.occurredAt,
			payload: row.payload,
			prevSeq: row.prevSeq,
			seq: row.seq,
			sessionId: row.sessionId,
			steamId: row.steamId,
			type: row.type,
			v: row.v,
		};
	}

	batchBody(rows: readonly OutboxRow[]) {
		return {
			events: rows.map((r) => this.envelope(r)),
			server: {
				bootId: this.state.bootId,
				installId: this.state.installId,
				map: this.map,
				pluginVersion: this.pluginVersion,
			},
		};
	}

	async postBatch(
		body: unknown
	): Promise<{ body: BatchResponse | null; status: number }> {
		const res = await this.request("POST", "/events:batch", body);
		const text = await res.text();
		let json: unknown = null;
		try {
			json = JSON.parse(text);
		} catch {
			json = null;
		}
		return {
			body: res.status === 200 ? (json as BatchResponse) : null,
			status: res.status,
		};
	}

	private ack(response: BatchResponse, results: Map<string, EventResult>) {
		for (const r of response.results) {
			results.set(r.id, r);
			const row = this.state.outbox.find((o) => this.eventId(o.seq) === r.id);
			if (!row) {
				continue;
			}
			if (r.status === "retry") {
				row.attempts += 1;
			} else {
				this.state.outbox = this.state.outbox.filter((o) => o !== row);
			}
		}
	}

	/** Send ready rows like the sync worker does; delete acked rows. */
	async flush(options: FlushOptions = {}): Promise<FlushResult> {
		let rows = this.state.outbox.filter(options.only ?? (() => true));
		rows = [...rows].sort((a, b) => a.seq - b.seq);
		if (options.order === "reverse") {
			rows.reverse();
		}
		const size = options.split ?? Math.max(rows.length, 1);
		const chunks: OutboxRow[][] = [];
		for (let i = 0; i < rows.length; i += size) {
			chunks.push(rows.slice(i, i + size));
		}
		const responses: FlushResult["responses"] = [];
		const results = new Map<string, EventResult>();
		for (const chunk of chunks) {
			// biome-ignore lint/performance/noAwaitInLoops: batches are sequential like the plugin's single lane
			const replies = await this.sendChunk(this.batchBody(chunk), options);
			responses.push(...replies);
			if (options.dropResponse) {
				continue;
			}
			for (const reply of replies) {
				if (reply.body) {
					this.ack(reply.body, results);
				}
			}
		}
		return { responses, results };
	}

	private async sendChunk(
		body: unknown,
		options: FlushOptions
	): Promise<{ body: BatchResponse | null; status: number }[]> {
		if (options.concurrent && options.concurrent > 1) {
			// Copies racing past the one-batch-per-install lease (as after a lease
			// expired) exercise the GameEvent unique index; `singleFlight` tests
			// cover the lease itself.
			const prev = batchTuning.singleFlight;
			batchTuning.singleFlight = options.singleFlight ?? false;
			try {
				return await Promise.all(
					Array.from({ length: options.concurrent }, () => this.postBatch(body))
				);
			} finally {
				batchTuning.singleFlight = prev;
			}
		}
		const replies = [await this.postBatch(body)];
		if (options.duplicate) {
			replies.push(await this.postBatch(body));
		}
		return replies;
	}

	/** Flush until nothing is left or `max` rounds passed (retries resolve GAPs). */
	async drain(max = 5): Promise<FlushResult[]> {
		const out: FlushResult[] = [];
		for (let i = 0; i < max && this.state.outbox.length > 0; i += 1) {
			// biome-ignore lint/performance/noAwaitInLoops: each round depends on the previous acks
			out.push(await this.flush());
		}
		return out;
	}

	/** Heartbeat with the current player list (corroborates presence, §5.4). */
	async heartbeat(extraPlayers = 0): Promise<Response> {
		const steamIds = [...this.state.sessions.keys()];
		return await this.request("POST", "/heartbeat", {
			hostname: "Sim",
			map: this.map,
			playerList: steamIds.map((steamId) => ({ steamId, team: 2 })),
			players: steamIds.length + extraPlayers,
			slots: 32,
		});
	}

	async snapshot(
		steamId: string,
		options: { etag?: string; sections?: string[] } = {}
	) {
		const q = options.sections ? `?sections=${options.sections.join(",")}` : "";
		const res = await this.request(
			"GET",
			`/players/${steamId}/snapshot${q}`,
			undefined,
			options.etag ? { "if-none-match": options.etag } : {}
		);
		const text = await res.text();
		return {
			body: text ? (JSON.parse(text) as Record<string, unknown>) : null,
			etag: res.headers.get("etag"),
			status: res.status,
		};
	}

	async revs(steamIds: string[]) {
		const res = await this.request("POST", "/players:revs", { steamIds });
		return (await res.json()) as {
			revs: Record<string, Record<string, string>>;
		};
	}

	/** A copied SQLite file: same install id and seq state, new boot. */
	cloneInstall(): SimServer {
		const copy: SimState = {
			bootId: randomUUID(),
			chain: new Map(this.state.chain),
			installId: this.state.installId,
			nextSeq: this.state.nextSeq,
			outbox: this.state.outbox.map((r) => ({ ...r })),
			sessions: new Map(this.state.sessions),
		};
		return new SimServer(this.app, this.serverId, this.token, copy);
	}

	/** A plugin restart: same SQLite state, new boot id. */
	reboot(): void {
		this.state.bootId = randomUUID();
	}
}

/** Register a GameServer + token and return a simulator bound to it. */
export async function createSimServer(
	app: App,
	options: {
		address?: string;
		devSteamIds?: string[];
		name?: string;
		tags?: string[];
		trust?: Trust;
	} = {}
): Promise<SimServer> {
	addressCounter += 1;
	const server = await GameServerModel.create({
		address:
			options.address ??
			`10.0.${Math.floor(addressCounter / 250)}.${addressCounter % 250}:27015`,
		alias: options.name ?? `Sim ${addressCounter}`,
		devSteamIds: options.devSteamIds ?? [],
		tags: options.tags ?? [],
		trust: options.trust ?? "official",
	});
	const token = await rotateServerToken(server._id);
	if (!token) {
		throw new Error("createSimServer: token rotation failed");
	}
	return new SimServer(app, String(server._id), token);
}
