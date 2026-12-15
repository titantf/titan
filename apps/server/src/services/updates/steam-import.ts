// Steam group announcements importer. Reads every post of the titantf group
// from Steam's public events JSON (the endpoint the Steam client and store
// use; it returns the original BBCode, exact post and edit times, 100 posts
// a request), converts the BBCode to the site's rich text format, re-hosts
// every picture, reads the poster's name from the post page (once a post),
// asks YouTube and Vimeo whether each video may be embedded (every run) and
// upserts one update row per post, keyed by the post id.
// Idempotent: a re-run changes only rows whose post changed and uploads
// nothing it already has. A post that cannot be converted is left out and
// reported (never a stub).
import { UPDATE_BODY_FORMAT } from "@hype/contracts/updates-limits";
import { UpdateEntryModel } from "@hype/db";
import { z } from "zod";

import { readBbcode, summaryOf, writeMarkdown } from "./bbcode/convert";
import { steamMajor, steamType } from "./classify";
import { rehostImage, type StoredMedia } from "./media";
import { freeSlug } from "./slug";
import { fetchSteamAuthor } from "./steam-author";
import type { SteamFetch } from "./steam-client";
import { type NotImported, type UpsertCounts, upsertEntry } from "./upsert";
import { checkVideos, storedVideos } from "./videos";

/** The titantf group's account id (clan_accountid). */
export const STEAM_CLAN_ACCOUNT_ID = 10_769_852;
export const STEAM_GROUP_URL = "https://steamcommunity.com/groups/titantf";
const PAGE_SIZE = 100;
/** More pages than the group will ever have; a guard against a loop. */
const MAX_PAGES = 100;
const EVENTS_MAX_BYTES = 16 * 1024 * 1024;

export const steamEventsUrl = (offset: number): string =>
	`https://store.steampowered.com/events/ajaxgetpartnereventspageable/?clan_accountid=${STEAM_CLAN_ACCOUNT_ID}&offset=${offset}&count=${PAGE_SIZE}&l=english`;

export const steamPostUrl = (id: string): string =>
	`${STEAM_GROUP_URL}/announcements/detail/${id}`;

const announcementSchema = z.object({
	body: z.string(),
	gid: z.string().regex(/^\d{1,20}$/),
	headline: z.string(),
	hidden: z.number().optional(),
	posttime: z.number().int().positive(),
	updatetime: z.number().int().nonnegative().optional(),
});

const eventsPageSchema = z.object({
	events: z
		.array(
			z.object({
				announcement_body: announcementSchema.nullable().optional(),
				hidden: z.number().nullable().optional(),
				published: z.boolean().nullable().optional(),
			})
		)
		// Past the last post Steam answers {"success":1} with no list.
		.default([]),
	success: z.number(),
});

export interface SteamPost {
	body: string;
	date: Date;
	editedAt: Date | null;
	id: string;
	title: string;
}

/** Every public post of the group, newest first, each once. */
export async function fetchSteamPosts(
	fetch: SteamFetch,
	signal?: AbortSignal
): Promise<SteamPost[]> {
	const posts = new Map<string, SteamPost>();
	for (let page = 0; page < MAX_PAGES; page += 1) {
		// biome-ignore lint/performance/noAwaitInLoops: pages are read one by one, politely
		const answer = await fetch(steamEventsUrl(page * PAGE_SIZE), {
			accept: "application/json",
			maxBytes: EVENTS_MAX_BYTES,
			signal,
		});
		const data = eventsPageSchema.parse(
			JSON.parse(answer.body.toString("utf8"))
		);
		if (data.success !== 1) {
			throw new Error(`Steam events answered success=${data.success}`);
		}
		if (data.events.length === 0) {
			break;
		}
		for (const event of data.events) {
			const post = event.announcement_body;
			if (!post || event.hidden || post.hidden || event.published === false) {
				continue;
			}
			const edited = post.updatetime && post.updatetime > post.posttime;
			posts.set(post.gid, {
				body: post.body,
				date: new Date(post.posttime * 1000),
				editedAt: edited ? new Date((post.updatetime ?? 0) * 1000) : null,
				id: post.gid,
				title: post.headline.trim(),
			});
		}
	}
	return [...posts.values()].sort(
		(a, b) => b.date.getTime() - a.date.getTime()
	);
}

export interface SteamImportResult extends UpsertCounts {
	fetched: number;
	notImported: NotImported[];
}

/** What earlier runs stored, so a re-run asks Steam only for what is new. */
export interface SteamKnown {
	/** Poster names by post id. */
	authors: Map<string, string>;
	/** Our copies of pictures, by original address. */
	media: Map<string, StoredMedia>;
	/** Last embed answer per video embed URL. */
	videos: Map<string, boolean>;
}

export const emptyKnown = (): SteamKnown => ({
	authors: new Map(),
	media: new Map(),
	videos: new Map(),
});

async function knownState(): Promise<SteamKnown> {
	const rows = await UpdateEntryModel.find({ "source.kind": "steam" })
		.select("author media source.id videos")
		.lean();
	const known = emptyKnown();
	for (const row of rows) {
		if (row.author) {
			known.authors.set(row.source.id, row.author);
		}
		for (const m of row.media) {
			known.media.set(m.originalUrl, { sha256: m.sha256, url: m.url });
		}
		for (const v of storedVideos(row.videos)) {
			known.videos.set(v.url, v.canEmbed);
		}
	}
	return known;
}

/** The update row of one post (pictures re-hosted first). */
export async function steamRow(
	post: SteamPost,
	fetch: SteamFetch,
	known: SteamKnown,
	signal?: AbortSignal
) {
	if (!post.title) {
		throw new Error("the post has no title");
	}
	const read = readBbcode(post.body);
	const media: {
		kind: "emoticon" | "image";
		originalUrl: string;
		sha256: string;
		url: string;
	}[] = [];
	for (const image of read.images) {
		// biome-ignore lint/performance/noAwaitInLoops: pictures are fetched one by one, politely
		const stored = await rehostImage(image.src, fetch, known.media, signal);
		media.push({
			kind: image.emoticon ? "emoticon" : "image",
			originalUrl: image.src,
			...stored,
		});
	}
	const urlOf = new Map(media.map((m) => [m.originalUrl, m.url]));
	const text = writeMarkdown(read, (src) => urlOf.get(src) ?? "");
	if (!text.trim()) {
		throw new Error("the post has no text");
	}
	const picture = media.find((m) => m.kind === "image");
	const sourceUrl = steamPostUrl(post.id);
	const author =
		known.authors.get(post.id) ??
		(await fetchSteamAuthor(sourceUrl, fetch, signal));
	if (author) {
		known.authors.set(post.id, author);
	}
	const videos = await checkVideos(read.videos, fetch, known.videos, signal);
	return {
		author,
		body: { format: UPDATE_BODY_FORMAT, text },
		cover: picture ? { alt: post.title, url: picture.url } : null,
		date: post.date,
		editedAt: post.editedAt,
		major: steamMajor(post.title),
		media,
		ref: null,
		source: { id: post.id, kind: "steam" as const, url: sourceUrl },
		summary: summaryOf(read, post.title),
		title: post.title,
		type: steamType(post.title),
		videos,
	};
}

/** Import (or refresh) every post of the group. */
export async function importSteamAnnouncements(opts: {
	fetch: SteamFetch;
	signal?: AbortSignal;
}): Promise<SteamImportResult> {
	const posts = await fetchSteamPosts(opts.fetch, opts.signal);
	const known = await knownState();
	const result: SteamImportResult = {
		created: 0,
		fetched: posts.length,
		notImported: [],
		unchanged: 0,
		updated: 0,
	};
	// Oldest first, so two posts with one title and day get -2 in post order.
	for (const post of [...posts].reverse()) {
		opts.signal?.throwIfAborted();
		try {
			// biome-ignore lint/performance/noAwaitInLoops: one post at a time keeps Steam requests paced
			const row = await steamRow(post, opts.fetch, known, opts.signal);
			const outcome = await upsertEntry(row, () =>
				freeSlug(row.title, row.date)
			);
			result[outcome] += 1;
		} catch (error) {
			if (opts.signal?.aborted) {
				throw error;
			}
			result.notImported.push({
				id: post.id,
				reason: error instanceof Error ? error.message : String(error),
				title: post.title,
				url: steamPostUrl(post.id),
			});
		}
	}
	return result;
}
