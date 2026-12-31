// GameBanana's TF2 mods (src-tauri/src/content/mods/gamebanana): what the
// launcher asks for, and how a mod reads in a list (pure, unit tested). The
// question before some installs is in mod-question.ts.
import { formatNumber } from "./format";
import { editsNote } from "./moved-packs";
import type { PackView } from "./types";

/** Where an installed mod comes from (record.rs). */
export interface ModSource {
	author: string;
	fileId: number;
	id: number;
	/** In a few words; empty when the author gave none. */
	licence: string;
	name: string;
	picture: string | null;
	url: string;
	version: string;
}

export interface ModCategory {
	count: number;
	id: number;
	name: string;
}

export type ModSort = "liked" | "newest" | "popular" | "updated";

/** A mod in a list. Times are Unix seconds. */
export interface ModCard {
	added: number;
	author: string;
	category: string;
	/** Null when GameBanana didn't say. */
	downloads: number | null;
	id: number;
	licence: string;
	likes: number;
	name: string;
	picture: string | null;
	updated: number;
	views: number;
}

export interface ModList {
	mods: ModCard[];
	more: boolean;
	page: number;
}

export interface ModFile {
	added: number;
	/** GameBanana's own scan passed; only then it can be installed. */
	clean: boolean;
	downloads: number;
	id: number;
	md5: string;
	name: string;
	size: number;
}

export interface ModPage {
	added: number;
	author: string;
	category: string;
	/** Plain text with line breaks. */
	description: string;
	downloads: number;
	files: ModFile[];
	id: number;
	/** The author's own words. */
	licence: string;
	licenceName: string;
	likes: number;
	name: string;
	pictures: string[];
	updated: number;
	url: string;
	version: string;
	views: number;
}

/** Another entry of `tf/custom` with some of the same files. */
export interface ModClash {
	files: number;
	label: string;
	name: string;
}

/** One of the mods in a file, such as each colour of a HUD. */
export interface ModPart {
	/** How many of `files` can change the player's settings and keys. */
	configs: number;
	conflicts: ModClash[];
	files: number;
	id: string;
	name: string;
	/** Other parts with some of the same files. */
	overlaps: string[];
	size: number;
	/** HUDs that make room for this one. */
	turnsOff: ModClash[];
}

/** Asked instead of installing right away. */
export interface ModQuestion {
	configs: boolean;
	fileId: number;
	id: number;
	key: string;
	kind: "choose";
	parts: ModPart[];
	picked: string[];
}

export interface ModInstalled {
	key: string;
	kind: "installed";
	/** Edited files that this version replaced, now in `#your-edits`. */
	savedEdits?: number;
	/** Entries of `tf/custom` that made room. */
	turnedOff: string[];
	upToDate: boolean;
	version: string;
}

export interface ModChoice {
	configs: boolean;
	/** Where two hold the same file, the later one's is used. */
	parts: string[];
}

export interface ModUpdate {
	/** Null: the author added something else, so the player picks. */
	fileId: number | null;
	id: number;
}

export interface BrowseArgs {
	category?: number;
	page: number;
	query?: string;
	sort?: ModSort;
}

/** Part of `Commands` in types.ts. */
export interface GamebananaCommands {
	gamebanana_browse: { args: BrowseArgs; result: ModList };
	gamebanana_categories: { args: undefined; result: ModCategory[] };
	/** Drops a download whose question was closed. */
	gamebanana_discard: { args: { id: number }; result: null };
	gamebanana_install: {
		args: { choice?: ModChoice; fileId: number; id: number };
		result: ModInstalled | ModQuestion;
	};
	gamebanana_mod: { args: { id: number }; result: ModPage };
	gamebanana_updates: { args: undefined; result: ModUpdate[] };
}

/** A mod's folder in `tf/custom`, and the key of its progress. */
export const modKey = (id: number) => `gamebanana-${id}`;

const MOD_ITEM = /^mods\/([1-9]\d{0,9})$/u;

/** `#downloads/mods` and the pages under it. */
export const isModsItem = (item: string) =>
	item === "mods" || item.startsWith("mods/");

/** The mod of `#downloads/mods/<id>`; null for the list. */
export function modIdOf(item: string): number | null {
	const id = MOD_ITEM.exec(item)?.[1];
	return id ? Number(id) : null;
}

export const SORTS: { label: string; value: ModSort }[] = [
	{ label: "Most popular", value: "popular" },
	{ label: "Newest", value: "newest" },
	{ label: "Recently updated", value: "updated" },
	{ label: "Most liked", value: "liked" },
];

/** GameBanana answers a search from this many letters. */
const MIN_QUERY = 2;

export const isSearch = (query: string) => query.trim().length >= MIN_QUERY;

/** A search looks through every category; its best matches come first. */
export function browseArgs(
	view: { category: number | null; query: string; sort: ModSort },
	page: number
): BrowseArgs {
	if (isSearch(view.query)) {
		return { page, query: view.query.trim() };
	}
	return { category: view.category ?? undefined, page, sort: view.sort };
}

/** Every loaded page as one list; a mod that moved a page down is there once. */
export function modsOf(pages: readonly ModList[]): ModCard[] {
	const mods = new Map<number, ModCard>();
	for (const mod of pages.flatMap((page) => page.mods)) {
		if (!mods.has(mod.id)) {
			mods.set(mod.id, mod);
		}
	}
	return [...mods.values()];
}

const counted = (count: number, noun: string) =>
	`${formatNumber(count)} ${noun}${count === 1 ? "" : "s"}`;

type Figures = Pick<ModCard, "downloads" | "licence" | "likes">;

/** "12K downloads" and "CC by-nc-nd 4.0": a line each in a list row. */
export const modFigures = (mod: Figures): string[] =>
	[
		mod.downloads === null
			? counted(mod.likes, "like")
			: counted(mod.downloads, "download"),
		mod.licence,
	].filter(Boolean);

/** Both on one line: what a card says under the author. */
export const cardFigures = (mod: Figures) => modFigures(mod).join(" · ");

/** The same words as a download of Titan's own. */
export function modStatus(
	entry: { enabled: boolean } | undefined,
	update: ModUpdate | undefined
): PackView["status"] {
	if (!entry) {
		return "not_installed";
	}
	if (!entry.enabled) {
		return "disabled";
	}
	return update ? "outdated" : "installed";
}

/** Said once it is in. */
export function installedText(name: string, done: ModInstalled): string {
	if (done.upToDate) {
		return `${name} is up to date.`;
	}
	return [
		`${name} is installed.`,
		done.turnedOff.length > 0
			? `Turned off: ${done.turnedOff.join(", ")}.`
			: undefined,
		editsNote(done.savedEdits),
	]
		.filter(Boolean)
		.join(" ");
}
