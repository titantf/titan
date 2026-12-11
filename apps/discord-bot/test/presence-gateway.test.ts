// biome-ignore-all lint/style/noExcessiveClassesPerFile: the fake socket and the harness that drives it are one test fixture

import { beforeEach, describe, expect, test } from "bun:test";
import type {
	GatewayDeps,
	GatewayOptions,
	SocketLike,
	TimerHandle,
} from "../src/presence-gateway";
import {
	BACKOFF_BASE_MS,
	BACKOFF_MAX_MS,
	backoffDelay,
	FATAL_CLOSE_CODES,
	GATEWAY_URL,
	GatewayClient,
	Intent,
	Op,
	RESUME_CLOSE_CODE,
	withGatewayQuery,
} from "../src/presence-gateway";

const TOKEN = "MTIzNDU2Nzg5MDEyMzQ1Njc4.fake-token.do-not-log";
const RESUME_URL = "wss://gateway-us-east1-b.discord.gg";

class FakeSocket implements SocketLike {
	onopen: SocketLike["onopen"] = null;
	onmessage: SocketLike["onmessage"] = null;
	onclose: SocketLike["onclose"] = null;
	onerror: SocketLike["onerror"] = null;
	readonly sent: Array<{ op: number; d?: unknown }> = [];
	closedWith: { code?: number; reason?: string } | null = null;
	readonly url: string;

	constructor(url: string) {
		this.url = url;
	}

	send(data: string): void {
		this.sent.push(JSON.parse(data));
	}

	close(code?: number, reason?: string): void {
		this.closedWith = { code, reason };
	}

	/** Discord sends a frame. */
	receive(payload: object): void {
		this.onmessage?.({ data: JSON.stringify(payload) });
	}

	/** Discord (or the network) closes the socket. */
	serverClose(code: number, reason = ""): void {
		this.onclose?.({ code, reason });
	}

	ops(): number[] {
		return this.sent.map((frame) => frame.op);
	}
}

interface FakeTimer {
	at: number;
	fn: () => void;
	id: number;
}

class Harness {
	now = 0;
	nextId = 1;
	timers: FakeTimer[] = [];
	sockets: FakeSocket[] = [];
	logs: string[] = [];
	fatals: Array<{ code: number; reason: string }> = [];
	randomValue = 0.5;
	readonly client: GatewayClient;

	constructor(options: Partial<GatewayOptions> = {}) {
		const deps: GatewayDeps = {
			clearTimeout: (handle) => {
				const id = handle as unknown as number;
				this.timers = this.timers.filter((timer) => timer.id !== id);
			},
			createSocket: (url) => {
				const socket = new FakeSocket(url);
				this.sockets.push(socket);
				return socket;
			},
			fatal: (code, reason) => this.fatals.push({ code, reason }),
			log: (line) => this.logs.push(line),
			random: () => this.randomValue,
			setTimeout: (fn, ms) => {
				const id = this.nextId;
				this.nextId += 1;
				this.timers.push({ at: this.now + ms, fn, id });
				return id as unknown as TimerHandle;
			},
		};
		this.client = new GatewayClient(
			{ activity: { name: "titan.tf", type: 0 }, token: TOKEN, ...options },
			deps
		);
	}

	get socket(): FakeSocket {
		const socket = this.sockets.at(-1);
		if (!socket) {
			throw new Error("no socket yet");
		}
		return socket;
	}

	/** Moves the fake clock forward, running every timer that falls due. */
	advance(ms: number): void {
		const end = this.now + ms;
		for (;;) {
			const [due] = this.timers
				.filter((timer) => timer.at <= end)
				.sort((a, b) => a.at - b.at);
			if (!due) {
				break;
			}
			this.timers = this.timers.filter((timer) => timer.id !== due.id);
			this.now = due.at;
			due.fn();
		}
		this.now = end;
	}

	/** HELLO then READY: a fresh, online session. */
	goOnline(interval = 40_000): void {
		this.socket.receive({ d: { heartbeat_interval: interval }, op: Op.Hello });
		this.socket.receive({
			d: { resume_gateway_url: RESUME_URL, session_id: "session-1" },
			op: Op.Dispatch,
			s: 1,
			t: "READY",
		});
	}
}

let h: Harness;

beforeEach(() => {
	h = new Harness();
	h.client.start();
});

describe("connecting and identifying", () => {
	test("opens the v10 JSON gateway and sends IDENTIFY after HELLO", () => {
		expect(h.socket.url).toBe(GATEWAY_URL);
		expect(h.socket.sent).toEqual([]);
		h.socket.receive({ d: { heartbeat_interval: 41_250 }, op: Op.Hello });
		const [identify] = h.socket.sent;
		expect(identify?.op).toBe(Op.Identify);
		expect(identify?.d).toEqual({
			intents: 0,
			presence: {
				activities: [{ name: "titan.tf", type: 0 }],
				afk: false,
				since: null,
				status: "online",
			},
			properties: {
				browser: "titan-presence",
				device: "titan-presence",
				os: "linux",
			},
			token: TOKEN,
		});
	});

	test("asks for the intents it is given, DIRECT_MESSAGES only for the DM help", () => {
		expect(Intent.DirectMessages).toBe(4096);
		const dm = new Harness({ intents: Intent.DirectMessages });
		dm.client.start();
		dm.socket.receive({ d: { heartbeat_interval: 41_250 }, op: Op.Hello });
		expect(dm.socket.sent[0]?.d).toMatchObject({ intents: 4096 });
	});

	test("hands every dispatch to onEvent, after READY is handled; a throw is contained", () => {
		const events: string[] = [];
		const ev = new Harness({
			onEvent: (type, data) => {
				events.push(`${type}:${JSON.stringify(data)}`);
				if (type === "MESSAGE_CREATE") {
					throw new Error(`secret ${TOKEN}`);
				}
			},
		});
		ev.client.start();
		ev.goOnline();
		expect(ev.client.connected).toBe(true);
		ev.socket.receive({
			d: { id: "1" },
			op: Op.Dispatch,
			s: 2,
			t: "MESSAGE_CREATE",
		});
		expect(events.map((e) => e.split(":")[0])).toEqual([
			"READY",
			"MESSAGE_CREATE",
		]);
		expect(ev.logs.at(-1)).toBe("presence: handling MESSAGE_CREATE failed");
		expect(ev.logs.join("\n")).not.toContain(TOKEN);
	});

	test("is connected only after READY", () => {
		expect(h.client.connected).toBe(false);
		h.socket.receive({ d: { heartbeat_interval: 40_000 }, op: Op.Hello });
		expect(h.client.connected).toBe(false);
		h.goOnline();
		expect(h.client.connected).toBe(true);
	});

	test("never logs the token, whatever happens", () => {
		h.goOnline();
		h.socket.receive({ op: Op.Reconnect });
		h.advance(0);
		h.socket.receive({ d: { heartbeat_interval: 40_000 }, op: Op.Hello });
		h.socket.receive({ d: false, op: Op.InvalidSession });
		h.advance(10_000);
		h.socket.serverClose(4004, "Authentication failed.");
		expect(h.logs.length).toBeGreaterThan(3);
		for (const line of h.logs) {
			expect(line).not.toContain(TOKEN);
			expect(line).not.toContain("fake-token");
		}
		for (const fatal of h.fatals) {
			expect(fatal.reason).not.toContain(TOKEN);
		}
	});
});

describe("heartbeats", () => {
	test("first beat after interval x jitter, then every interval, with the last seq", () => {
		h.randomValue = 0.25;
		h.goOnline(40_000);
		const beats = () => h.socket.sent.filter((f) => f.op === Op.Heartbeat);
		h.advance(9999);
		expect(beats()).toHaveLength(0);
		h.advance(1);
		expect(beats()).toEqual([{ d: 1, op: Op.Heartbeat }]);
		h.socket.receive({ op: Op.HeartbeatAck });
		h.socket.receive({ d: {}, op: Op.Dispatch, s: 7, t: "GUILD_CREATE" });
		h.advance(39_999);
		expect(beats()).toHaveLength(1);
		h.advance(1);
		expect(beats()).toEqual([
			{ d: 1, op: Op.Heartbeat },
			{ d: 7, op: Op.Heartbeat },
		]);
	});

	test("answers a heartbeat request (op 1) at once", () => {
		h.goOnline();
		h.socket.receive({ op: Op.Heartbeat });
		expect(h.socket.ops()).toEqual([Op.Identify, Op.Heartbeat]);
	});

	test("a missing ACK drops the zombie connection and resumes", () => {
		h.randomValue = 0;
		h.goOnline(40_000);
		h.advance(0);
		expect(h.socket.ops()).toEqual([Op.Identify, Op.Heartbeat]);
		const zombie = h.socket;
		h.advance(40_000);
		expect(zombie.closedWith?.code).toBe(RESUME_CLOSE_CODE);
		expect(h.client.connected).toBe(false);
		expect(h.logs.some((line) => line.includes("no heartbeat ACK"))).toBe(true);
		h.advance(BACKOFF_BASE_MS);
		expect(h.sockets).toHaveLength(2);
		expect(h.socket.url).toBe(withGatewayQuery(RESUME_URL));
		// The zombie's late close event changes nothing.
		zombie.serverClose(1006);
		expect(h.sockets).toHaveLength(2);
	});

	test("an ACKed beat keeps the connection", () => {
		h.randomValue = 0;
		h.goOnline(40_000);
		for (let i = 0; i < 5; i += 1) {
			h.advance(i === 0 ? 0 : 40_000);
			h.socket.receive({ op: Op.HeartbeatAck });
		}
		expect(h.sockets).toHaveLength(1);
		expect(h.socket.closedWith).toBeNull();
	});
});

describe("reconnect and resume", () => {
	test("op 7 closes, reconnects to resume_gateway_url and sends RESUME", () => {
		h.goOnline();
		h.socket.receive({ d: {}, op: Op.Dispatch, s: 5, t: "PRESENCE_UPDATE" });
		const first = h.socket;
		first.receive({ op: Op.Reconnect });
		expect(first.closedWith?.code).toBe(RESUME_CLOSE_CODE);
		h.advance(0);
		expect(h.sockets).toHaveLength(2);
		expect(h.socket.url).toBe(`${RESUME_URL}/?v=10&encoding=json`);
		h.socket.receive({ d: { heartbeat_interval: 40_000 }, op: Op.Hello });
		expect(h.socket.sent[0]).toEqual({
			d: { seq: 5, session_id: "session-1", token: TOKEN },
			op: Op.Resume,
		});
		h.socket.receive({ d: {}, op: Op.Dispatch, s: 6, t: "RESUMED" });
		expect(h.client.connected).toBe(true);
	});

	test("old socket timers do not fire after a reconnect", () => {
		h.randomValue = 0;
		h.goOnline(40_000);
		h.socket.receive({ op: Op.Reconnect });
		h.advance(0);
		// Only the new socket exists; nothing beats until its HELLO.
		h.advance(200_000);
		expect(h.socket.sent).toEqual([]);
		expect(h.sockets).toHaveLength(2);
	});

	test("op 9 not resumable: waits 1 to 5 s, then a fresh IDENTIFY", () => {
		h.goOnline();
		h.randomValue = 0.5;
		h.socket.receive({ d: false, op: Op.InvalidSession });
		h.advance(2999);
		expect(h.sockets).toHaveLength(1);
		h.advance(1);
		expect(h.sockets).toHaveLength(2);
		expect(h.socket.url).toBe(GATEWAY_URL);
		h.socket.receive({ d: { heartbeat_interval: 40_000 }, op: Op.Hello });
		expect(h.socket.ops()).toEqual([Op.Identify]);
	});

	test("op 9 resumable: resumes the same session", () => {
		h.goOnline();
		h.socket.receive({ d: true, op: Op.InvalidSession });
		h.advance(5000);
		h.socket.receive({ d: { heartbeat_interval: 40_000 }, op: Op.Hello });
		expect(h.socket.ops()).toEqual([Op.Resume]);
	});

	test("an unexpected close resumes; 4007 and 4009 start a new session", () => {
		h.goOnline();
		h.socket.serverClose(1006);
		h.advance(BACKOFF_MAX_MS * 2);
		h.socket.receive({ d: { heartbeat_interval: 40_000 }, op: Op.Hello });
		expect(h.socket.ops()).toEqual([Op.Resume]);
		h.socket.serverClose(4009, "Session timed out");
		h.advance(BACKOFF_MAX_MS * 2);
		expect(h.socket.url).toBe(GATEWAY_URL);
		h.socket.receive({ d: { heartbeat_interval: 40_000 }, op: Op.Hello });
		expect(h.socket.ops()).toEqual([Op.Identify]);
	});
});

describe("backoff", () => {
	test("doubles from 1 s, caps at 60 s, adds up to 25% jitter", () => {
		const none = () => 0;
		expect(
			[0, 1, 2, 3, 4, 5, 6, 7, 20].map((a) => backoffDelay(a, none))
		).toEqual([1000, 2000, 4000, 8000, 16_000, 32_000, 60_000, 60_000, 60_000]);
		expect(backoffDelay(0, () => 0.999_999)).toBe(1250);
		expect(backoffDelay(10, () => 0.999_999)).toBe(75_000);
	});

	test("failed connects wait longer each time; READY resets the count", () => {
		h.randomValue = 0;
		const waits: number[] = [];
		for (let i = 0; i < 4; i += 1) {
			const before = h.sockets.length;
			h.socket.serverClose(1006);
			const start = h.now;
			while (h.sockets.length === before) {
				h.advance(100);
			}
			waits.push(h.now - start);
		}
		expect(waits).toEqual([1000, 2000, 4000, 8000]);
		expect(h.client.reconnectAttempts).toBe(4);
		h.goOnline();
		expect(h.client.reconnectAttempts).toBe(0);
	});
});

describe("fatal close codes", () => {
	for (const [code, meaning] of FATAL_CLOSE_CODES) {
		// biome-ignore lint/suspicious/noLoopFunc: test bodies run after the beforeEach hook sets h; they must read its current value
		test(`${code} stops with a clear line and does not reconnect`, () => {
			h.goOnline();
			h.socket.serverClose(code, "nope");
			expect(h.fatals).toEqual([{ code, reason: meaning }]);
			expect(
				h.logs.some((line) => line.includes(`FATAL gateway close ${code}`))
			).toBe(true);
			h.advance(BACKOFF_MAX_MS * 10);
			expect(h.sockets).toHaveLength(1);
			expect(h.client.connected).toBe(false);
		});
	}

	test("4004 names the token setting, never the token", () => {
		h.socket.serverClose(4004);
		const line = h.logs.find((l) => l.includes("FATAL")) ?? "";
		expect(line).toContain("DISCORD_BOT_TOKEN");
		expect(line).not.toContain(TOKEN);
	});
});

describe("stop", () => {
	test("closes with 1000, clears timers and never reconnects", () => {
		h.goOnline();
		const { socket } = h;
		h.client.stop();
		expect(socket.closedWith?.code).toBe(1000);
		expect(h.client.connected).toBe(false);
		expect(h.timers).toEqual([]);
		socket.serverClose(1000);
		h.advance(BACKOFF_MAX_MS * 10);
		expect(h.sockets).toHaveLength(1);
		expect(h.fatals).toEqual([]);
	});
});

describe("withGatewayQuery", () => {
	test("adds the version query to a bare resume URL only", () => {
		expect(withGatewayQuery("wss://a.discord.gg")).toBe(
			"wss://a.discord.gg/?v=10&encoding=json"
		);
		expect(withGatewayQuery("wss://a.discord.gg/")).toBe(
			"wss://a.discord.gg/?v=10&encoding=json"
		);
		expect(withGatewayQuery(GATEWAY_URL)).toBe(GATEWAY_URL);
	});
});
