// TCP proxy between the API child and mongod, run as its own process so its
// event loop never skews the API or harness measurements.
//
//   bun scripts/soak/mongo-proxy.ts <listenPort> <targetHost> <targetPort>
//
// Control over IPC (`process.send`):
//   { mode: "pass" }                 forward as is
//   { mode: "delay", ms: 40 }        every chunk (both directions) waits `ms`
//                                    (order kept): a slow / far primary
//   { mode: "partition" }            hold every chunk (a network partition: TCP
//                                    retransmits, nothing is lost) until the
//                                    mode changes, then deliver in order
// Replies `{ stats }` to `{ stats: true }`.

import type { Socket } from "bun";
import { connect, listen } from "bun";

const [listenPort, targetHost, targetPort] = process.argv.slice(2);

type Mode =
	| { mode: "pass" }
	| { mode: "delay"; ms: number }
	| { mode: "partition" };
let mode: Mode = { mode: "pass" };

interface Pipe {
	/** Earliest time the next chunk may be written (keeps order under delay). */
	due: number;
	held: Uint8Array[];
	pending: Uint8Array[];
	target: Socket<Side> | null;
}

interface Side {
	/** Chunks waiting for the peer socket (client side before connect). */
	early: Uint8Array[];
	other: Socket<Side> | null;
	out: Pipe;
}

const stats = {
	bytesDown: 0,
	bytesUp: 0,
	connections: 0,
	heldMax: 0,
	open: 0,
};
const sides = new Set<Socket<Side>>();

function write(sock: Socket<Side>, chunk: Uint8Array) {
	const pipe = sock.data.out;
	if (pipe.pending.length > 0) {
		pipe.pending.push(chunk);
		return;
	}
	const n = sock.write(chunk);
	if (n < chunk.length) {
		pipe.pending.push(chunk.subarray(Math.max(0, n)));
	}
}

function forward(from: Socket<Side>, chunk: Uint8Array, up: boolean) {
	const copy = new Uint8Array(chunk);
	if (up) {
		stats.bytesUp += copy.length;
	} else {
		stats.bytesDown += copy.length;
	}
	const target = from.data.other;
	if (!target) {
		from.data.early.push(copy);
		return;
	}
	const pipe = from.data.out;
	if (mode.mode === "partition") {
		pipe.held.push(copy);
		stats.heldMax = Math.max(stats.heldMax, pipe.held.length);
		return;
	}
	if (mode.mode === "delay") {
		const now = performance.now();
		pipe.due = Math.max(now + mode.ms, pipe.due);
		setTimeout(() => write(target, copy), pipe.due - now);
		return;
	}
	write(target, copy);
}

function release() {
	for (const s of sides) {
		const target = s.data.other;
		if (!target) {
			continue;
		}
		const held = s.data.out.held.splice(0);
		for (const chunk of held) {
			write(target, chunk);
		}
	}
}

const newSide = (): Side => ({
	early: [],
	other: null,
	out: { due: 0, held: [], pending: [], target: null },
});

listen<Side>({
	hostname: "127.0.0.1",
	port: Number(listenPort),
	socket: {
		close(client) {
			sides.delete(client);
			stats.open -= 1;
			client.data.other?.end();
		},
		data(client, chunk) {
			forward(client, chunk, true);
		},
		drain(sock) {
			const pipe = sock.data.out;
			while (pipe.pending.length > 0) {
				const chunk = pipe.pending[0] as Uint8Array;
				const n = sock.write(chunk);
				if (n < chunk.length) {
					pipe.pending[0] = chunk.subarray(Math.max(0, n));
					return;
				}
				pipe.pending.shift();
			}
		},
		async open(client) {
			client.data = newSide();
			sides.add(client);
			stats.connections += 1;
			stats.open += 1;
			try {
				const server = await connect<Side>({
					hostname: targetHost as string,
					port: Number(targetPort),
					socket: {
						close(s) {
							sides.delete(s);
							s.data.other?.end();
						},
						data(s, chunk) {
							forward(s, chunk, false);
						},
						drain(sock) {
							const pipe = sock.data.out;
							while (pipe.pending.length > 0) {
								const chunk = pipe.pending[0] as Uint8Array;
								const n = sock.write(chunk);
								if (n < chunk.length) {
									pipe.pending[0] = chunk.subarray(Math.max(0, n));
									return;
								}
								pipe.pending.shift();
							}
						},
						open(s) {
							s.data = newSide();
							s.data.other = client;
							sides.add(s);
						},
					},
				});
				client.data.other = server;
				for (const chunk of client.data.early.splice(0)) {
					forward(client, chunk, true);
				}
			} catch {
				client.end();
			}
		},
	},
});

process.on("message", (msg: unknown) => {
	const m = msg as Partial<Mode> & { stats?: boolean };
	if (m.stats) {
		process.send?.({ stats });
		return;
	}
	if (m.mode === "pass" || m.mode === "delay" || m.mode === "partition") {
		const was = mode.mode;
		mode = m as Mode;
		if (was === "partition" && mode.mode !== "partition") {
			release();
		}
		process.send?.({ ok: mode.mode });
	}
});

process.send?.({ ready: true });
