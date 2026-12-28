// How an uploaded plugin does on one server (titantf/titan#1749): which
// version it should have, whether that one loaded, and when it goes back.
// Pure rules; the reads and writes are in ./state.ts and ./read.ts.
import type { PluginUploadServerState } from "@hype/contracts/staff-plugin-uploads";
import type { PluginUploadServerRow } from "@hype/db";
import { PLUGIN_REPORT_MAX } from "@hype/game-contract";

import type { ReportDoc, UploadMode } from "./targets";

/** A server that stays silent this long with a new version in place: it crashes. */
export const SILENT_MS = 10 * 60_000;
/** A report this soon after the map start may still be the last map's. */
const REPORT_SLACK_MS = 2000;
const GOOD_KEPT = 5;
const FAILED_KEPT = 20;

/** What is kept of an upload on a server between two visits. */
export type Standing = Pick<
	PluginUploadServerRow,
	"error" | "failed" | "good" | "installed" | "liveSince" | "runs"
>;

export const NEW_STANDING: Standing = {
	error: "",
	failed: [],
	good: [],
	installed: null,
	liveSince: null,
	runs: null,
};

/**
 * The version a server should have: the one staff picked, or the last one that
 * worked there when that one failed. Null when there is none to go back to.
 */
export function wantedVersion(
	upload: { current: number; versions: readonly { number: number }[] },
	standing: Pick<Standing, "failed" | "good"> | null
): number | null {
	const failed = new Set(standing?.failed.map(({ number }) => number));
	if (!failed.has(upload.current)) {
		return upload.current;
	}
	const kept = new Set(upload.versions.map(({ number }) => number));
	return (
		standing?.good.find((number) => kept.has(number) && !failed.has(number)) ??
		null
	);
}

export interface Visit {
	/** From the host: its installed version, and whether the map started with it. */
	entry: { error: string; live: boolean; version: number | null };
	/** Plugin files of the installed version (`rocket.smx`). */
	files: readonly string[];
	/** False when nothing says how it does now: switched off, or another mode's map. */
	judged: boolean;
	/** Start of the current map; null when unknown. */
	mapStart: Date | null;
	mode: UploadMode;
	now: Date;
	/** Staff changed what this map loads after the report: a plugin missing from it proves nothing. */
	outdated: boolean;
	report: Pick<ReportDoc, "plugins" | "reportedAt"> | null;
}

/** Why the version did not load, by the server's own report; "" when it did, null when it does not say. */
function reportSays(visit: Visit): string | null {
	const { files, mode, outdated, report } = visit;
	const plugins = report?.plugins ?? [];
	const folder = mode === "mode" ? "disabled/" : "";
	let open = false;
	for (const file of files) {
		const wanted = `${folder}${file}`.toLowerCase();
		const plugin = plugins.find((p) => p.file.toLowerCase() === wanted);
		if (plugin?.status === "failed") {
			return `${file}: ${plugin.error || "SourceMod could not load it"}`;
		}
		if (plugin?.status === "running") {
			continue;
		}
		if (plugin || outdated || plugins.length >= PLUGIN_REPORT_MAX) {
			open = true;
		} else {
			return `${file}: SourceMod did not load it`;
		}
	}
	return open ? null : "";
}

function verdictOf(visit: Visit, liveSince: Date): string | null {
	const { judged, mapStart, now, report } = visit;
	const reportedAt = report?.reportedAt ?? null;
	if (
		reportedAt &&
		mapStart &&
		reportedAt.getTime() > mapStart.getTime() + REPORT_SLACK_MS
	) {
		return judged ? reportSays(visit) : null;
	}
	// One that this map does not load cannot be what stopped the server.
	const silent =
		judged &&
		reportedAt !== null &&
		reportedAt < liveSince &&
		now.getTime() - liveSince.getTime() > SILENT_MS;
	return silent
		? "The server stopped answering after this version was installed. It may crash the server"
		: null;
}

/** The standing after a visit, and the version that failed in it. */
export function judge(
	before: Standing,
	visit: Visit
): { failed: { message: string; number: number } | null; next: Standing } {
	const { entry, mapStart, now } = visit;
	const { version } = entry;
	const next: Standing = {
		...before,
		error: entry.error,
		installed: version,
		liveSince: null,
	};
	if (version === null) {
		return { failed: null, next: { ...next, runs: null } };
	}
	if (!entry.live) {
		return { failed: null, next };
	}
	const liveSince =
		before.installed === version && before.liveSince
			? before.liveSince
			: (mapStart ?? now);
	next.liveSince = liveSince;
	const verdict = verdictOf(visit, liveSince);
	if (verdict === null) {
		return { failed: null, next };
	}
	if (verdict === "") {
		next.runs = version;
		next.good = [
			version,
			...before.good.filter((number) => number !== version),
		].slice(0, GOOD_KEPT);
		return { failed: null, next };
	}
	next.runs = null;
	if (before.failed.some(({ number }) => number === version)) {
		return { failed: null, next };
	}
	const message = verdict.slice(0, 400);
	next.failed = [...before.failed, { at: now, message, number: version }].slice(
		-FAILED_KEPT
	);
	return { failed: { message, number: version }, next };
}

/** What staff see for one server. */
export function showStanding({
	mode,
	off,
	standing,
	upload,
}: {
	/** Null: the server should no longer have it. */
	mode: UploadMode | null;
	off: boolean;
	standing: Standing | null;
	upload: { current: number; versions: readonly { number: number }[] };
}): { message: string; state: PluginUploadServerState; wants: number | null } {
	if (mode === null) {
		return {
			message: standing?.error || "It leaves the server at the next map change",
			state: "removing",
			wants: null,
		};
	}
	const wants = wantedVersion(upload, standing);
	const failure = standing?.failed.find(
		({ number }) => number === upload.current
	);
	if (standing?.error) {
		return { message: standing.error, state: "failed", wants };
	}
	if (failure) {
		return { message: failure.message, state: "failed", wants };
	}
	if (off) {
		return {
			message: "Switched off for this server under Plugins",
			state: "off",
			wants,
		};
	}
	if (wants !== null && standing?.runs === wants) {
		return { message: "", state: "loaded", wants };
	}
	if (standing?.installed !== wants) {
		return {
			message: "The server fetches the files within a few minutes",
			state: "waiting",
			wants,
		};
	}
	return {
		message:
			mode === "mode"
				? "Ready. It loads on the next map of its game modes"
				: "Ready. It loads at the next map change",
		state: "waiting",
		wants,
	};
}
