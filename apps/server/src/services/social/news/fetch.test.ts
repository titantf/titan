// The guarded fetcher against a local plain-http server. The test swaps the
// outside world (FetchDeps): made-up host names resolve to 127.0.0.1 (the
// only "public" address here) or to private ones, and the URL rule allows
// http on any port. Production rules are checked in net-guard.test.ts and
// by the last test here (no connection is made).
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import http from "node:http";
import net, { type AddressInfo } from "node:net";
import { gzipSync } from "node:zlib";

import { FeedFetchError } from "./errors";
import { type FetchDeps, guardedFetch } from "./fetch";
import { parseHttpAddress } from "./net-guard";

const HOSTS: Record<string, string[]> = {
	"evil.test": ["10.0.0.1"],
	"feed.test": ["127.0.0.1"],
	"meta.test": ["169.254.169.254"],
	"mixed.test": ["127.0.0.1", "10.0.0.1"],
};

const deps: FetchDeps = {
	checkUrl: () => undefined,
	isAllowedAddress: (ip) => ip === "127.0.0.1",
	resolve: (host) => {
		const answers = HOSTS[host];
		if (!answers) {
			return Promise.reject(
				Object.assign(new Error("nope"), { code: "ENOTFOUND" })
			);
		}
		return Promise.resolve(answers.map((address) => ({ address, family: 4 })));
	},
};

let server: http.Server;
let port = 0;
const seen: http.IncomingHttpHeaders[] = [];

beforeAll(async () => {
	server = http.createServer((req, res) => {
		seen.push(req.headers);
		const path = req.url ?? "/";
		if (path === "/ok") {
			res.writeHead(200, {
				"content-type": "application/rss+xml",
				etag: '"v1"',
			});
			res.end("<rss/>");
		} else if (path === "/cached") {
			res.writeHead(req.headers["if-none-match"] === '"v1"' ? 304 : 200);
			res.end();
		} else if (path.startsWith("/redirect/")) {
			res.writeHead(302, { location: decodeURIComponent(path.slice(10)) });
			res.end();
		} else if (path === "/loop") {
			res.writeHead(301, { location: "/loop" });
			res.end();
		} else if (path === "/big") {
			res.writeHead(200);
			res.end(Buffer.alloc(5000, 97));
		} else if (path === "/bomb") {
			res.writeHead(200, { "content-encoding": "gzip" });
			res.end(gzipSync(Buffer.alloc(200_000, 0)));
		} else if (path === "/gzip") {
			res.writeHead(200, { "content-encoding": "gzip" });
			res.end(gzipSync(Buffer.from("<rss/>")));
		} else if (path === "/slow") {
			setTimeout(() => res.end("late"), 2000);
		} else if (path === "/stall") {
			res.writeHead(200);
			res.write("<rss>");
		} else if (path === "/stall-gzip") {
			res.writeHead(200, { "content-encoding": "gzip" });
			res.write(gzipSync(Buffer.from("<rss/>")).subarray(0, 12));
		} else if (path === "/cut") {
			res.writeHead(200, { "content-length": "100" });
			res.write("<rss>");
			setTimeout(() => req.socket.destroy(), 50);
		} else if (path === "/busy") {
			res.writeHead(429, { "retry-after": "120" });
			res.end();
		} else {
			res.writeHead(404);
			res.end();
		}
	});
	await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
	({ port } = server.address() as AddressInfo);
});

afterAll(() => {
	server.closeAllConnections();
	server.close();
});

const url = (host: string, path: string) => `http://${host}:${port}${path}`;

const get = (
	target: string,
	extra: { etag?: string; maxBytes?: number; timeoutMs?: number } = {}
) =>
	guardedFetch(
		{
			accept: "application/rss+xml",
			etag: extra.etag,
			maxBytes: extra.maxBytes ?? 1000,
			timeoutMs: extra.timeoutMs ?? 1000,
			url: target,
		},
		deps
	);

async function failure(promise: Promise<unknown>) {
	try {
		await promise;
	} catch (error) {
		if (error instanceof FeedFetchError) {
			return {
				code: error.code,
				message: error.message,
				retry: error.retryAfterSeconds,
			};
		}
		throw error;
	}
	throw new Error("expected a failure");
}

describe("guardedFetch", () => {
	test("fetches through the vetted address and keeps the cache headers", async () => {
		const res = await get(url("feed.test", "/ok"));
		expect(res.notModified).toBe(false);
		if (!res.notModified) {
			expect(res.body.toString()).toBe("<rss/>");
			expect(res.etag).toBe('"v1"');
		}
		expect(seen.at(-1)?.["user-agent"]).toContain("TitanNewsBot");
	});

	test("a conditional request may answer 304", async () => {
		expect(
			(await get(url("feed.test", "/cached"), { etag: '"v1"' })).notModified
		).toBe(true);
	});

	test("a name that resolves to a private address is refused before connecting", async () => {
		const before = seen.length;
		expect((await failure(get(url("evil.test", "/ok")))).code).toBe(
			"PRIVATE_ADDRESS"
		);
		expect((await failure(get(url("meta.test", "/ok")))).code).toBe(
			"PRIVATE_ADDRESS"
		);
		expect((await failure(get(url("mixed.test", "/ok")))).code).toBe(
			"PRIVATE_ADDRESS"
		);
		expect(seen.length).toBe(before);
	});

	test("a redirect to a private address is refused", async () => {
		const target = encodeURIComponent(url("evil.test", "/ok"));
		expect(
			(await failure(get(url("feed.test", `/redirect/${target}`)))).code
		).toBe("PRIVATE_ADDRESS");
	});

	test("a redirect is followed and checked by the URL rule", async () => {
		const target = encodeURIComponent(url("feed.test", "/ok"));
		const res = await get(url("feed.test", `/redirect/${target}`));
		expect(res.url).toBe(url("feed.test", "/ok"));
		const strict: FetchDeps = {
			...deps,
			checkUrl: (u) => {
				if (u.pathname === "/ok") {
					throw new FeedFetchError("BAD_ADDRESS", "no");
				}
			},
		};
		const refused = guardedFetch(
			{
				accept: "*/*",
				maxBytes: 1000,
				timeoutMs: 1000,
				url: url("feed.test", `/redirect/${target}`),
			},
			strict
		);
		expect((await failure(refused)).code).toBe("BAD_ADDRESS");
	});

	test("too many redirects fail", async () => {
		expect((await failure(get(url("feed.test", "/loop")))).code).toBe(
			"HTTP_ERROR"
		);
	});

	test("a body over the cap fails, raw or decompressed", async () => {
		expect((await failure(get(url("feed.test", "/big")))).code).toBe(
			"TOO_LARGE"
		);
		expect((await failure(get(url("feed.test", "/bomb")))).code).toBe(
			"TOO_LARGE"
		);
		const gz = await get(url("feed.test", "/gzip"));
		expect(gz.notModified ? "" : gz.body.toString()).toBe("<rss/>");
	});

	test("a slow source times out", async () => {
		expect(
			(await failure(get(url("feed.test", "/slow"), { timeoutMs: 200 }))).code
		).toBe("TIMEOUT");
	});

	test("a source that stalls in the middle of its body times out", async () => {
		for (const path of ["/stall", "/stall-gzip"]) {
			expect(
				// biome-ignore lint/performance/noAwaitInLoops: one source after the other
				(await failure(get(url("feed.test", path), { timeoutMs: 200 }))).code
			).toBe("TIMEOUT");
		}
	});

	test("a source that hangs up in the middle of its body fails", async () => {
		expect((await failure(get(url("feed.test", "/cut")))).code).toBe(
			"UNREACHABLE"
		);
	});

	test("a body that ends with its connection is read whole", async () => {
		const old = net.createServer((socket) => {
			socket.once("data", () => {
				socket.end("HTTP/1.1 200 OK\r\nConnection: close\r\n\r\n<rss/>");
			});
		});
		await new Promise<void>((resolve) => old.listen(0, "127.0.0.1", resolve));
		try {
			const at = (old.address() as AddressInfo).port;
			const res = await get(`http://feed.test:${at}/`);
			expect(res.notModified ? "" : res.body.toString()).toBe("<rss/>");
		} finally {
			old.close();
		}
	});

	test("an error status fails; 429 carries its Retry-After", async () => {
		expect(await failure(get(url("feed.test", "/missing")))).toMatchObject({
			code: "HTTP_ERROR",
			message: "The source answered 404.",
		});
		expect((await failure(get(url("feed.test", "/busy")))).retry).toBe(120);
	});

	test("an unknown name is UNREACHABLE", async () => {
		expect((await failure(get(url("nowhere.test", "/ok")))).code).toBe(
			"UNREACHABLE"
		);
	});

	test("production rules refuse this server outright (no connection)", async () => {
		const before = seen.length;
		const plain = guardedFetch({
			accept: "*/*",
			maxBytes: 1000,
			timeoutMs: 1000,
			url: `http://127.0.0.1:${port}/ok`,
		});
		expect((await failure(plain)).code).toBe("BAD_ADDRESS");
		const tls = guardedFetch({
			accept: "*/*",
			maxBytes: 1000,
			timeoutMs: 1000,
			url: "https://127.0.0.1/ok",
		});
		expect((await failure(tls)).code).toBe("PRIVATE_ADDRESS");
		expect(seen.length).toBe(before);
		expect(parseHttpAddress("https://feed.test/x").host).toBe("feed.test");
	});
});
