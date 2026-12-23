// This replica's view of the published TF2 item data (#1404). Which version
// is current is asked at most once a minute; a file is read and parsed once
// and kept while its content is the same. When the database cannot be asked,
// the last known data goes on being served.

import { promisify } from "node:util";
import { gunzip } from "node:zlib";

import { mongoose } from "@hype/db";

import { logEvent } from "../../../lib/request-log";
import { Tf2CatalogUnavailable, type Tf2JsonSource } from "./json-source";
import {
	type PublishedVersion,
	readCurrentVersion,
	readVersionFile,
} from "./store";

const unzip = promisify(gunzip);

/** Another replica's publish shows here after at most this long. */
export const PUBLISHED_TTL_MS = 60_000;
const CONNECTED = 1;

export interface StoredFile {
	/** The JSON, gzipped. */
	data: Buffer;
	sha256: string;
}

export interface PublishedDataOptions {
	/** False while the database cannot be asked (scripts, tests without one). */
	connected?: () => boolean;
	now?: () => number;
	readCurrent?: () => Promise<PublishedVersion | null>;
	readFile?: (version: string, name: string) => Promise<Buffer | null>;
}

export interface PublishedData {
	/** The current version; null before the first publish. Never throws. */
	current: () => Promise<PublishedVersion | null>;
	/** One published file, zipped; null when it is not published. */
	file: (name: string) => Promise<StoredFile | null>;
	/** Its parsed JSON: the same value until the content changes. */
	json: (name: string) => Promise<{ value: unknown } | null>;
	/** Ask the database again at the next read (after a publish here). */
	refresh: () => void;
}

interface Kept<T> {
	sha256: string;
	value: Promise<T>;
}

export function createPublishedData({
	connected = () => mongoose.connection.readyState === CONNECTED,
	now = Date.now,
	readCurrent = readCurrentVersion,
	readFile = readVersionFile,
}: PublishedDataOptions = {}): PublishedData {
	let known: PublishedVersion | null = null;
	let askedAt = Number.NEGATIVE_INFINITY;
	let pending: Promise<PublishedVersion | null> | null = null;
	const zipped = new Map<string, Kept<Buffer>>();
	const parsed = new Map<string, Kept<unknown>>();

	async function ask(): Promise<PublishedVersion | null> {
		try {
			known = await readCurrent();
		} catch (error) {
			logEvent("warn", { action: "tf2_data.version_unread" }, error);
		}
		askedAt = now();
		pending = null;
		return known;
	}

	function current(): Promise<PublishedVersion | null> {
		if (pending) {
			return pending;
		}
		if (now() - askedAt < PUBLISHED_TTL_MS || !connected()) {
			return Promise.resolve(known);
		}
		pending = ask();
		return pending;
	}

	/** The value made for this content, made once; a failure is not kept. */
	function once<T>(
		cache: Map<string, Kept<T>>,
		name: string,
		sha256: string,
		make: () => Promise<T>
	): Promise<T> {
		const last = cache.get(name);
		if (last?.sha256 === sha256) {
			return last.value;
		}
		const value = make();
		cache.set(name, { sha256, value });
		value.catch(() => {
			if (cache.get(name)?.value === value) {
				if (last) {
					cache.set(name, last);
				} else {
					cache.delete(name);
				}
			}
		});
		return value;
	}

	async function read(version: string, name: string): Promise<Buffer> {
		const data = await readFile(version, name);
		if (!data) {
			// Several publishes passed this replica by: ask for the version again.
			askedAt = Number.NEGATIVE_INFINITY;
			throw new Tf2CatalogUnavailable(`${name} is not stored any more`);
		}
		return data;
	}

	async function file(name: string): Promise<StoredFile | null> {
		const version = await current();
		const entry = version?.files.get(name);
		if (!(version && entry)) {
			return null;
		}
		const { sha256 } = entry;
		const last = zipped.get(name);
		try {
			const data = await once(zipped, name, sha256, () =>
				read(version.version, name)
			);
			return { data, sha256 };
		} catch (error) {
			if (last) {
				return { data: await last.value, sha256: last.sha256 };
			}
			throw error instanceof Tf2CatalogUnavailable
				? error
				: new Tf2CatalogUnavailable(`${name} could not be read`, error);
		}
	}

	return {
		current,
		file,
		async json(name) {
			const stored = await file(name);
			if (!stored) {
				return null;
			}
			const value = await once(
				parsed,
				name,
				stored.sha256,
				async () =>
					JSON.parse((await unzip(stored.data)).toString("utf8")) as unknown
			);
			return { value };
		},
		refresh() {
			askedAt = Number.NEGATIVE_INFINITY;
		},
	};
}

/** Reads the published data first, and `fallback` while there is none. */
export function publishedFirst(
	data: PublishedData,
	fallback: Tf2JsonSource
): Tf2JsonSource {
	return {
		configured: fallback.configured,
		async load(name) {
			const file = await data.json(name);
			return file ? file.value : fallback.load(name);
		},
	};
}

let published: PublishedData | undefined;

/** The running server's published item data. */
export function publishedTf2Data(): PublishedData {
	published ??= createPublishedData();
	return published;
}
