// The slow line of the Web speed workflow (web-speed.mjs): a proxy between the
// browser and the internet that all files of a page share, as on a real phone.
// Chrome's own slow line (`Network.emulateNetworkConditions`) holds back each
// file after it is in and gives them out in its own order: a picture the site
// sends first came in 4 seconds late, behind the scripts, in some loads and not
// in others (#1459). Here the order is the one the site sends them in.
import { connect, createServer } from "node:net";

const CONNECT = /^CONNECT ([^: ]+):(\d+) /;
/** The line hands on this many bytes at a time. */
const PIECE = 8192;
/** So many pieces wait at most; then the other side is told to hold on. */
const WAITING = 8;

/**
 * Opens a line on this machine: `down` bytes a second for everything together,
 * `latency` milliseconds to the site and back. `server` is the proxy's address.
 */
export async function slowLine({ down, latency }) {
	const half = latency / 2;
	const sockets = new Set();
	const hold = (socket) => {
		sockets.add(socket);
		socket.on("close", () => sockets.delete(socket));
		socket.on("error", () => socket.destroy());
	};
	/** When the line is free again. */
	let free = 0;
	const pump = (from, to, rate) => {
		const queue = [];
		let waiting = false;
		const flush = () => {
			waiting = false;
			while (queue.length > 0 && queue[0].due <= performance.now() + 0.5) {
				const { piece } = queue.shift();
				if (piece) {
					to.write(piece);
				} else {
					to.end();
				}
			}
			if (from.isPaused() && queue.length < WAITING) {
				from.resume();
			}
			wait();
		};
		// Again after each look: a timer can go off a little early, and the last
		// piece would then stay here for ever.
		const wait = () => {
			if (queue.length > 0 && !waiting) {
				waiting = true;
				setTimeout(flush, queue[0].due - performance.now() + 1);
			}
		};
		const add = (piece) => {
			const now = performance.now();
			let sent = now;
			if (rate) {
				free = Math.max(now, free) + ((piece?.length ?? 0) / rate) * 1000;
				sent = free;
			}
			const due = Math.max(sent + half, queue.at(-1)?.due ?? 0);
			queue.push({ due, piece });
			if (queue.length >= WAITING) {
				from.pause();
			}
			wait();
		};
		from.on("data", (data) => {
			for (let at = 0; at < data.length; at += PIECE) {
				add(data.subarray(at, at + PIECE));
			}
		});
		from.on("end", () => add(null));
		from.on("close", () => {
			if (!from.readableEnded) {
				to.destroy();
			}
		});
	};
	const server = createServer({ allowHalfOpen: true }, (client) => {
		hold(client);
		client.once("data", (head) => {
			const [, host, port] = CONNECT.exec(String(head)) ?? [];
			if (!host) {
				client.destroy();
				return;
			}
			client.pause();
			const remote = connect({ allowHalfOpen: true, host, port: Number(port) });
			hold(remote);
			remote.on("error", () => client.destroy());
			remote.once("connect", () => {
				// The name and the connection each take a way there and back.
				setTimeout(() => {
					client.write("HTTP/1.1 200 OK\r\n\r\n");
					pump(client, remote, 0);
					pump(remote, client, down);
					client.resume();
				}, 2 * latency);
			});
		});
	});
	await new Promise((done) => {
		server.listen(0, "127.0.0.1", done);
	});
	return {
		close: () => {
			server.close();
			for (const socket of sockets) {
				socket.destroy();
			}
		},
		server: `http://127.0.0.1:${server.address().port}`,
	};
}
