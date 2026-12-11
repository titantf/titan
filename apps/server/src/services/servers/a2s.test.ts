// A2S protocol: reply parsers, split packets, the challenge handshake and a
// local fake server that answers, splits, or stays silent.
import { afterEach, describe, expect, test } from "bun:test";
import type { Socket } from "node:dgram";
import { createSocket } from "node:dgram";

import { queryStatus } from "./a2s";
import {
	challengeOf,
	parseInfo,
	parsePlayers,
	playersRequest,
	ReplyAssembler,
} from "./a2s-parse";

const s = (v: string) => Buffer.from(`${v}\0`, "utf8");
const long = (n: number) => {
	const b = Buffer.alloc(4);
	b.writeInt32LE(n);
	return b;
};
const float = (n: number) => {
	const b = Buffer.alloc(4);
	b.writeFloatLE(n);
	return b;
};
const HEADER = long(-1);

const infoPayload = (visibility = 0) =>
	Buffer.concat([
		Buffer.from([0x49, 17]),
		s("Titan #1"),
		s("pl_upward"),
		s("tf"),
		s("Team Fortress"),
		Buffer.from([0xb8, 0x01, 9, 24, 1, 0x64, 0x6c, visibility, 1]),
		s("9876543"),
	]);

const playersPayload = (rows: [string, number, number][]) =>
	Buffer.concat([
		Buffer.from([0x44, rows.length]),
		...rows.flatMap(([name, score, duration]) => [
			Buffer.from([0]),
			s(name),
			long(score),
			float(duration),
		]),
	]);

/** Split a reply (with its 0xFFFFFFFF header) into Source split packets. */
function split(reply: Buffer, size: number, id = 7): Buffer[] {
	const parts: Buffer[] = [];
	for (let i = 0; i < reply.length; i += size) {
		parts.push(reply.subarray(i, i + size));
	}
	return parts.map((part, n) =>
		Buffer.concat([
			long(-2),
			long(id),
			Buffer.from([parts.length, n]),
			Buffer.from([0xe0, 0x04]),
			part,
		])
	);
}

describe("A2S parsers", () => {
	test("A2S_INFO reads the password flag from the visibility byte", () => {
		expect(parseInfo(infoPayload(1))).toMatchObject({
			bots: 1,
			locked: true,
			map: "pl_upward",
			maxPlayers: 24,
			name: "Titan #1",
			players: 9,
			version: "9876543",
		});
		expect(parseInfo(infoPayload(0)).locked).toBe(false);
	});

	test("A2S_PLAYER: names, scores, whole seconds; connecting rows and a truncated tail are skipped", () => {
		const payload = playersPayload([
			["Alice", 12, 600.7],
			["", 0, 3],
			["Bob", -1, 59.2],
		]);
		expect(parsePlayers(payload)).toEqual([
			{ duration: 600, name: "Alice", score: 12 },
			{ duration: 59, name: "Bob", score: -1 },
		]);
		const truncated = Buffer.concat([
			Buffer.from([0x44, 2, 0]),
			s("Carol"),
			long(5),
			float(10),
			Buffer.from([0]),
			s("Dan"),
			Buffer.from([1, 2]),
		]);
		expect(parsePlayers(truncated)).toEqual([
			{ duration: 10, name: "Carol", score: 5 },
		]);
		expect(() => parsePlayers(Buffer.from([0x49, 0]))).toThrow();
	});

	test("challenge replies are recognised and requests carry the challenge", () => {
		const challenge = Buffer.from([1, 2, 3, 4]);
		expect(
			challengeOf(Buffer.concat([Buffer.from([0x41]), challenge]))
		).toEqual(challenge);
		expect(challengeOf(infoPayload())).toBeNull();
		expect(playersRequest()).toEqual(
			Buffer.from([255, 255, 255, 255, 0x55, 255, 255, 255, 255])
		);
		expect(playersRequest(challenge).subarray(5)).toEqual(challenge);
	});

	test("split replies are reassembled in any order; compressed or malformed ones fail", () => {
		const reply = Buffer.concat([HEADER, playersPayload([["Alice", 3, 30]])]);
		const parts = split(reply, 8);
		expect(parts.length).toBeGreaterThan(2);
		const assembler = new ReplyAssembler();
		const shuffled = [...parts].reverse();
		const results = shuffled.map((p) => assembler.push(p));
		expect(results.slice(0, -1).every((r) => r === null)).toBe(true);
		expect(parsePlayers(results.at(-1) as Buffer)).toEqual([
			{ duration: 30, name: "Alice", score: 3 },
		]);
		const compressed = Buffer.concat([
			long(-2),
			long(-5),
			Buffer.from([2, 0, 0, 0]),
		]);
		expect(() => new ReplyAssembler().push(compressed)).toThrow("Compressed");
		const bad = Buffer.concat([long(-2), long(1), Buffer.from([2, 5, 0, 0])]);
		expect(() => new ReplyAssembler().push(bad)).toThrow("Malformed");
		expect(new ReplyAssembler().push(Buffer.from([1, 2]))).toBeNull();
	});
});

/* -------------------------------- fake server ------------------------------ */

interface Fake {
	port: number;
	received: Buffer[];
	socket: Socket;
}

const fakes: Fake[] = [];

afterEach(() => {
	for (const f of fakes.splice(0)) {
		f.socket.close();
	}
});

/**
 * A local A2S server: demands a challenge for A2S_INFO and A2S_PLAYER (as
 * current TF2 servers do), answers A2S_PLAYER as split packets, or stays
 * silent when `silent`.
 */
async function startFake(options: { silent?: boolean } = {}): Promise<Fake> {
	const socket = createSocket("udp4");
	const fake: Fake = { port: 0, received: [], socket };
	const challenge = Buffer.from([9, 8, 7, 6]);
	socket.on("message", (msg, rinfo) => {
		fake.received.push(msg);
		if (options.silent) {
			return;
		}
		const send = (b: Buffer) => socket.send(b, rinfo.port, rinfo.address);
		const kind = msg.readUInt8(4);
		const tail = msg.subarray(msg.length - 4);
		if (!tail.equals(challenge)) {
			send(Buffer.concat([HEADER, Buffer.from([0x41]), challenge]));
			return;
		}
		if (kind === 0x54) {
			send(Buffer.concat([HEADER, infoPayload()]));
		} else if (kind === 0x55) {
			const reply = Buffer.concat([
				HEADER,
				playersPayload([
					["Alice", 7, 125],
					["Bob", 2, 30],
				]),
			]);
			for (const part of split(reply, 16)) {
				send(part);
			}
		}
	});
	await new Promise<void>((resolve) => socket.bind(0, "127.0.0.1", resolve));
	fake.port = socket.address().port;
	fakes.push(fake);
	return fake;
}

describe("queryStatus against a local fake server", () => {
	test("challenge handshake for A2S_INFO and A2S_PLAYER, split player reply", async () => {
		const fake = await startFake();
		const status = await queryStatus(`127.0.0.1:${fake.port}`, {
			players: true,
		});
		expect(status.ok).toBe(true);
		if (!status.ok) {
			return;
		}
		expect(status.info).toMatchObject({ map: "pl_upward", players: 9 });
		expect(status.players).toEqual([
			{ duration: 125, name: "Alice", score: 7 },
			{ duration: 30, name: "Bob", score: 2 },
		]);
		expect(status.rttMs).toBeGreaterThanOrEqual(0);
		// INFO without, INFO with challenge, PLAYER without, PLAYER with.
		expect(fake.received).toHaveLength(4);
	});

	test("A2S_PLAYER is only sent when asked for", async () => {
		const fake = await startFake();
		const status = await queryStatus(`127.0.0.1:${fake.port}`);
		expect(status.ok && status.players).toBeNull();
		expect(fake.received.every((m) => m[4] === 0x54)).toBe(true);
	});

	test("a server that stops answering is a miss, never a throw", async () => {
		const fake = await startFake({ silent: true });
		const started = Date.now();
		const status = await queryStatus(`127.0.0.1:${fake.port}`, {
			timeoutMs: 200,
		});
		expect(status).toEqual({ error: "A2S timeout", ok: false });
		expect(Date.now() - started).toBeLessThan(2000);
		expect(await queryStatus("not an address")).toMatchObject({ ok: false });
	});
});
