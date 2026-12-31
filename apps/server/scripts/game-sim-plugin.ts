// One game server's titan-api plugin: outbox, batches and snapshots, with
// network faults.
import { randomUUID } from "node:crypto";
import {
	type BatchResponse,
	type EventResult,
	LIMITS,
} from "@hype/game-contract";
import { sleep } from "bun";

import { rand } from "./game-sim-options";

/* --------------------------------- the plugin -------------------------------- */

interface Row {
	attempts: number;
	notBefore: number;
	occurredAt: number;
	payload: Record<string, unknown>;
	prevSeq: number | null;
	seq: number;
	sessionId: string | null;
	steamId: string | null;
	type: string;
}

export type Chaos =
	"none" | "lostResponse" | "duplicate" | "concurrent" | "reverse" | "oddEven";

interface BoxStats {
	batches: number;
	httpErrors: number;
	networkErrors: number;
	statuses: Record<string, number>;
}

class NetworkError extends Error {}

/** One titan-api instance (one TF2 server box) talking HTTP to the API. */
export class PluginBox {
	bootId = randomUUID();
	readonly chain = new Map<string, number>();
	readonly counters = new Map<string, Map<string, number>>();
	readonly installId = randomUUID();
	map = "pl_upward";
	nextSeq = 1;
	outbox: Row[] = [];
	/** Bodies of acknowledged batches (for the stale-replay check). */
	readonly sentBodies: unknown[] = [];
	readonly sessions = new Map<string, string>();
	readonly stats: BoxStats = {
		batches: 0,
		httpErrors: 0,
		networkErrors: 0,
		statuses: {},
	};
	/** Terminal status per event id (first terminal answer). */
	readonly terminal = new Map<string, EventResult>();

	readonly baseUrl: () => string;
	readonly name: string;
	readonly token: string;

	constructor(name: string, token: string, baseUrl: () => string) {
		this.name = name;
		this.token = token;
		this.baseUrl = baseUrl;
	}

	eventId(seq: number) {
		return `${this.installId}:${seq}`;
	}

	get emitted() {
		return this.nextSeq - 1;
	}

	push(
		type: string,
		steamId: string | null,
		payload: Record<string, unknown>,
		occurredAt: number
	): Row {
		const seq = this.nextSeq;
		this.nextSeq += 1;
		const key = steamId ?? "";
		const row: Row = {
			attempts: 0,
			notBefore: 0,
			occurredAt,
			payload,
			prevSeq: this.chain.get(key) ?? null,
			seq,
			sessionId: steamId ? (this.sessions.get(steamId) ?? null) : null,
			steamId,
			type,
		};
		this.chain.set(key, seq);
		this.outbox.push(row);
		return row;
	}

	connect(steamId: string, name: string, at: number, team: number) {
		const sessionId = this.eventId(this.nextSeq);
		this.sessions.set(steamId, sessionId);
		this.push(
			"session.start",
			steamId,
			{ country: "SG", ip: "127.0.0.1", map: this.map, name, sessionId, team },
			at
		);
	}

	disconnect(steamId: string, at: number, sessionSeconds: number) {
		const sessionId = this.sessions.get(steamId);
		if (!sessionId) {
			return;
		}
		this.push(
			"session.end",
			steamId,
			{
				map: this.map,
				reason: "Disconnect by user.",
				sessionId,
				sessionSeconds,
			},
			at
		);
		this.sessions.delete(steamId);
	}

	addCounter(steamId: string, key: string, delta: number) {
		const map = this.counters.get(steamId) ?? new Map<string, number>();
		map.set(key, (map.get(key) ?? 0) + delta);
		this.counters.set(steamId, map);
	}

	flushCounters(steamId: string, from: number, to: number) {
		const map = this.counters.get(steamId);
		if (!map || map.size === 0) {
			return;
		}
		this.push(
			"counters.delta",
			steamId,
			{
				counters: [...map].map(([key, delta]) => ({ delta, key })),
				from,
				to,
			},
			to
		);
		this.counters.delete(steamId);
	}

	async request(
		method: string,
		path: string,
		body?: unknown,
		headers: Record<string, string> = {}
	): Promise<Response> {
		try {
			return await fetch(`${this.baseUrl()}/api/game/v1${path}`, {
				body: body === undefined ? undefined : JSON.stringify(body),
				headers: {
					authorization: `Bearer ${this.token}`,
					...(body === undefined ? {} : { "content-type": "application/json" }),
					...headers,
				},
				method,
			});
		} catch (error) {
			throw new NetworkError(String(error), { cause: error });
		}
	}

	async heartbeat(players: string[]) {
		const res = await this.request("POST", "/heartbeat", {
			hostname: this.name,
			map: this.map,
			playerList: players.map((steamId) => ({ steamId, team: 2 })),
			players: players.length,
			slots: 32,
		});
		return res.status;
	}

	async snapshot(steamId: string, etag?: string) {
		const res = await this.request(
			"GET",
			`/players/${steamId}/snapshot`,
			undefined,
			etag ? { "if-none-match": etag } : {}
		);
		const text = await res.text();
		return {
			body: text ? (JSON.parse(text) as Record<string, unknown>) : null,
			etag: res.headers.get("etag"),
			status: res.status,
		};
	}

	private body(rows: readonly Row[]) {
		return {
			events: rows.map((r) => ({
				id: this.eventId(r.seq),
				occurredAt: r.occurredAt,
				payload: r.payload,
				prevSeq: r.prevSeq,
				seq: r.seq,
				sessionId: r.sessionId,
				steamId: r.steamId,
				type: r.type,
				v: 1,
			})),
			server: {
				bootId: this.bootId,
				installId: this.installId,
				map: this.map,
				pluginVersion: "3.1.0.1",
			},
		};
	}

	private backoff(rows: readonly Row[]) {
		for (const r of rows) {
			r.attempts += 1;
			// Full jitter, capped low so the simulation stays fast.
			r.notBefore =
				Date.now() + Math.floor(rand() * Math.min(400, 25 * 2 ** r.attempts));
		}
	}

	private ack(response: BatchResponse) {
		for (const r of response.results) {
			this.stats.statuses[r.status] = (this.stats.statuses[r.status] ?? 0) + 1;
			const row = this.outbox.find((o) => this.eventId(o.seq) === r.id);
			if (r.status === "retry") {
				if (row) {
					row.attempts += 1;
					row.notBefore = Date.now() + Math.min(r.retryAfterMs ?? 100, 300);
				}
				continue;
			}
			if (r.status !== "duplicate" && !this.terminal.has(r.id)) {
				this.terminal.set(r.id, r);
			}
			if (r.status === "duplicate" && r.original && !this.terminal.has(r.id)) {
				this.terminal.set(r.id, { ...r, status: r.original });
			}
			if (row) {
				this.outbox = this.outbox.filter((o) => o !== row);
			}
		}
	}

	private async post(
		rows: readonly Row[],
		ackIt = true
	): Promise<BatchResponse | null> {
		const body = this.body(rows);
		this.stats.batches += 1;
		let res: Response;
		try {
			res = await this.request("POST", "/events:batch", body);
		} catch (error) {
			if (!(error instanceof NetworkError)) {
				throw error;
			}
			this.stats.networkErrors += 1;
			this.backoff(rows);
			return null;
		}
		if (res.status !== 200) {
			this.stats.httpErrors += 1;
			await res.text();
			if (res.status === 401 || res.status === 403) {
				throw new Error(`${this.name}: auth failed (${res.status})`);
			}
			this.backoff(rows);
			return null;
		}
		const json = (await res.json()) as BatchResponse;
		if (ackIt) {
			this.sentBodies.push(body);
			this.ack(json);
		}
		return json;
	}

	/** One sync-worker round with an optional fault. */
	async sync(chaos: Chaos = "none"): Promise<void> {
		const now = Date.now();
		const rows = this.outbox
			.filter((r) => r.notBefore <= now)
			.sort((a, b) => a.seq - b.seq)
			.slice(0, LIMITS.maxEventsPerBatch);
		if (rows.length === 0) {
			return;
		}
		switch (chaos) {
			case "lostResponse":
				// Applied on the server, response lost (timeout): rows stay queued.
				await this.post(rows, false);
				return;
			case "duplicate":
				await this.post(rows);
				await this.post(rows);
				return;
			case "concurrent":
				// A timed-out request still in flight while the worker re-sends.
				await Promise.all([this.post(rows), this.post(rows), this.post(rows)]);
				return;
			case "reverse":
				await this.post([...rows].reverse());
				return;
			case "oddEven":
				// Successors before predecessors: chain gaps answered `retry`.
				await this.post(rows.filter((r) => r.seq % 2 === 1));
				await this.post(rows.filter((r) => r.seq % 2 === 0));
				return;
			default:
				await this.post(rows);
		}
	}

	async drain(maxRounds = 200): Promise<void> {
		for (let i = 0; i < maxRounds && this.outbox.length > 0; i += 1) {
			// biome-ignore lint/performance/noAwaitInLoops: one lane, each round depends on the previous acks
			await this.sync();
			if (this.outbox.length > 0) {
				const wait = Math.max(
					0,
					Math.min(...this.outbox.map((r) => r.notBefore)) - Date.now()
				);
				await sleep(Math.min(wait, 500));
			}
		}
	}
}
