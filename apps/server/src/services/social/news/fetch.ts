// The news fetcher: one GET of an outside address, guarded against SSRF.
//
// - https on port 443 only, no credentials, never the site's own domain
//   (`assertFetchable`), on the first address and on every redirect;
// - the host name is resolved here and EVERY answer must be a public address
//   (`isPublicAddress`), then the socket connects to that vetted address
//   (`lookup` is pinned, so a second DNS answer cannot swap in an internal
//   one); TLS still checks the certificate against the host name;
// - redirects are followed by hand (at most `NEWS_MAX_REDIRECTS`), each hop
//   checked the same way; no connection pooling (`agent: false`);
// - one deadline for the whole exchange, a byte cap on the raw and on the
//   decompressed body (gzip, deflate, br);
// - conditional GET: `If-None-Match` / `If-Modified-Since`, 304 is "nothing new";
// - optionally a partial read (`truncate`, `until`): link previews keep only
//   the start of a page or picture and close the socket early.
import { lookup as dnsLookup } from "node:dns/promises";
import http, { type IncomingMessage } from "node:http";
import https from "node:https";
import type { LookupFunction } from "node:net";
import { isIP } from "node:net";
import { type Readable, Transform } from "node:stream";
import { createBrotliDecompress, createGunzip, createInflate } from "node:zlib";

import { NEWS_MAX_REDIRECTS } from "@hype/contracts/news-limits";

import { asFetchError, FeedFetchError, fetchErrorFrom } from "./errors";
import {
	assertFetchable,
	bareHost,
	isPublicAddress,
	parseHttpAddress,
} from "./net-guard";

export interface ResolvedAddress {
	address: string;
	family: number;
}

/**
 * What the fetcher needs from the outside world. Production uses
 * `defaultFetchDeps`; only tests swap these (a local plain-http server).
 */
export interface FetchDeps {
	/** The rules an address must pass before it is requested (every hop). */
	checkUrl: (url: URL) => void;
	/** Whether a resolved (or literal) address may be reached. */
	isAllowedAddress: (ip: string) => boolean;
	/** Every address a host name resolves to. */
	resolve: (host: string) => Promise<ResolvedAddress[]>;
}

export const defaultFetchDeps: FetchDeps = {
	checkUrl: assertFetchable,
	isAllowedAddress: isPublicAddress,
	resolve: (host) => dnsLookup(host, { all: true, verbatim: true }),
};

export interface FetchRequest {
	accept: string;
	etag?: string | null;
	lastModified?: string | null;
	maxBytes: number;
	signal?: AbortSignal;
	timeoutMs: number;
	/**
	 * Keep the first `maxBytes` of the body instead of failing with TOO_LARGE
	 * (link previews only read the head of a page or picture).
	 */
	truncate?: boolean;
	/**
	 * Stop reading once the decoded body contains this marker (ASCII, any
	 * case), for example `</head>`. The body read so far is the result.
	 */
	until?: string;
	url: string;
	/** Who is asking; news bots by default (the updates importer names itself). */
	userAgent?: string;
}

export type FetchResult =
	| { notModified: true; url: string }
	| {
			body: Buffer;
			contentType: string;
			etag: string | null;
			lastModified: string | null;
			notModified: false;
			url: string;
	  };

export const USER_AGENT = "TitanNewsBot/1.0 (+https://titan.tf)";

/** Resolves the host and returns the one address the socket may use. */
async function vetHost(url: URL, deps: FetchDeps): Promise<ResolvedAddress> {
	const host = bareHost(url);
	const family = isIP(host);
	if (family) {
		if (!deps.isAllowedAddress(host)) {
			throw new FeedFetchError(
				"PRIVATE_ADDRESS",
				"The address points inside a private network."
			);
		}
		return { address: host, family };
	}
	let answers: ResolvedAddress[];
	try {
		answers = await deps.resolve(host);
	} catch (error) {
		throw asFetchError(error);
	}
	if (answers.length === 0) {
		throw new FeedFetchError("UNREACHABLE", "The host name does not resolve.");
	}
	// One private answer is enough to refuse: a mixed answer is how a
	// rebinding attack would get an internal address picked.
	if (answers.some((a) => !deps.isAllowedAddress(a.address))) {
		throw new FeedFetchError(
			"PRIVATE_ADDRESS",
			"The host name points inside a private network."
		);
	}
	return answers.find((a) => a.family === 4) ?? (answers[0] as ResolvedAddress);
}

const pinnedLookup =
	(pinned: ResolvedAddress): LookupFunction =>
	(_host, options, callback) => {
		if ((options as { all?: boolean }).all) {
			(callback as (e: null, a: ResolvedAddress[]) => void)(null, [pinned]);
		} else {
			callback(null, pinned.address, pinned.family);
		}
	};

function decoderFor(encoding: string | undefined): Transform | null {
	switch ((encoding ?? "").trim().toLowerCase()) {
		case "":
		case "identity":
			return null;
		case "gzip":
		case "x-gzip":
			return createGunzip();
		case "deflate":
			return createInflate();
		case "br":
			return createBrotliDecompress();
		default:
			throw new FeedFetchError(
				"NOT_A_FEED",
				"The source sent the feed in an encoding the site cannot read."
			);
	}
}

const tooLarge = (maxBytes: number) =>
	new FeedFetchError(
		"TOO_LARGE",
		`The feed is larger than ${Math.round(maxBytes / 1024)} KB.`
	);

interface BodyLimits {
	maxBytes: number;
	truncate?: boolean;
	until?: string;
}

/**
 * How many bytes of `chunk` to keep so the body ends with `marker` (which
 * may start in `tail`, the end of the previous chunk), or -1 without it.
 */
function markerEnd(tail: string, chunk: Buffer, marker: string): number {
	const at = (tail + chunk.toString("latin1")).toLowerCase().indexOf(marker);
	return at < 0 ? -1 : at + marker.length - tail.length;
}

/**
 * Counts the raw (still encoded) bytes of `res`. Past `maxBytes` it fails
 * with TOO_LARGE; with `truncate` it passes the bytes up to the cap instead,
 * then closes the socket and ends, so the body is what was read until then.
 */
function rawCounter(res: IncomingMessage, maxBytes: number, truncate: boolean) {
	let raw = 0;
	const state: { capped: boolean } = { capped: false };
	const counter = new Transform({
		transform(chunk: Buffer, _enc, done) {
			const room = maxBytes - raw;
			raw += chunk.length;
			if (raw <= maxBytes) {
				done(null, chunk);
				return;
			}
			if (!truncate) {
				done(tooLarge(maxBytes));
				return;
			}
			done(null, room > 0 ? chunk.subarray(0, room) : undefined);
			if (!state.capped) {
				state.capped = true;
				res.unpipe(counter);
				res.destroy();
				counter.end();
			}
		},
	});
	return { counter, state };
}

/**
 * Reads a response body into memory, raw and decoded bytes both capped. With
 * `truncate` the cap ends the read instead of failing; with `until` the read
 * also ends at the marker.
 */
function readBody(
	res: IncomingMessage,
	{ maxBytes, truncate = false, until }: BodyLimits
): Promise<Buffer> {
	const marker = until?.toLowerCase();
	return new Promise((resolve, reject) => {
		let decoder: Transform | null;
		try {
			decoder = decoderFor(res.headers["content-encoding"]);
		} catch (error) {
			reject(error);
			return;
		}
		const { counter, state } = rawCounter(res, maxBytes, truncate);
		let stream: Readable = res.pipe(counter);
		if (decoder) {
			stream = stream.pipe(decoder);
			counter.on("error", (e) => decoder?.destroy(e));
		}
		const chunks: Buffer[] = [];
		let size = 0;
		let tail = "";
		const finish = (last: Buffer) => {
			chunks.push(last);
			resolve(Buffer.concat(chunks));
			res.unpipe(counter);
			res.destroy();
			stream.destroy();
		};
		stream.on("data", (chunk: Buffer) => {
			if (size + chunk.length > maxBytes) {
				if (truncate) {
					finish(chunk.subarray(0, maxBytes - size));
					return;
				}
				stream.destroy(tooLarge(maxBytes));
				res.destroy();
				return;
			}
			size += chunk.length;
			const end = marker ? markerEnd(tail, chunk, marker) : -1;
			if (end >= 0) {
				finish(chunk.subarray(0, end));
				return;
			}
			if (marker) {
				tail = chunk
					.subarray(Math.max(0, chunk.length - marker.length))
					.toString("latin1");
			}
			chunks.push(chunk);
		});
		stream.on("error", (error) => {
			res.destroy();
			// A partial read cut at the raw cap keeps what it decoded so far (a
			// decoder may fail on the cut-off end).
			if (state.capped) {
				resolve(Buffer.concat(chunks));
				return;
			}
			reject(
				error instanceof FeedFetchError
					? error
					: new FeedFetchError("NOT_A_FEED", "The source sent a broken body.")
			);
		});
		stream.on("end", () => resolve(Buffer.concat(chunks)));
		// pipe() passes on only a whole body. One that stops halfway (the source
		// hangs up, or the deadline ends a stalled one) just closes: without
		// this the read would never end, and a job that waits for it neither.
		res.on("close", () => {
			if (!(res.complete || res.readableEnded || state.capped)) {
				stream.destroy(
					new FeedFetchError(
						"UNREACHABLE",
						"The source closed the connection early."
					)
				);
			}
		});
	});
}

const header = (res: IncomingMessage, name: string): string | null => {
	const value = res.headers[name];
	return typeof value === "string" ? value : null;
};

function retryAfter(res: IncomingMessage): number | undefined {
	const value = header(res, "retry-after");
	if (!value) {
		return;
	}
	const seconds = Number(value);
	if (Number.isFinite(seconds)) {
		return Math.max(0, Math.floor(seconds));
	}
	const at = Date.parse(value);
	return Number.isNaN(at)
		? undefined
		: Math.max(0, Math.ceil((at - Date.now()) / 1000));
}

/** One request to a vetted address. Resolves with the response (body unread). */
function requestOnce(
	url: URL,
	pinned: ResolvedAddress,
	req: FetchRequest,
	signal: AbortSignal
): Promise<IncomingMessage> {
	const headers: Record<string, string> = {
		accept: req.accept,
		"accept-encoding": "gzip, deflate, br",
		"user-agent": req.userAgent ?? USER_AGENT,
	};
	if (req.etag) {
		headers["if-none-match"] = req.etag;
	}
	if (req.lastModified) {
		headers["if-modified-since"] = req.lastModified;
	}
	const client = url.protocol === "https:" ? https : http;
	return new Promise((resolve, reject) => {
		const outgoing = client.request(
			url,
			{
				agent: false,
				headers,
				lookup: pinnedLookup(pinned),
				method: "GET",
				signal,
			},
			resolve
		);
		outgoing.on("error", reject);
		outgoing.end();
	});
}

type Answer = Awaited<ReturnType<typeof requestOnce>>;

/**
 * Where a redirect points, checked like the first address (moved unchanged
 * from guardedFetch), or null when the answer is not a redirect.
 */
function redirectTarget(
	res: Answer,
	url: URL,
	hop: number,
	deps: FetchDeps
): URL | null {
	const status = res.statusCode ?? 0;
	const location = header(res, "location");
	if (!(status >= 300 && status < 400 && status !== 304 && location)) {
		return null;
	}
	res.resume();
	if (hop >= NEWS_MAX_REDIRECTS) {
		throw new FeedFetchError(
			"HTTP_ERROR",
			"The source redirects too many times."
		);
	}
	const next = parseHttpAddress(location, url.href);
	deps.checkUrl(next);
	if (url.protocol === "https:" && next.protocol !== "https:") {
		throw new FeedFetchError(
			"BAD_ADDRESS",
			"The source redirects from https to plain http."
		);
	}
	return next;
}

/** The result of the last answer: not modified, an error status, or the body. */
async function finalAnswer(
	res: Answer,
	url: URL,
	req: FetchRequest
): Promise<FetchResult> {
	const status = res.statusCode ?? 0;
	if (status === 304) {
		res.resume();
		return { notModified: true, url: url.href };
	}
	if (status < 200 || status >= 300) {
		res.resume();
		const wait = status === 429 || status === 503 ? retryAfter(res) : undefined;
		throw new FeedFetchError("HTTP_ERROR", `The source answered ${status}.`, {
			retryAfterSeconds: wait,
			sourceStatus: status,
		});
	}
	const length = Number(header(res, "content-length") ?? "0");
	if (length > req.maxBytes && !req.truncate) {
		res.destroy();
		throw tooLarge(req.maxBytes);
	}
	const body = await readBody(res, req);
	return {
		body,
		contentType: header(res, "content-type") ?? "",
		etag: header(res, "etag"),
		lastModified: header(res, "last-modified"),
		notModified: false,
		url: url.href,
	};
}

/**
 * GETs `req.url` under the guard. Throws `FeedFetchError` for everything that
 * is not a 2xx (or a 304 answer to a conditional request).
 */
export async function guardedFetch(
	req: FetchRequest,
	deps: FetchDeps = defaultFetchDeps
): Promise<FetchResult> {
	const deadline = AbortSignal.timeout(req.timeoutMs);
	const signal = req.signal
		? AbortSignal.any([deadline, req.signal])
		: deadline;
	let url = parseHttpAddress(req.url);
	deps.checkUrl(url);
	try {
		for (let hop = 0; ; hop += 1) {
			// biome-ignore lint/performance/noAwaitInLoops: each redirect hop depends on the previous answer
			const pinned = await vetHost(url, deps);
			const res = await requestOnce(url, pinned, req, signal);
			const next = redirectTarget(res, url, hop, deps);
			if (!next) {
				return await finalAnswer(res, url, req);
			}
			url = next;
		}
	} catch (error) {
		if (deadline.aborted) {
			throw fetchErrorFrom(
				error,
				"TIMEOUT",
				"The source did not answer in time."
			);
		}
		throw asFetchError(error);
	}
}
