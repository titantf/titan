/// <reference types="bun" />
/**
 * Test harness of next-fetch.test.ts (never imported by app code): Next's own
 * patched fetch, composed the way `patchFetch` composes it (dedupe around the
 * runtime's fetch) but without replacing the global, run inside a request
 * render of a page with a recording incremental cache; and a small local
 * file server standing in for the downloads origin.
 */
import { AsyncLocalStorage } from "node:async_hooks";

import { serve } from "bun";
import { createDedupeFetch } from "next/dist/server/lib/dedupe-fetch";
import { createPatchedFetcher } from "next/dist/server/lib/patch-fetch";

import type { DownloadsFetch } from "./downloads-fetch";

/**
 * The two stores Next hands `patchFetch` (its own instances are created
 * when its server starts; the patched fetch reads only the ones it is given).
 */
const workAsyncStorage = new AsyncLocalStorage<object>();
const workUnitAsyncStorage = new AsyncLocalStorage<object>();

/** The fetch a server component gets in a running Next app. */
export const nextFetch = createPatchedFetcher(
	createDedupeFetch(fetch) as typeof fetch,
	{ workAsyncStorage, workUnitAsyncStorage } as never
) as DownloadsFetch;

/**
 * An incremental cache that records every call Next makes to it. `stale`
 * set: every lookup finds that body as a stale 200 entry, as after an
 * earlier render cached the file and its 300 s passed.
 */
export function recordingCache(stale?: { body: string; url: string }) {
	const calls: string[] = [];
	const cache = {
		generateCacheKey: (url: string) => {
			calls.push(`key ${url}`);
			return Promise.resolve(`key ${url}`);
		},
		get: (key: string) => {
			calls.push(`get ${key}`);
			return Promise.resolve(
				stale
					? {
							isStale: true,
							value: {
								data: {
									body: Buffer.from(stale.body).toString("base64"),
									headers: { "content-type": "application/json" },
									status: 200,
									url: stale.url,
								},
								kind: "FETCH",
							},
						}
					: null
			);
		},
		lock: (key: string) => {
			calls.push(`lock ${key}`);
			return Promise.resolve(() => Promise.resolve());
		},
		set: (key: string) => {
			calls.push(`set ${key}`);
			return Promise.resolve();
		},
	};
	return { cache, calls };
}

/**
 * Runs `work` as part of a production request render of `route` (/servers
 * and /downloads are both rendered per request: the root layout reads
 * headers and cookies). Returns the work store, whose `pendingRevalidates`
 * holds any refresh Next started in the background.
 */
export async function inRequestRender<T>(
	route: string,
	incrementalCache: ReturnType<typeof recordingCache>["cache"],
	work: () => Promise<T>
) {
	const workStore = {
		forceDynamic: false,
		forceStatic: false,
		incrementalCache,
		isDraftMode: false,
		isOnDemandRevalidate: false,
		isUnstableNoStore: false,
		pendingRevalidates: {} as Record<string, Promise<unknown>>,
		route,
		shouldTrackFetchMetrics: false,
	};
	const requestStore = {
		implicitTags: { tags: [] },
		isHmrRefresh: false,
		type: "request",
	};
	const result = await workAsyncStorage.run(workStore, () =>
		workUnitAsyncStorage.run(requestStore, work)
	);
	return { result, workStore };
}

/** What the server saw of one response body it streamed. */
export interface BodyWatch {
	/** Resolves when the client stopped reading and the stream was cancelled. */
	cancelled: Promise<void>;
	/** Bytes handed to the connection so far. */
	sent: () => number;
}

/** A promise a body's `cancel` resolves. */
function cancelWatch() {
	let resolve: () => void = () => undefined;
	const cancelled = new Promise<void>((done) => {
		resolve = done;
	});
	return { cancelled, onCancel: () => resolve() };
}

/**
 * A body that never ends: 16 KiB of spaces each time the connection asks
 * for more. Only a reader that stops (cap) or a closed connection ends it.
 */
export function endlessBody(): {
	body: ReadableStream<Uint8Array>;
} & BodyWatch {
	let sent = 0;
	const { cancelled, onCancel } = cancelWatch();
	const chunk = new Uint8Array(16 * 1024).fill(0x20);
	const body = new ReadableStream<Uint8Array>({
		cancel: () => onCancel(),
		pull(controller) {
			controller.enqueue(chunk);
			sent += chunk.byteLength;
		},
	});
	return { body, cancelled, sent: () => sent };
}

/** A body that sends `first`, then nothing more and never ends. */
export function stalledBody(
	first: string
): { body: ReadableStream<Uint8Array> } & BodyWatch {
	const bytes = new TextEncoder().encode(first);
	const { cancelled, onCancel } = cancelWatch();
	const body = new ReadableStream<Uint8Array>({
		cancel: () => onCancel(),
		pull: () => new Promise<void>(() => undefined),
		start(controller) {
			controller.enqueue(bytes);
		},
	});
	return { body, cancelled, sent: () => bytes.byteLength };
}

type Route = (request: Request) => Response;

/**
 * A local downloads origin: `routes` maps a path to its answer (anything
 * else is a 404), `hits` lists every path a GET asked, in order, and
 * `closed` resolves for a path's request once its connection is gone. A
 * HEAD (the installer check) is listed apart in `heads` and answers 200 for
 * a path in `installers`, 404 for any other.
 */
export function downloadsServer() {
	const routes = new Map<string, Route>();
	const hits: string[] = [];
	const heads: string[] = [];
	const installers = new Set<string>();
	const closed = new Map<string, Promise<void>>();
	const server = serve({
		fetch(request) {
			const path = new URL(request.url).pathname;
			if (request.method === "HEAD") {
				heads.push(path);
				return new Response(null, { status: installers.has(path) ? 200 : 404 });
			}
			hits.push(path);
			closed.set(
				path,
				new Promise((resolve) => {
					request.signal.addEventListener("abort", () => resolve());
				})
			);
			const route = routes.get(path);
			return route
				? route(request)
				: new Response("Not Found", { status: 404 });
		},
		hostname: "127.0.0.1",
		port: 0,
	});
	return {
		closed,
		heads,
		hits,
		installers,
		origin: `http://127.0.0.1:${server.port}`,
		routes,
		stop: () => server.stop(true),
	};
}
