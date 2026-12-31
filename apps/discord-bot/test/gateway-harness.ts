// A gateway client with fake sockets and a fake clock, for
// test/presence-gateway.test.ts.
import {
	BACKOFF_MAX_MS,
	GatewayClient,
	type GatewayDeps,
	type GatewayOptions,
	Op,
	type SocketLike,
	type TimerHandle,
} from "../src/presence-gateway";

export const TOKEN = "MTIzNDU2Nzg5MDEyMzQ1Njc4.fake-token.do-not-log";
export const RESUME_URL = "wss://gateway-us-east1-b.discord.gg";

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

export class Harness {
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

	/** Moves the fake clock forward until the client connects again. */
	advanceToReconnect(): void {
		const before = this.sockets.length;
		const end = this.now + BACKOFF_MAX_MS * 2;
		while (this.sockets.length === before && this.now < end) {
			this.advance(100);
		}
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
