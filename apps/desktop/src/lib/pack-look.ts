// How a download looks on the Downloads page (pure, unit tested): its team
// colour, its figures in words and what it is doing right now.
import { formatBytes, formatNumber } from "./format";
import { isMod, MODS } from "./mods";
import type { PackView, ProgressEvent, VerifyReport } from "./types";

export type Team = "blu" | "brand" | "grn" | "red";

const TEAMS: Record<string, Team> = {
	maps: "blu",
	"maps-arena": "grn",
	"maps-cp": "blu",
	"maps-ctf": "red",
	"maps-koth": "red",
	"maps-ma": "red",
	"maps-mvm": "blu",
	"maps-payload": "blu",
	"maps-slender": "red",
	"maps-winter": "blu",
	"mode-deathrun": "red",
	"mode-dodgeball": "blu",
	"mode-ff2": "red",
	"mode-jump": "grn",
	"mode-mvm": "blu",
	"mode-prophunt": "grn",
	"mode-sf2": "red",
	"mode-surf": "blu",
	"mode-szf": "red",
	"mode-vsh": "red",
	"mode-zombie": "grn",
};

/** The pack's team colour; Titan's own packs and new ones are Titan blue. */
export const packTeam = (key: string): Team =>
	MODS[key]?.team ?? TEAMS[key] ?? "brand";

const KB = 1024;
const MB = 1024 * KB;
const GB = 1024 * MB;

/** "1.4 GB", "248 MB" or "45 KB": no decimals below a gigabyte. */
export function sizeText(bytes: number): string {
	if (bytes >= GB) {
		return `${(bytes / GB).toFixed(1)} GB`;
	}
	return bytes > 0 && bytes < MB
		? `${Math.ceil(bytes / KB)} KB`
		: `${Math.round(bytes / MB)} MB`;
}

const MAPS = /\bmaps\b/iu;
const OTHER_FILES = /\b(?:icons|materials|missions|models|sounds|robots)\b/iu;

/** "27 maps" when a pack says it is maps only, else "7,275 files". */
export function packCount(
	pack: Pick<PackView, "description" | "key" | "local" | "remote">
): string {
	const count = pack.remote?.fileCount ?? pack.local?.fileCount ?? 0;
	const maps =
		!MODS[pack.key] &&
		MAPS.test(pack.description) &&
		!OTHER_FILES.test(pack.description);
	const noun = maps ? "map" : "file";
	return `${formatNumber(count)} ${noun}${count === 1 ? "" : "s"}`;
}

export const packSize = (pack: Pick<PackView, "local" | "remote">) =>
	pack.remote?.totalSize ?? pack.local?.size ?? 0;

/** The line under the pack's name: "27 maps · 1.1 GB", "HUD · 12 MB". */
export const packFigures = (
	pack: Pick<PackView, "description" | "key" | "local" | "remote">
) => `${MODS[pack.key]?.kind ?? packCount(pack)} · ${sizeText(packSize(pack))}`;

export type StateKind =
	| "failed"
	| "installed"
	| "none"
	| "off"
	| "running"
	| "update"
	| "waiting";

export interface PackState {
	kind: StateKind;
	/** Said on the card; empty when there is nothing to say. */
	label: string;
	/** 0 to 100 while it runs, null when that is not known. */
	percent: number | null;
}

const PHASE: Record<ProgressEvent["phase"], string> = {
	cancelled: "Stopping",
	done: "Finishing",
	downloading: "Downloading",
	failed: "Failed",
	fetching: "Starting",
	installing: "Installing",
	planning: "Comparing",
	staging: "Preparing",
	verifying: "Checking",
};

const STILL: Record<PackView["status"], PackState> = {
	disabled: { kind: "off", label: "Turned off", percent: null },
	installed: { kind: "installed", label: "Installed", percent: null },
	not_installed: { kind: "none", label: "", percent: null },
	outdated: { kind: "update", label: "Update", percent: null },
	removed: { kind: "off", label: "No longer offered", percent: null },
};

/** How far a running pack is: bytes when it downloads, else files. */
export function percentOf(event: ProgressEvent | undefined): number | null {
	if (!event) {
		return null;
	}
	const [done, total] =
		event.bytesTotal > 0
			? [event.bytesDone, event.bytesTotal]
			: [event.filesDone, event.filesTotal];
	return total > 0 ? Math.min(100, Math.round((done / total) * 100)) : null;
}

/** What the running packs do together, for Home: one line and one bar. */
export function runningSummary(
	packs: readonly Pick<PackView, "name">[],
	events: readonly ProgressEvent[]
): { line: string; percent: number | null } {
	const done = events.reduce((sum, e) => sum + e.bytesDone, 0);
	const total = events.reduce((sum, e) => sum + e.bytesTotal, 0);
	const [first] = events;
	const who = packs.length === 1 ? packs[0]?.name : `${packs.length} packs`;
	return {
		line: [
			packs.length > 0 ? who : null,
			first ? PHASE[first.phase] : "Starting",
			total > 0 ? `${formatBytes(done)} of ${formatBytes(total)}` : null,
		]
			.filter(Boolean)
			.join(" · "),
		percent: total > 0 ? Math.min(100, (done / total) * 100) : percentOf(first),
	};
}

export function packState(
	pack: Pick<PackView, "status">,
	now: { progress?: ProgressEvent; queued: boolean; running: boolean }
): PackState {
	const { progress, queued, running } = now;
	if (running) {
		const ended = progress?.phase === "failed" || progress?.phase === "done";
		return {
			kind: "running",
			label: progress && !ended ? PHASE[progress.phase] : "Starting",
			percent: ended ? null : percentOf(progress),
		};
	}
	if (queued) {
		return { kind: "waiting", label: "Waiting", percent: 0 };
	}
	if (progress?.phase === "failed") {
		return { kind: "failed", label: "Failed", percent: null };
	}
	return STILL[pack.status];
}

/**
 * Why an outdated pack isn't updating now: TF2 has its files open. Null when
 * nothing waits.
 */
export function waitNote(
	pack: Pick<PackView, "status" | "target">,
	now: { auto: boolean; playing: boolean }
): string | null {
	if (pack.status !== "outdated" || !now.playing) {
		return null;
	}
	if (now.auto) {
		return "Updates when you close TF2";
	}
	return pack.target === "pictures" ? null : "Close TF2 to update";
}

const countFiles = (n: number) => `${n} ${n === 1 ? "file" : "files"}`;

/** What Verify found wrong, and what puts it right. */
export function damageText(
	pack: Pick<PackView, "key" | "name">,
	report: VerifyReport,
	online: boolean
) {
	const { corrupted, missing } = report;
	const found = [
		missing.length > 0 && `${countFiles(missing.length)} missing`,
		corrupted.length > 0 && `${countFiles(corrupted.length)} changed`,
	]
		.filter(Boolean)
		.join(", ");
	let fix = "Repair it once you're back online.";
	if (online) {
		fix = isMod(pack.key)
			? "Repair puts the original files back and saves yours in #your-edits."
			: "Repair puts the original files back.";
	}
	return `${pack.name}: ${found}. ${fix}`;
}

/** Packs that need each other, in both directions. */
const GOES_WITH: string[][] = [
	["core", "maps-titan"],
	["mode-mvm", "maps-mvm", "maps-ma"],
];

/** The offered packs a player of this one also wants. */
export function relatedPacks<T extends { key: string }>(
	key: string,
	packs: T[]
): T[] {
	const group = GOES_WITH.find((keys) => keys.includes(key)) ?? [];
	return packs.filter((p) => p.key !== key && group.includes(p.key));
}
