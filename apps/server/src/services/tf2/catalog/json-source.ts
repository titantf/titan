// The one loader of the TF2 asset pipeline's JSON files (items-<class>.json,
// trade-goods.json, effects.json and the rest of the folder tools/tf-assets
// writes). Shared by every TF2 service that needs the game's item data.
//
// In development and tests the files are read from a local folder. In
// production the folder is not in the server container: nginx serves it on
// the web origin, so the files are fetched from one fixed base URL taken from
// the server's own configuration (never from a request). Each file is parsed
// once and kept for a while; when a later read fails, the last good copy is
// served, so a short outage of the web origin does not take the board down.

import { join } from "node:path";

import { DomainError } from "@hype/contracts/errors";
import { file } from "bun";

/** A file is read again after this long. */
export const TF2_JSON_TTL_MS = 10 * 60_000;
/** A failed read is not tried again sooner than this. */
export const TF2_JSON_RETRY_MS = 30_000;
/** Files above this size are refused (the largest item list is a few MiB). */
export const TF2_JSON_MAX_BYTES = 16 * 1024 * 1024;
const FETCH_TIMEOUT_MS = 10_000;

/** A plain file name: letters, digits, dot, dash and underscore, ending in .json. */
const FILE_NAME = /^[A-Za-z0-9][A-Za-z0-9._-]{0,80}\.[Jj][Ss][Oo][Nn]$/u;
const TRAILING_SLASHES = /\/+$/u;

/** The item data cannot be read just now; the caller may try again shortly. */
export class Tf2CatalogUnavailable extends DomainError {
	readonly retryAfterSeconds = Math.ceil(TF2_JSON_RETRY_MS / 1000);

	constructor(message: string, cause?: unknown) {
		super(503, "TF2_CATALOG_UNAVAILABLE", message, undefined, { cause });
		this.name = "Tf2CatalogUnavailable";
	}
}

export interface Tf2JsonSourceOptions {
	/** Base URL that serves the files, used when `dir` is not set. */
	baseUrl?: string;
	/** Local folder holding the files. Wins over `baseUrl`. */
	dir?: string;
	fetch?: typeof fetch;
	maxBytes?: number;
	now?: () => number;
	ttlMs?: number;
}

export interface Tf2JsonSource {
	/** True when a folder or a base URL is configured. */
	readonly configured: boolean;
	/**
	 * The parsed JSON of one file, by name ("effects.json"). The same value is
	 * returned until the file is read again, so callers may key their own
	 * derived data on it. Throws Tf2CatalogUnavailable.
	 */
	load: (name: string) => Promise<unknown>;
}

interface Entry {
	failedAt: number;
	loadedAt: number;
	pending: Promise<unknown> | null;
	value: unknown;
}

function tooLarge(name: string, maxBytes: number): Tf2CatalogUnavailable {
	return new Tf2CatalogUnavailable(
		`${name} is larger than ${maxBytes} bytes and was not read`
	);
}

async function readLocal(
	dir: string,
	name: string,
	maxBytes: number
): Promise<string> {
	const local = file(join(dir, name));
	if (!(await local.exists())) {
		throw new Tf2CatalogUnavailable(`${name} is missing from the TF2 folder`);
	}
	if (local.size > maxBytes) {
		throw tooLarge(name, maxBytes);
	}
	return local.text();
}

/** Reads a response body, stopping as soon as it passes the size cap. */
async function readCapped(
	response: Response,
	name: string,
	maxBytes: number
): Promise<string> {
	if (Number(response.headers.get("content-length") ?? "0") > maxBytes) {
		throw tooLarge(name, maxBytes);
	}
	const reader = response.body?.getReader();
	if (!reader) {
		return "";
	}
	const decoder = new TextDecoder();
	let text = "";
	let bytes = 0;
	for (;;) {
		// biome-ignore lint/performance/noAwaitInLoops: a stream is read in order
		const { done, value } = await reader.read();
		if (done) {
			break;
		}
		bytes += value.byteLength;
		if (bytes > maxBytes) {
			await reader.cancel();
			throw tooLarge(name, maxBytes);
		}
		text += decoder.decode(value, { stream: true });
	}
	return text + decoder.decode();
}

async function readRemote(
	baseUrl: string,
	name: string,
	maxBytes: number,
	fetcher: typeof fetch
): Promise<string> {
	const url = `${baseUrl.replace(TRAILING_SLASHES, "")}/${name}`;
	const response = await fetcher(url, {
		headers: { accept: "application/json" },
		redirect: "error",
		signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
	});
	if (!response.ok) {
		throw new Tf2CatalogUnavailable(
			`${name} could not be fetched (HTTP ${response.status})`
		);
	}
	return readCapped(response, name, maxBytes);
}

/**
 * A source of the TF2 folder's JSON files with a per-file cache. Loads of the
 * same file that overlap share one read.
 */
export function createTf2JsonSource(
	options: Tf2JsonSourceOptions
): Tf2JsonSource {
	const {
		baseUrl,
		dir,
		fetch: fetcher = fetch,
		maxBytes = TF2_JSON_MAX_BYTES,
		now = Date.now,
		ttlMs = TF2_JSON_TTL_MS,
	} = options;
	const entries = new Map<string, Entry>();

	async function read(name: string): Promise<unknown> {
		let text: string;
		if (dir) {
			text = await readLocal(dir, name, maxBytes);
		} else if (baseUrl) {
			text = await readRemote(baseUrl, name, maxBytes, fetcher);
		} else {
			throw new Tf2CatalogUnavailable(
				"The TF2 item data is not configured on this server"
			);
		}
		return JSON.parse(text) as unknown;
	}

	async function refresh(name: string, entry: Entry): Promise<unknown> {
		try {
			entry.value = await read(name);
			entry.loadedAt = now();
			entry.failedAt = 0;
			return entry.value;
		} catch (error) {
			entry.failedAt = now();
			if (entry.loadedAt > 0) {
				// The last good copy outlives a failed refresh.
				return entry.value;
			}
			throw error instanceof Tf2CatalogUnavailable
				? error
				: new Tf2CatalogUnavailable(`${name} could not be read`, error);
		} finally {
			entry.pending = null;
		}
	}

	return {
		configured: Boolean(dir || baseUrl),
		load(name) {
			if (!FILE_NAME.test(name)) {
				throw new Tf2CatalogUnavailable(`${name} is not a TF2 data file name`);
			}
			let entry = entries.get(name);
			if (!entry) {
				entry = { failedAt: 0, loadedAt: 0, pending: null, value: undefined };
				entries.set(name, entry);
			}
			const at = now();
			const fresh = entry.loadedAt > 0 && at - entry.loadedAt < ttlMs;
			if (fresh) {
				return Promise.resolve(entry.value);
			}
			const backingOff =
				entry.failedAt > 0 && at - entry.failedAt < TF2_JSON_RETRY_MS;
			if (backingOff) {
				return entry.loadedAt > 0
					? Promise.resolve(entry.value)
					: Promise.reject(
							new Tf2CatalogUnavailable(`${name} could not be read`)
						);
			}
			entry.pending ??= refresh(name, entry);
			return entry.pending;
		},
	};
}
