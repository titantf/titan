import { beforeEach, describe, expect, test } from "bun:test";

import {
	BACKOFF_BASE_MS,
	BACKOFF_MAX_MS,
	backoffDelay,
	FATAL_CLOSE_CODES,
	GATEWAY_URL,
	HELLO_TIMEOUT_MS,
	Intent,
	Op,
	RESUME_CLOSE_CODE,
	withGatewayQuery,
} from "../src/presence-gateway";
import { Harness, RESUME_URL, TOKEN } from "./gateway-harness";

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
		h.advance(HELLO_TIMEOUT_MS - 1);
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

	test("a resume address that stays away gives way to a new session", () => {
		h.goOnline();
		for (let i = 0; i < 5; i += 1) {
			h.socket.serverClose(1006);
			h.advanceToReconnect();
			expect(h.socket.url).toBe(withGatewayQuery(RESUME_URL));
		}
		h.socket.serverClose(1006);
		h.advanceToReconnect();
		expect(h.socket.url).toBe(GATEWAY_URL);
		h.socket.receive({ d: { heartbeat_interval: 40_000 }, op: Op.Hello });
		expect(h.socket.ops()).toEqual([Op.Identify]);
	});

	test("an unexpected close resumes; 4007 and 4009 start a new session", () => {
		h.goOnline();
		h.socket.serverClose(1006);
		h.advanceToReconnect();
		h.socket.receive({ d: { heartbeat_interval: 40_000 }, op: Op.Hello });
		expect(h.socket.ops()).toEqual([Op.Resume]);
		h.socket.serverClose(4009, "Session timed out");
		h.advanceToReconnect();
		expect(h.socket.url).toBe(GATEWAY_URL);
		h.socket.receive({ d: { heartbeat_interval: 40_000 }, op: Op.Hello });
		expect(h.socket.ops()).toEqual([Op.Identify]);
	});
});

describe("a connection that never says HELLO", () => {
	test("is given up and made again, longer apart each time", () => {
		h.randomValue = 0;
		const silent = h.socket;
		h.advance(HELLO_TIMEOUT_MS - 1);
		expect(silent.closedWith).toBeNull();
		h.advance(1);
		expect(silent.closedWith?.code).toBe(RESUME_CLOSE_CODE);
		expect(h.logs.at(-1)).toContain("no HELLO");
		h.advance(BACKOFF_BASE_MS);
		expect(h.sockets).toHaveLength(2);
		h.advance(HELLO_TIMEOUT_MS + BACKOFF_BASE_MS);
		expect(h.sockets).toHaveLength(2);
		h.advance(BACKOFF_BASE_MS);
		expect(h.sockets).toHaveLength(3);
		h.goOnline();
		expect(h.client.connected).toBe(true);
	});

	test("a silent resume address gives way to a new session", () => {
		h.goOnline();
		h.socket.serverClose(1006);
		h.advance(10 * (HELLO_TIMEOUT_MS + BACKOFF_MAX_MS));
		expect(h.sockets[1]?.url).toBe(withGatewayQuery(RESUME_URL));
		expect(h.socket.url).toBe(GATEWAY_URL);
	});

	test("one that says HELLO but never answers the login is given up too", () => {
		h.randomValue = 0;
		const hello = { d: { heartbeat_interval: 40_000 }, op: Op.Hello };
		h.socket.receive(hello);
		h.advance(0);
		// The heartbeats work, so nothing else finds it.
		h.socket.receive({ op: Op.HeartbeatAck });
		const silent = h.socket;
		h.advance(HELLO_TIMEOUT_MS);
		expect(silent.closedWith?.code).toBe(RESUME_CLOSE_CODE);
		expect(h.logs.at(-1)).toContain("no READY");
		h.advance(BACKOFF_BASE_MS);
		expect(h.sockets).toHaveLength(2);
		// The same for a RESUME without an answer.
		h.goOnline();
		h.socket.serverClose(1006);
		h.advance(BACKOFF_BASE_MS);
		h.socket.receive(hello);
		h.advance(HELLO_TIMEOUT_MS + 2 * BACKOFF_BASE_MS);
		expect(h.sockets).toHaveLength(4);
		h.socket.receive(hello);
		h.socket.receive({ d: {}, op: Op.Dispatch, s: 2, t: "RESUMED" });
		h.advance(HELLO_TIMEOUT_MS);
		expect(h.sockets).toHaveLength(4);
		expect(h.client.connected).toBe(true);
	});

	test("one that said HELLO in time is kept", () => {
		h.goOnline(10 * HELLO_TIMEOUT_MS);
		h.advance(2 * HELLO_TIMEOUT_MS);
		expect(h.sockets).toHaveLength(1);
		expect(h.client.connected).toBe(true);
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

describe("privileged intents refused (4014)", () => {
	const asked =
		Intent.GuildMembers + Intent.MessageContent + Intent.GuildMessages;

	test("connects again without them, says which, and is not fatal", () => {
		const refused: number[][] = [];
		h = new Harness({
			intents: asked,
			onIntentsRefused: (dropped) => refused.push(dropped),
		});
		h.client.start();
		h.socket.receive({ d: { heartbeat_interval: 40_000 }, op: Op.Hello });
		expect(
			(h.socket.sent[0]?.d as { intents?: number } | undefined)?.intents
		).toBe(asked);
		h.socket.serverClose(4014, "Disallowed intent(s).");
		expect(h.fatals).toEqual([]);
		expect(refused).toEqual([[Intent.GuildMembers, Intent.MessageContent]]);
		expect(h.client.intents).toBe(Intent.GuildMessages);
		h.advanceToReconnect();
		expect(h.sockets).toHaveLength(2);
		h.socket.receive({ d: { heartbeat_interval: 40_000 }, op: Op.Hello });
		const identify = h.socket.sent.find((frame) => frame.op === Op.Identify);
		expect((identify?.d as { intents?: number } | undefined)?.intents).toBe(
			Intent.GuildMessages
		);
	});

	test("a second 4014 without privileged intents is fatal", () => {
		h = new Harness({ intents: asked });
		h.client.start();
		h.socket.serverClose(4014);
		h.advanceToReconnect();
		h.socket.serverClose(4014);
		expect(h.fatals).toEqual([
			{ code: 4014, reason: FATAL_CLOSE_CODES.get(4014) as string },
		]);
		expect(h.logs.join("\n")).not.toContain(TOKEN);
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
