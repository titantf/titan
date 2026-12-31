// What the folders and files of tf/custom are, in words, for the Installations
// page (pure, unit tested).
import { fileCount, type PackFile } from "./files-tree";
import type { ModSource } from "./gamebanana";

export type ContentType =
	| "titan_pack"
	| "hud"
	| "hitsound"
	| "map"
	| "skin"
	| "sound"
	| "config"
	| "other";

/** Where an entry comes from (src-tauri/src/custom/files.rs). */
export type Origin =
	/** A pack, HUD or mod from Downloads or GameBanana, by its name there. */
	| { kind: "download" | "gamebanana" | "titan_pack"; name: string }
	/** `set_aside`: old Titan 2 DLC the launcher moved; `game`: made by TF2. */
	| { kind: "game" | "manual" | "set_aside" };

export interface CustomEntry {
	chunks: string[];
	conflicts: number;
	contentType: ContentType;
	enabled: boolean;
	fileCount: number;
	kind: "folder" | "vpk" | "file";
	modified: number | null;
	name: string;
	origin: Origin;
	size: number;
	/** Where a GameBanana mod comes from. */
	source?: ModSource | null;
}

export interface CustomOverview {
	conflictCount: number;
	conflicts: { entries: string[]; path: string }[];
	customDir: string;
	disabledDir: string;
	entries: CustomEntry[];
	totalSize: number;
}

/** Part of `Commands` in types.ts. */
export interface InstallCommands {
	/** Every file of one entry: a folder's, or the ones inside a VPK. */
	list_custom_entry_files: {
		args: { enabled: boolean; name: string };
		result: PackFile[];
	};
}

export const TYPE_LABEL: Record<ContentType, string> = {
	config: "Config",
	hitsound: "Hitsound",
	hud: "HUD",
	map: "Map",
	other: "Other",
	skin: "Skin / model",
	sound: "Sounds",
	titan_pack: "Titan pack",
};

/** Type chips in a team colour (index.css `.ln-team`), the rest are plain. */
export const TYPE_TEAM: Partial<
	Record<ContentType, "blu" | "grn" | "red" | "ylw">
> = {
	hitsound: "ylw",
	hud: "blu",
	map: "grn",
	skin: "red",
};

/** Installed, updated and uninstalled on the Downloads page. */
export const fromDownloads = ({ origin }: CustomEntry) =>
	origin.kind === "download" || origin.kind === "titan_pack";

export function originText({ origin, source }: CustomEntry): string {
	switch (origin.kind) {
		case "download":
		case "titan_pack":
			return `${origin.name} from Downloads`;
		case "gamebanana":
			return source?.author
				? `by ${source.author}, from GameBanana`
				: "From GameBanana";
		case "game":
			return "Made by TF2";
		case "set_aside":
			return "Old Titan 2 DLC, set aside";
		default:
			return "Added by hand";
	}
}

/** The line under an entry's name: where it comes from and what it holds. */
export function aboutEntry(entry: CustomEntry): string {
	const parts = [originText(entry)];
	if (entry.kind === "folder") {
		parts.push(fileCount(entry.fileCount));
	} else if (entry.chunks.length > 0) {
		parts.push(`VPK in ${entry.chunks.length + 1} parts`);
	}
	return parts.join(" · ");
}

/** The folder an entry is in, as players know it. */
export const placeOf = ({ enabled }: { enabled: boolean }) =>
	enabled ? "tf/custom" : "tf/custom_disabled";

export type InstallFilter = "all" | "conflicts" | "disabled" | "enabled";

const KEEP: Record<InstallFilter, (entry: CustomEntry) => boolean> = {
	all: () => true,
	conflicts: (entry) => entry.conflicts > 0,
	disabled: (entry) => !entry.enabled,
	enabled: (entry) => entry.enabled,
};

export function filterEntries(
	entries: readonly CustomEntry[],
	filter: InstallFilter,
	query: string
): CustomEntry[] {
	const text = query.trim().toLowerCase();
	return entries.filter(
		(entry) =>
			KEEP[filter](entry) &&
			[entry.name, entry.source?.name ?? ""].some((name) =>
				name.toLowerCase().includes(text)
			)
	);
}

const EMPTY: Record<InstallFilter, string> = {
	all: "Nothing here yet. Mods, maps, HUDs and packs you install show up here.",
	conflicts: "No files are in conflict.",
	disabled: "Nothing is turned off.",
	enabled: "Everything is turned off.",
};

/** Said in place of the rows when none is left; `total` is without a filter. */
export function emptyText(
	total: number,
	filter: InstallFilter,
	query: string
): string {
	const text = query.trim();
	if (total > 0 && text) {
		return `Nothing here is called "${text}".`;
	}
	return EMPTY[total > 0 ? filter : "all"];
}
