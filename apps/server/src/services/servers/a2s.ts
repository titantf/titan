// Source A2S query client over UDP (A2S_INFO, A2S_PLAYER, A2S_RULES), the
// replacement for xPaw SourceQuery used by legacy load_servers_old.php and
// the liveness source of the live server status (./live-state/poller.ts).
// Read-only: it only sends the three public query packets.
import { createSocket } from "node:dgram";
import { lookup } from "node:dns/promises";
import type { A2SInfo, A2SPlayer } from "./a2s-parse";
import {
	challengeOf,
	infoRequest,
	parseInfo,
	parsePlayers,
	parseRules,
	playersRequest,
	ReplyAssembler,
	rulesRequest,
} from "./a2s-parse";
import { splitAddress } from "./format";

export type { A2SInfo, A2SPlayer } from "./a2s-parse";

/** Default wait for one reply (legacy SourceQuery used 1 s). */
export const A2S_TIMEOUT_MS = 1000;

/**
 * One request/response exchange on a fresh socket. Resolves with the reply
 * payload (after the header, split packets reassembled) and the round trip.
 */
function exchange(
	host: string,
	port: number,
	request: Buffer,
	timeoutMs: number
): Promise<{ payload: Buffer; rttMs: number }> {
	return new Promise((resolve, reject) => {
		const socket = createSocket("udp4");
		const assembler = new ReplyAssembler();
		const started = performance.now();
		let settled = false;
		const done = (error: Error | null, payload?: Buffer) => {
			if (settled) {
				return;
			}
			settled = true;
			clearTimeout(timer);
			socket.close();
			if (error || !payload) {
				reject(error ?? new Error("A2S empty reply"));
				return;
			}
			resolve({ payload, rttMs: Math.round(performance.now() - started) });
		};
		const timer = setTimeout(() => done(new Error("A2S timeout")), timeoutMs);
		socket.on("error", (error) => done(error));
		socket.on("message", (msg, rinfo) => {
			if (rinfo.address !== host || rinfo.port !== port) {
				return; // only the queried server may answer
			}
			try {
				const payload = assembler.push(msg);
				if (payload) {
					done(null, payload);
				}
			} catch (error) {
				done(error as Error);
			}
		});
		socket.send(request, port, host, (error) => {
			if (error) {
				done(error);
			}
		});
	});
}

/**
 * Send `build()`, and once more with the challenge when the server answers
 * S2C_CHALLENGE (A2S_INFO since the 2020 engine update, A2S_PLAYER and
 * A2S_RULES always). `rttMs` is the first round trip (a clean network RTT).
 */
async function withChallenge(
	host: string,
	port: number,
	build: (challenge?: Buffer) => Buffer,
	timeoutMs: number
): Promise<{ payload: Buffer; rttMs: number }> {
	const first = await exchange(host, port, build(), timeoutMs);
	const challenge = challengeOf(first.payload);
	if (!challenge) {
		return first;
	}
	const second = await exchange(host, port, build(challenge), timeoutMs);
	return { payload: second.payload, rttMs: first.rttMs };
}

const resolveHost = async (host: string) =>
	(await lookup(host, { family: 4 })).address;

export type A2SStatus =
	| {
			info: A2SInfo;
			ok: true;
			/** Null when not asked for, or when only A2S_PLAYER failed. */
			players: A2SPlayer[] | null;
			rttMs: number;
	  }
	| { error: string; ok: false };

/**
 * A2S_INFO (and A2S_PLAYER when `players`) of one "host:port". Never throws:
 * an unreachable server is `{ ok: false, error }`.
 */
export async function queryStatus(
	address: string,
	options: { players?: boolean; timeoutMs?: number } = {}
): Promise<A2SStatus> {
	const timeoutMs = options.timeoutMs ?? A2S_TIMEOUT_MS;
	try {
		const { host, port } = splitAddress(address);
		const ip = await resolveHost(host);
		const reply = await withChallenge(ip, port, infoRequest, timeoutMs);
		const info = parseInfo(reply.payload);
		let players: A2SPlayer[] | null = null;
		if (options.players) {
			try {
				const list = await withChallenge(ip, port, playersRequest, timeoutMs);
				players = parsePlayers(list.payload);
			} catch {
				players = null;
			}
		}
		return { info, ok: true, players, rttMs: reply.rttMs };
	} catch (error) {
		return {
			error: (error instanceof Error ? error.message : String(error)).slice(
				0,
				200
			),
			ok: false,
		};
	}
}

export interface A2SResult {
	address: string;
	info: A2SInfo | null;
	nextMap: string | null;
	online: boolean;
}

/** A2S_INFO + the `sm_nextmap` rule of one "host:port" (legacy SourceQuery). Never throws. */
export async function queryServer(
	address: string,
	timeoutMs = A2S_TIMEOUT_MS
): Promise<A2SResult> {
	const status = await queryStatus(address, { timeoutMs });
	if (!status.ok) {
		return { address, info: null, nextMap: null, online: false };
	}
	let nextMap: string | null = null;
	try {
		const { host, port } = splitAddress(address);
		const rules = parseRules(
			(
				await withChallenge(
					await resolveHost(host),
					port,
					rulesRequest,
					timeoutMs
				)
			).payload
		);
		nextMap = rules.sm_nextmap || null;
	} catch {
		nextMap = null;
	}
	return { address, info: status.info, nextMap, online: true };
}
