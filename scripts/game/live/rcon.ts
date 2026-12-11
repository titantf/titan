/**
 * Source RCON client (https://developer.valvesoftware.com/wiki/Source_RCON_Protocol)
 * for the local live tests. One TCP connection; each command is followed by an
 * empty marker packet, and everything the server answers before the marker's
 * echo is the command's output (multi-packet answers included).
 */
import type { Socket } from "node:net";
import { connect } from "node:net";

const SERVERDATA_AUTH = 3;
const SERVERDATA_EXECCOMMAND = 2;
const SERVERDATA_RESPONSE_VALUE = 0;
const AUTH_FAILED_ID = -1;

export interface RconPacket {
	body: string;
	id: number;
	type: number;
}

/** One packet: size, id, type, body, two NUL bytes (little endian). */
export function encodePacket(id: number, type: number, body: string): Buffer {
	const text = Buffer.from(body, "utf8");
	const out = Buffer.alloc(4 + 4 + 4 + text.length + 2);
	out.writeInt32LE(out.length - 4, 0);
	out.writeInt32LE(id, 4);
	out.writeInt32LE(type, 8);
	text.copy(out, 12);
	return out;
}

/** Splits a byte stream into whole packets; returns them and the unread rest. */
export function decodePackets(buffer: Buffer): {
	packets: RconPacket[];
	rest: Buffer;
} {
	const packets: RconPacket[] = [];
	let offset = 0;
	while (buffer.length - offset >= 4) {
		const size = buffer.readInt32LE(offset);
		if (size < 10 || buffer.length - offset - 4 < size) {
			break;
		}
		const start = offset + 4;
		packets.push({
			body: buffer.toString("utf8", start + 8, start + size - 2),
			id: buffer.readInt32LE(start),
			type: buffer.readInt32LE(start + 4),
		});
		offset = start + size;
	}
	return { packets, rest: buffer.subarray(offset) };
}

export class Rcon {
	private socket: Socket | null = null;
	private buffer = Buffer.alloc(0);
	private waiters: ((p: RconPacket) => void)[] = [];
	private readonly queue: RconPacket[] = [];
	private nextId = 10;
	private chain: Promise<unknown> = Promise.resolve();

	static async open(
		host: string,
		port: number,
		password: string,
		timeoutMs = 10_000
	): Promise<Rcon> {
		const rcon = new Rcon();
		await rcon.connect(host, port, timeoutMs);
		await rcon.auth(password);
		return rcon;
	}

	private connect(host: string, port: number, timeoutMs: number) {
		return new Promise<void>((resolve, reject) => {
			const socket = connect({ host, port });
			const timer = setTimeout(() => {
				socket.destroy();
				reject(new Error(`rcon: no connection to ${host}:${port}`));
			}, timeoutMs);
			socket.once("connect", () => {
				clearTimeout(timer);
				this.socket = socket;
				resolve();
			});
			socket.once("error", (error) => {
				clearTimeout(timer);
				reject(error);
			});
			socket.on("data", (chunk) => this.onData(chunk));
		});
	}

	private onData(chunk: Buffer) {
		const { packets, rest } = decodePackets(
			Buffer.concat([this.buffer, chunk])
		);
		this.buffer = rest;
		for (const packet of packets) {
			const waiter = this.waiters.shift();
			if (waiter) {
				waiter(packet);
			} else {
				this.queue.push(packet);
			}
		}
	}

	private read(timeoutMs = 30_000): Promise<RconPacket> {
		const queued = this.queue.shift();
		if (queued) {
			return Promise.resolve(queued);
		}
		return new Promise((resolve, reject) => {
			const timer = setTimeout(() => {
				this.waiters = this.waiters.filter((w) => w !== done);
				reject(new Error("rcon: no answer"));
			}, timeoutMs);
			const done = (packet: RconPacket) => {
				clearTimeout(timer);
				resolve(packet);
			};
			this.waiters.push(done);
		});
	}

	private async auth(password: string) {
		this.socket?.write(encodePacket(1, SERVERDATA_AUTH, password));
		// The server answers an empty RESPONSE_VALUE, then the AUTH_RESPONSE.
		for (let i = 0; i < 2; i += 1) {
			const packet = await this.read();
			if (packet.id === AUTH_FAILED_ID) {
				throw new Error("rcon: wrong password");
			}
		}
	}

	/** Runs one console command and returns its whole output. */
	exec(command: string, timeoutMs = 30_000): Promise<string> {
		const run = async () => {
			const id = this.nextId;
			const marker = id + 1;
			this.nextId += 2;
			this.socket?.write(encodePacket(id, SERVERDATA_EXECCOMMAND, command));
			this.socket?.write(encodePacket(marker, SERVERDATA_RESPONSE_VALUE, ""));
			let out = "";
			for (;;) {
				const packet = await this.read(timeoutMs);
				if (packet.id === marker) {
					return out;
				}
				out += packet.body;
			}
		};
		const result = this.chain.then(run, run);
		this.chain = result.catch(() => undefined);
		return result;
	}

	close() {
		this.socket?.destroy();
		this.socket = null;
	}
}
