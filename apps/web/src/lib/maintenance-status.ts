/**
 * The planned-stop status Infra sets WITHOUT restarting the web: a JSON file
 * the web server reads at request time (the proxy, /readyz), cached 30 s.
 *
 *   path:   MAINTENANCE_STATUS_FILE, default /run/titan-status/maintenance.json
 *   format: {"until":"2026-12-09T16:30:00+08:00","what":"importing data"}
 *           both optional; `until` an ISO time with an offset, `what` a short
 *           plain-text phrase for the headline (at most 40 characters)
 *   set:    write the file;  clear: delete it.
 *
 * A file that is there (a JSON object) means a planned stop: "titan.tf is
 * <what>." (default "importing data"). Missing, empty or broken means
 * nothing set; it never throws, and a broken or unreadable file is logged at
 * most once per 30 s (the cache). MAINTENANCE_ETA (env) stays the fallback
 * for `until`, and alone counts as a planned stop only while it is ahead (a
 * stale env value must not claim an import on a later unplanned outage).
 * Server only (node:fs); the browser gets the values from /readyz headers.
 */
import { readFileSync } from "node:fs";

import {
	cleanUntil,
	cleanWhat,
	DEFAULT_WHAT,
	type DownStatus,
	NOTHING_SET,
	upcomingTime,
} from "./api-down-copy";
import { maintenanceEta } from "./maintenance";
import { readRuntimeEnv } from "./runtime-env";

/** Notepad and PowerShell may save UTF-8 with a byte-order mark. */
const BOM = /^\uFEFF/;

export const STATUS_FILE_KEY = ["MAINTENANCE", "STATUS", "FILE"].join("_");
export const DEFAULT_STATUS_FILE = "/run/titan-status/maintenance.json";
export const STATUS_CACHE_MS = 30_000;
/**
 * A file whose `until` passed more than this long ago is a leftover (Infra
 * forgot to delete it): it counts as nothing set, so a later unplanned outage
 * never claims an import.
 */
export const STALE_FILE_MS = 6 * 3_600_000;

/** What the file says: nothing set, or a planned stop with optional fields. */
export type FileStatus =
	| { kind: "none" }
	| { kind: "broken"; reason: string }
	| { kind: "set"; until: string | null; what: string | null };

/** Parse the file's text. Empty is nothing set; not a JSON object is broken. */
export function parseStatusFile(text: string): FileStatus {
	if (!text.trim()) {
		return { kind: "none" };
	}
	let value: unknown;
	try {
		value = JSON.parse(text.replace(BOM, ""));
	} catch {
		return { kind: "broken", reason: "not JSON" };
	}
	if (!value || typeof value !== "object" || Array.isArray(value)) {
		return { kind: "broken", reason: "not a JSON object" };
	}
	const fields = value as { until?: unknown; what?: unknown };
	return {
		kind: "set",
		until: cleanUntil(fields.until),
		what: cleanWhat(fields.what),
	};
}

/**
 * The resolved status: the file wins (a time from MAINTENANCE_ETA when the
 * file has none), else MAINTENANCE_ETA while it is ahead, else nothing set.
 * A file whose time passed over {@link STALE_FILE_MS} ago is a leftover and
 * counts as no file.
 */
export function resolveStatus(
	file: FileStatus,
	envEta: string,
	now: number = Date.now()
): DownStatus {
	const eta = cleanUntil(envEta);
	const stale =
		file.kind === "set" &&
		file.until !== null &&
		Date.parse(file.until) < now - STALE_FILE_MS;
	if (file.kind === "set" && !stale) {
		return { until: file.until ?? eta, what: file.what ?? DEFAULT_WHAT };
	}
	return eta && upcomingTime(eta, now)
		? { until: eta, what: DEFAULT_WHAT }
		: NOTHING_SET;
}

export interface StatusReaderDeps {
	envEta: () => string;
	now: () => number;
	path: () => string;
	read: (path: string) => string;
	warn: (message: string) => void;
}

const errorCode = (error: unknown): string =>
	String((error as { code?: unknown } | null)?.code ?? "read error");

/** A cached reader (one file read per `cacheMs`); never throws. */
export function createStatusReader(
	deps: StatusReaderDeps,
	cacheMs: number = STATUS_CACHE_MS
): () => DownStatus {
	let file: FileStatus = { kind: "none" };
	let readAt = Number.NEGATIVE_INFINITY;
	const load = (path: string): FileStatus => {
		try {
			return parseStatusFile(deps.read(path));
		} catch (error) {
			const code = errorCode(error);
			return code === "ENOENT" || code === "ENOTDIR"
				? { kind: "none" }
				: { kind: "broken", reason: code };
		}
	};
	return () => {
		const now = deps.now();
		if (now - readAt >= cacheMs) {
			readAt = now;
			const path = deps.path();
			file = load(path);
			if (file.kind === "broken") {
				deps.warn(
					`maintenance status file ${path} ignored (${file.reason}); treated as nothing set`
				);
			}
		}
		try {
			return resolveStatus(file, deps.envEta(), now);
		} catch {
			return NOTHING_SET;
		}
	};
}

/** The web process's reader (env read at request time, like MAINTENANCE_MODE). */
export const maintenanceStatus = createStatusReader({
	envEta: () => maintenanceEta(),
	now: Date.now,
	path: () => readRuntimeEnv(STATUS_FILE_KEY) || DEFAULT_STATUS_FILE,
	read: (path) => readFileSync(path, "utf8"),
	warn: (message) => console.warn(message),
});
