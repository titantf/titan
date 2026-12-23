// Collections on the Downloads page (#1542): the packs of one game mode on one
// card. What is inside, what is still to get, what may be removed and what to
// suggest (pure, unit tested). The parts stay normal packs with normal keys,
// so a part got through its collection is the same install everywhere.
import type { ContentCollection } from "./collection-types";
import { type PackState, packSize, percentOf, sizeText } from "./pack-look";
import { matchesSearch, packSection } from "./pack-sections";
import { canFetchPack } from "./pack-target";
import type { PackView, ProgressEvent } from "./types";

export interface PartView {
	kind: string;
	pack: PackView;
}

export interface CollectionView {
	description: string;
	key: string;
	name: string;
	parts: PartView[];
}

/** What runs and waits right now. */
export interface Now {
	progress: Partial<Record<string, ProgressEvent>>;
	/** Keys of the packs in the queue. */
	queued: readonly string[];
	running: (pack: PackView) => boolean;
}

const PREFIX = "collection-";

/** A collection's page is `#downloads/collection-<key>`. */
export const collectionItem = (key: string) => `${PREFIX}${key}`;

export const collectionOf = (item: string) =>
	item.startsWith(PREFIX) ? item.slice(PREFIX.length) : null;

/** The collections with their packs; one with a single pack is just that pack. */
export function collectionViews(
	collections: readonly ContentCollection[],
	packs: readonly PackView[]
): CollectionView[] {
	const byKey = new Map(packs.map((pack) => [pack.key, pack]));
	return collections
		.map((collection) => ({
			...collection,
			parts: collection.parts.flatMap(({ key, kind }) => {
				const pack = byKey.get(key);
				return pack ? [{ kind, pack }] : [];
			}),
		}))
		.filter((view) => view.parts.length > 1);
}

/** The first collection a pack is part of. */
export const collectionWith = (
	views: readonly CollectionView[],
	packKey: string
) => views.find((view) => view.parts.some((p) => p.pack.key === packKey));

/** Where a pack is on the page: a collection's parts are under Game modes. */
export const sectionWith =
	(views: readonly CollectionView[]) => (key: string, target?: string) =>
		collectionWith(views, key) ? "modes" : packSection(key, target);

/** Found by its own words or by those of a pack in it. */
export const matchesCollection = (view: CollectionView, query: string) =>
	matchesSearch(view, query) ||
	view.parts.some((part) => matchesSearch(part.pack, query));

const isInstalled = ({ pack }: PartView) => pack.local !== null;

export const installedParts = (view: CollectionView) =>
	view.parts.filter(isInstalled).length;

export const partsSize = (parts: readonly PartView[]) =>
	parts.reduce((sum, part) => sum + packSize(part.pack), 0);

/** "2 of 3 installed" */
const partly = (view: CollectionView) =>
	`${installedParts(view)} of ${view.parts.length} installed`;

/** "Collection · 3 parts · 8.7 GB" */
export const collectionFigures = (view: CollectionView) =>
	`Collection · ${view.parts.length} parts · ${sizeText(partsSize(view.parts))}`;

/** "Inside: Mann vs Machine, Mann vs Machine Maps, Machine Attacks Maps" */
export const collectionInside = (view: CollectionView) =>
	`Inside: ${view.parts.map((part) => part.pack.name).join(", ")}`;

/** The parts that Install gets: the missing and outdated ones, no others. */
export const partsToGet = (view: CollectionView) =>
	view.parts.filter(
		({ pack }) =>
			pack.remote &&
			(pack.status === "not_installed" || pack.status === "outdated")
	);

/** The button for `partsToGet`. */
export function getLabel(view: CollectionView) {
	if (installedParts(view) === 0) {
		return "Install";
	}
	return view.parts.every(isInstalled) ? "Update" : "Get the rest";
}

/** The first part whose last run failed, and that is still to get. */
export const failedPart = (view: CollectionView, now: Pick<Now, "progress">) =>
	partsToGet(view).find(
		({ pack }) => now.progress[pack.key]?.phase === "failed"
	);

/** How far all parts are together: what is installed counts as done. */
function overall(view: CollectionView, now: Now): number | null {
	const total = partsSize(view.parts);
	const done = view.parts.reduce((sum, { pack }) => {
		if (now.running(pack)) {
			const percent = percentOf(now.progress[pack.key]) ?? 0;
			return sum + (packSize(pack) * percent) / 100;
		}
		return pack.status === "installed" ? sum + packSize(pack) : sum;
	}, 0);
	return total > 0 ? Math.min(100, Math.round((done / total) * 100)) : null;
}

/** What the whole collection is doing: work first, then what is missing. */
export function collectionState(view: CollectionView, now: Now): PackState {
	const packs = view.parts.map((part) => part.pack);
	const has = (status: PackView["status"]) =>
		packs.some((pack) => pack.status === status);
	const running = packs.filter(now.running);
	if (running.length > 0) {
		const checking = running.every(
			(pack) => now.progress[pack.key]?.phase === "verifying"
		);
		return checking
			? { kind: "running", label: "Checking", percent: null }
			: { kind: "running", label: "Installing", percent: overall(view, now) };
	}
	if (packs.some((pack) => now.queued.includes(pack.key))) {
		return { kind: "waiting", label: "Waiting", percent: 0 };
	}
	if (failedPart(view, now)) {
		return { kind: "failed", label: "Failed", percent: null };
	}
	if (!view.parts.every(isInstalled)) {
		const label = installedParts(view) > 0 ? partly(view) : "";
		return { kind: "none", label, percent: null };
	}
	if (has("outdated")) {
		return { kind: "update", label: "Update", percent: null };
	}
	return has("disabled")
		? { kind: "off", label: "Partly turned off", percent: null }
		: { kind: "installed", label: "Installed", percent: null };
}

export interface Removal {
	/** Parts that stay, each with the installed collection that uses it. */
	keep: { pack: PackView; usedBy: string }[];
	remove: PackView[];
}

/** What removing a collection takes away and what it leaves. */
export function removalOf(
	view: CollectionView,
	views: readonly CollectionView[]
): Removal {
	const others = views.filter(
		(other) => other.key !== view.key && other.parts.every(isInstalled)
	);
	const removal: Removal = { keep: [], remove: [] };
	for (const { pack } of view.parts.filter(isInstalled)) {
		const user = collectionWith(others, pack.key);
		if (user) {
			removal.keep.push({ pack, usedBy: user.name });
		} else {
			removal.remove.push(pack);
		}
	}
	return removal;
}

/** The question before a collection is removed. */
export function removalText({ keep, remove }: Removal): string {
	const names = (packs: PackView[]) => packs.map((p) => p.name).join(", ");
	return [
		remove.length > 0
			? `Removes ${names(remove)} (${sizeText(remove.reduce((sum, p) => sum + packSize(p), 0))}).`
			: "Nothing is removed.",
		...keep.map(
			({ pack, usedBy }) => `${pack.name} stays: ${usedBy} uses it too.`
		),
	].join(" ");
}

export interface Suggestion {
	/** The collection's key: it is suggested once. */
	key: string;
	keys: string[];
	name: string;
	size: number;
	text: string;
}

const OTHER_HALF = [
	["maps", "assets", "You have the maps. Get the models and sounds too?"],
	["assets", "maps", "You have the models and sounds. Get the maps too?"],
] as const;

/**
 * The other half of a collection, for a player with only its maps or only its
 * models and sounds. One at a time, and never one from `seen`.
 */
export function suggestionFor(
	views: readonly CollectionView[],
	now: { queued: readonly string[]; seen: readonly string[]; tf2Found: boolean }
): Suggestion | null {
	for (const view of views.filter((v) => !now.seen.includes(v.key))) {
		for (const [have, want, text] of OTHER_HALF) {
			const got = view.parts.filter((part) => part.kind === have);
			const other = view.parts.filter((part) => part.kind === want);
			const missing = other.every(
				({ pack }) =>
					pack.status === "not_installed" &&
					canFetchPack(pack, now.tf2Found) &&
					!now.queued.includes(pack.key)
			);
			const inUse = got.some(
				({ pack }) => pack.local !== null && pack.status !== "disabled"
			);
			if (other.length > 0 && missing && inUse) {
				return {
					key: view.key,
					keys: other.map((part) => part.pack.key),
					name: view.name,
					size: partsSize(other),
					text,
				};
			}
		}
	}
	return null;
}
