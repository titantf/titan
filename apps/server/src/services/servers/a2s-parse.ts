// biome-ignore-all lint/style/noExcessiveClassesPerFile: the private byte Reader is a helper of ReplyAssembler in the same protocol parser
// Pure parts of the Source A2S query protocol (Valve Developer Wiki "Server
// queries"): request packets, reply parsers and split-packet reassembly.
// The UDP transport is ./a2s.ts.

const HEADER_SIMPLE = -1;
const HEADER_SPLIT = -2;
/** S2C_CHALLENGE: the server wants the request again with this 4-byte challenge. */
const S2C_CHALLENGE = 0x41;
const A2S_INFO_REPLY = 0x49;
const A2S_PLAYER_REPLY = 0x44;
const A2S_RULES_REPLY = 0x45;
/** Split header: -2, id (4), total (1), number (1), max packet size (2). */
const SPLIT_HEADER_BYTES = 12;
/** A Source split reply has at most this many packets (protocol limit). */
const MAX_SPLIT_PACKETS = 32;

export interface A2SInfo {
	bots: number;
	folder: string;
	game: string;
	/** Visibility byte: the server has a password. */
	locked: boolean;
	map: string;
	maxPlayers: number;
	name: string;
	/** Includes bots and clients still connecting (engine count). */
	players: number;
	version: string;
}

export interface A2SPlayer {
	/** Seconds connected. */
	duration: number;
	name: string;
	score: number;
}

class Reader {
	private offset = 0;
	private readonly buf: Buffer;
	constructor(buf: Buffer) {
		this.buf = buf;
	}
	byte() {
		const v = this.buf.readUInt8(this.offset);
		this.offset += 1;
		return v;
	}
	short() {
		const v = this.buf.readInt16LE(this.offset);
		this.offset += 2;
		return v;
	}
	long() {
		const v = this.buf.readInt32LE(this.offset);
		this.offset += 4;
		return v;
	}
	float() {
		const v = this.buf.readFloatLE(this.offset);
		this.offset += 4;
		return v;
	}
	string() {
		const end = this.buf.indexOf(0, this.offset);
		const stop = end === -1 ? this.buf.length : end;
		const v = this.buf.toString("utf8", this.offset, stop);
		this.offset = stop + 1;
		return v;
	}
	get remaining() {
		return this.buf.length - this.offset;
	}
}

/** Parse an A2S_INFO reply payload (after the 0xFFFFFFFF header). */
export function parseInfo(payload: Buffer): A2SInfo {
	const r = new Reader(payload);
	if (r.byte() !== A2S_INFO_REPLY) {
		throw new Error("Unexpected A2S_INFO reply");
	}
	r.byte(); // protocol
	const name = r.string();
	const map = r.string();
	const folder = r.string();
	const game = r.string();
	r.short(); // app id
	const players = r.byte();
	const maxPlayers = r.byte();
	const bots = r.byte();
	r.byte(); // server type
	r.byte(); // environment
	const locked = r.byte() === 1; // visibility
	r.byte(); // vac
	const version = r.remaining > 0 ? r.string() : "";
	return {
		bots,
		folder,
		game,
		locked,
		map,
		maxPlayers,
		name,
		players,
		version,
	};
}

/** Parse an A2S_RULES reply payload into a key → value map. */
export function parseRules(payload: Buffer): Record<string, string> {
	const r = new Reader(payload);
	if (r.byte() !== A2S_RULES_REPLY) {
		throw new Error("Unexpected A2S_RULES reply");
	}
	const count = r.short();
	const rules: Record<string, string> = {};
	for (let i = 0; i < count && r.remaining > 0; i += 1) {
		const key = r.string();
		rules[key] = r.string();
	}
	return rules;
}

/**
 * Parse an A2S_PLAYER reply payload. Rows of clients still connecting have
 * an empty name and are skipped; a truncated last row is dropped.
 */
export function parsePlayers(payload: Buffer): A2SPlayer[] {
	const r = new Reader(payload);
	if (r.byte() !== A2S_PLAYER_REPLY) {
		throw new Error("Unexpected A2S_PLAYER reply");
	}
	const count = r.byte();
	const out: A2SPlayer[] = [];
	for (let i = 0; i < count && r.remaining > 0; i += 1) {
		try {
			r.byte(); // index (always 0 on current engines)
			const name = r.string();
			const score = r.long();
			const duration = r.float();
			if (name !== "") {
				out.push({
					duration: Math.max(0, Math.floor(duration)),
					name,
					score,
				});
			}
		} catch {
			break;
		}
	}
	return out;
}

/** The 4 challenge bytes of an S2C_CHALLENGE reply, or null for any other reply. */
export const challengeOf = (payload: Buffer): Buffer | null =>
	payload[0] === S2C_CHALLENGE && payload.length >= 5
		? payload.subarray(1, 5)
		: null;

const PREFIX = Buffer.from([0xff, 0xff, 0xff, 0xff]);
/** Asks the server for a challenge (A2S_PLAYER / A2S_RULES). */
export const NO_CHALLENGE = Buffer.from([0xff, 0xff, 0xff, 0xff]);

export const infoRequest = (challenge?: Buffer) =>
	Buffer.concat([
		PREFIX,
		Buffer.from("TSource Engine Query\0", "latin1"),
		...(challenge ? [challenge] : []),
	]);
export const playersRequest = (challenge?: Buffer) =>
	Buffer.concat([PREFIX, Buffer.from([0x55]), challenge ?? NO_CHALLENGE]);
export const rulesRequest = (challenge?: Buffer) =>
	Buffer.concat([PREFIX, Buffer.from([0x56]), challenge ?? NO_CHALLENGE]);

/**
 * Collects the UDP packets of one reply. `push` returns the payload (after
 * the 0xFFFFFFFF header) once complete, null while parts are missing, and
 * throws on a compressed or malformed split reply.
 */
export class ReplyAssembler {
	private readonly parts = new Map<number, Buffer>();
	private id: number | null = null;

	push(msg: Buffer): Buffer | null {
		if (msg.length < 5) {
			return null;
		}
		const header = msg.readInt32LE(0);
		if (header === HEADER_SIMPLE) {
			return msg.subarray(4);
		}
		if (header !== HEADER_SPLIT || msg.length < SPLIT_HEADER_BYTES) {
			return null;
		}
		const id = msg.readInt32LE(4);
		if (id < 0) {
			throw new Error("Compressed A2S responses are not supported");
		}
		if (this.id !== null && id !== this.id) {
			return null; // a stray packet of an older reply
		}
		this.id = id;
		const total = msg.readUInt8(8);
		const number = msg.readUInt8(9);
		if (total === 0 || total > MAX_SPLIT_PACKETS || number >= total) {
			throw new Error("Malformed A2S split reply");
		}
		this.parts.set(number, msg.subarray(SPLIT_HEADER_BYTES));
		if (this.parts.size < total) {
			return null;
		}
		const joined = Buffer.concat(
			[...this.parts.entries()].sort((a, b) => a[0] - b[0]).map(([, b]) => b)
		);
		if (joined.length < 4 || joined.readInt32LE(0) !== HEADER_SIMPLE) {
			throw new Error("Malformed A2S split reply");
		}
		return joined.subarray(4);
	}
}
