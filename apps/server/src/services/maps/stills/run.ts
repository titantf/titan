// Map stills (titantf/titan#969): one backfill run over a list of maps. Per
// map, in the issue's order: the widest screen-shaped screenshot of its
// Workshop page, else its TF2 Wiki picture. A map whose source version was
// scraped before is not fetched again (unless forced). Without a dry run's
// writes nothing touches the bucket or the database beyond reads. A map
// picked as "capture" takes titan's own in-game capture instead (#803), and a
// "gamebanana:" pick a screenshot of its GameBanana page (#1557).
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { join, resolve } from "node:path";

import { STILL_PICKS } from "./picks";
import {
	chosenShot,
	fitsScreen,
	type MapRef,
	MIN_WIKI_ASPECT,
	MIN_WIKI_WIDTH,
	parsePicks,
	readInfobox,
	type StillPick,
	wikiPictureIndex,
} from "./rules";
import {
	fetchBytes,
	gamebananaMod,
	gamebananaPageUrl,
	gamebananaPicture,
	MAX_PICTURE_BYTES,
	type WorkshopItem,
	wikiContents,
	wikiFile,
	wikiMapPages,
	workshopItems,
	workshopPageUrl,
	workshopScreenshots,
} from "./sources";
import {
	encodeStill,
	type MediaBucket,
	measure,
	type SaveOptions,
	type ScrapedShot,
	saveScraped,
	scrapedVersions,
} from "./store";

export interface StillsOptions {
	/** null: a dry run (reads and measures, writes nothing). */
	bucket: MediaBucket | null;
	/** Fetch again even when this source version was scraped before. */
	force: boolean;
	log: (line: string) => void;
}

export interface StillsSummary {
	failed: string[];
	/** Maps with no picture anywhere: the admin's "needs a picture" list. */
	missing: string[];
	saved: number;
	skipped: number;
	unchanged: number;
}

/** A picture ready to store, or a reason the source gave none. */
type Found = { shot: ScrapedShot } | { unchanged: true } | null;

interface Context {
	items: Map<string, WorkshopItem>;
	options: StillsOptions;
	/** Loads the Wiki index on first use only (#803): capture-only runs never call the Wiki. */
	wikiPicture: (name: string) => Promise<string | null>;
}

/** The Workshop item of a map: the pick's, else the one the lists name. */
const workshopIdOf = (ref: MapRef, pick: StillPick) =>
	pick.kind === "workshop" ? pick.id : ref.workshopId;

async function fromWorkshop(
	ctx: Context,
	ref: MapRef,
	pick: StillPick,
	known: Set<string>
): Promise<Found> {
	const id = workshopIdOf(ref, pick);
	const item = id ? ctx.items.get(id) : undefined;
	if (!item) {
		return null;
	}
	const picked =
		pick.kind === "shot" || pick.kind === "workshop" ? pick.shot : null;
	const preview = pick.kind === "preview";
	const version = `workshop:${item.id}:${item.timeUpdated}:${preview ? "preview" : (picked ?? "auto")}`;
	if (known.has(version) && !ctx.options.force) {
		return { unchanged: true };
	}
	const urls = preview
		? [item.previewUrl ?? ""]
		: await workshopScreenshots(item.id);
	const order = picked ? [picked] : urls.map((_, i) => i + 1);
	const measured: { height: number; shot: number; width: number }[] = [];
	const sources = new Map<number, Uint8Array>();
	for (const shot of order) {
		const url = urls[shot - 1];
		if (!url) {
			continue;
		}
		// biome-ignore lint/performance/noAwaitInLoops: one picture a second, so Steam is not flooded.
		const source = await fetchBytes("steam", url, MAX_PICTURE_BYTES);
		const size = await measure(source);
		measured.push({ ...size, shot });
		sources.set(shot, source);
	}
	const best = chosenShot(measured, preview || picked !== null);
	const source = best ? sources.get(best.shot) : undefined;
	if (!(best && source)) {
		ctx.options.log(
			`  ${ref.name}: Workshop ${item.id} has no picture to take: a screenshot is screen-shaped and 1280 px or more, or picked by hand (${measured.map((m) => `${m.width}x${m.height}`).join(", ") || "none"})`
		);
		return null;
	}
	return {
		shot: {
			caption: `Steam Workshop: ${item.title}`,
			mapName: ref.name,
			sourceUrl: workshopPageUrl(item.id),
			sourceVersion: version,
			still: await encodeStill(source),
		},
	};
}

async function fromWiki(
	ctx: Context,
	ref: MapRef,
	pick: StillPick,
	known: Set<string>
): Promise<Found> {
	const name =
		pick.kind === "wiki" ? pick.file : await ctx.wikiPicture(ref.name);
	const file = name ? await wikiFile(name) : null;
	if (!(name && file)) {
		return null;
	}
	const version = `wiki:${name}:${file.sha1}`;
	if (known.has(version) && !ctx.options.force) {
		return { unchanged: true };
	}
	const forced = pick.kind === "wiki";
	if (
		!forced &&
		(file.width < MIN_WIKI_WIDTH ||
			!fitsScreen(file.width, file.height, MIN_WIKI_ASPECT))
	) {
		ctx.options.log(
			`  ${ref.name}: Wiki ${name} is ${file.width}x${file.height}, too small or not screen-shaped`
		);
		return null;
	}
	const source = await fetchBytes("wiki", file.url, MAX_PICTURE_BYTES);
	return {
		shot: {
			caption: `TF2 Wiki: ${name}`,
			mapName: ref.name,
			sourceUrl: file.descriptionUrl,
			sourceVersion: version,
			still: await encodeStill(source),
		},
	};
}

/** titan's own in-game captures, one `<map>.webp` each (scripts/game/mapshot). */
export const CAPTURES_DIR = "scripts/game/mapshot/covers";
export const CAPTURE_CREDIT = "In-game capture by titan.tf";
const ROOT = resolve(import.meta.dir, "../../../../../..");
const REPO_BLOB = "https://github.com/titantf/titan/blob/main";

async function fromCapture(
	ctx: Context,
	ref: MapRef,
	known: Set<string>
): Promise<Found> {
	const path = `${CAPTURES_DIR}/${ref.name}.webp`;
	if (!existsSync(join(ROOT, path))) {
		ctx.options.log(`  ${ref.name}: no ${path}`);
		return null;
	}
	const source = new Uint8Array(await readFile(join(ROOT, path)));
	const sha1 = createHash("sha1").update(source).digest("hex");
	const version = `capture:${sha1}`;
	if (known.has(version) && !ctx.options.force) {
		return { unchanged: true };
	}
	return {
		shot: {
			caption: CAPTURE_CREDIT,
			mapName: ref.name,
			sourceUrl: `${REPO_BLOB}/${path}`,
			sourceVersion: version,
			still: await encodeStill(source),
		},
	};
}

type GamebananaPick = Extract<StillPick, { kind: "gamebanana" }>;

/** Names the crop too, so another crop is a new picture and hides the old one. */
const gamebananaVersion = ({ crop, file, mod }: GamebananaPick) =>
	`gamebanana:${mod}:${file}${crop ? `@${crop.width}x${crop.height}+${crop.left}+${crop.top}` : ""}`;

async function fromGamebanana(
	ctx: Context,
	ref: MapRef,
	pick: GamebananaPick,
	known: Set<string>
): Promise<Found> {
	const version = gamebananaVersion(pick);
	if (known.has(version) && !ctx.options.force) {
		return { unchanged: true };
	}
	const { author, files } = await gamebananaMod(pick.mod);
	if (!files.includes(pick.file)) {
		ctx.options.log(
			`  ${ref.name}: GameBanana ${pick.mod} no longer has ${pick.file}`
		);
		return null;
	}
	return {
		shot: {
			caption: `Screenshot: ${author} via GameBanana`,
			mapName: ref.name,
			sourceUrl: gamebananaPageUrl(pick.mod),
			sourceVersion: version,
			still: await encodeStill(await gamebananaPicture(pick.file), pick.crop),
		},
	};
}

/** The picture a pick asks for: the capture or GameBanana, else Workshop, else the Wiki. */
async function findStill(
	ctx: Context,
	ref: MapRef,
	pick: StillPick,
	known: Set<string>
): Promise<Found> {
	if (pick.kind === "capture") {
		return await fromCapture(ctx, ref, known);
	}
	if (pick.kind === "gamebanana") {
		return await fromGamebanana(ctx, ref, pick, known);
	}
	return (
		(pick.kind === "wiki" ? null : await fromWorkshop(ctx, ref, pick, known)) ??
		(await fromWiki(ctx, ref, pick, known))
	);
}

type Outcome = "saved" | "skipped" | "unchanged" | "missing";

/** Every picture of a map: "missing" when one is, "saved" when one is new. */
async function stillsOf(ctx: Context, ref: MapRef): Promise<Outcome> {
	const picks = parsePicks(ref.name, STILL_PICKS[ref.name]);
	const keep = picks.flatMap((pick) =>
		pick.kind === "gamebanana" ? [gamebananaVersion(pick)] : []
	);
	const outcomes: Outcome[] = [];
	for (const [at, pick] of picks.entries()) {
		outcomes.push(
			// biome-ignore lint/performance/noAwaitInLoops: one picture at a time, the cover first.
			await stillOf(ctx, ref, pick, {
				byHand: pick.kind !== "auto",
				cover: at === 0,
				keep,
			})
		);
	}
	return (
		(["missing", "saved", "unchanged"] as const).find((o) =>
			outcomes.includes(o)
		) ?? "skipped"
	);
}

async function stillOf(
	ctx: Context,
	ref: MapRef,
	pick: StillPick,
	save: SaveOptions
): Promise<Outcome> {
	if (pick.kind === "skip") {
		return "skipped";
	}
	const known = await scrapedVersions(ref.name);
	const found = await findStill(ctx, ref, pick, known);
	if (!found) {
		return "missing";
	}
	if ("unchanged" in found) {
		return "unchanged";
	}
	const { still } = found.shot;
	const what = `${found.shot.caption}, ${still.width}x${still.height}, ${still.bytes.length} bytes`;
	if (!ctx.options.bucket) {
		ctx.options.log(`${ref.name}: would save ${what}`);
		return "saved";
	}
	const { coverSet } = await saveScraped(ctx.options.bucket, found.shot, save);
	ctx.options.log(`${ref.name}: saved ${what}${coverSet ? ", cover" : ""}`);
	return "saved";
}

/** The Wiki picture of each map name, from every English map page. */
async function wikiIndex(): Promise<(name: string) => string | null> {
	const contents = await wikiContents(await wikiMapPages());
	return wikiPictureIndex([...contents.values()].map(readInfobox));
}

/**
 * The Wiki index, read once and only when a map falls through to the Wiki
 * (#803): a run whose maps all have a capture or a Workshop picture never
 * calls the Wiki, which rate-limits the production box.
 */
function lazyWikiPicture(): (name: string) => Promise<string | null> {
	let index: Promise<(name: string) => string | null> | null = null;
	return async (name) => {
		index ??= wikiIndex();
		return (await index)(name);
	};
}

/** Backfills the stills of these maps, one at a time. */
export async function runStills(
	refs: readonly MapRef[],
	options: StillsOptions
): Promise<StillsSummary> {
	const ids = refs.flatMap((ref) =>
		parsePicks(ref.name, STILL_PICKS[ref.name]).flatMap(
			(pick) => workshopIdOf(ref, pick) ?? []
		)
	);
	const items = await workshopItems(ids);
	options.log(
		`${refs.length} maps, ${items.size} of ${new Set(ids).size} Workshop items found`
	);
	const ctx: Context = { items, options, wikiPicture: lazyWikiPicture() };
	const summary: StillsSummary = {
		failed: [],
		missing: [],
		saved: 0,
		skipped: 0,
		unchanged: 0,
	};
	for (const ref of refs) {
		try {
			// biome-ignore lint/performance/noAwaitInLoops: one map at a time, so Steam and the Wiki are not flooded.
			const outcome = await stillsOf(ctx, ref);
			if (outcome === "missing") {
				summary.missing.push(ref.name);
			} else {
				summary[outcome] += 1;
			}
		} catch (error) {
			const why = error instanceof Error ? error.message : String(error);
			options.log(`${ref.name}: failed, ${why}`);
			summary.failed.push(ref.name);
		}
	}
	return summary;
}
