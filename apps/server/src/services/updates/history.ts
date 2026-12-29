// One-time data step (#4588): everything that came to Titan 3 since its first
// day, written up on the date it went live. The big things get an entry of
// their own (./history/, a file for each area); the small fixes go under the
// day's own entry (./history/days.json), and all of them get pictures.
//
// Quiet on purpose. `movedAt` keeps the new rows out of the unread counters, and
// without `game` and `shows` no chat line, Discord post or mail goes out. The
// days that were there keep their row, address, likes and date;
// `staffEditedAt` keeps ./github-releases.ts from writing over them.
//
// Our copies of the pictures are made first. One that cannot be read, or that is
// not the picture that was looked at, stops the step: nothing is written and the
// next run tries again.
//
// To undo: the marker in `data_migrations` has the text, cover, pictures and
// staff mark of every day as they were before.
import {
	UPDATE_BODY_FORMAT,
	type UpdateSourceKind,
	type UpdateType,
	updatePath,
} from "@hype/contracts/updates-limits";
import { mongoose, UpdateEntryModel } from "@hype/db";
import { isDuplicateKeyError } from "@hype/db/lib/errors";
import { withTransaction } from "@hype/db/lib/tx";

import days from "./history/days.json";
import game from "./history/game.json";
import items from "./history/items.json";
import launch from "./history/launch.json";
import launcher from "./history/launcher.json";
import modes from "./history/modes.json";
import pets from "./history/pets.json";
import play from "./history/play.json";
import social from "./history/social.json";
import web from "./history/web.json";
import { rehostImage, type StoredMedia } from "./media";
import {
	type EntryPicture,
	fetchPicture,
	withoutPictures,
	withPictures,
} from "./release-pictures";
import { freeSlug } from "./slug";
import type { SteamFetch } from "./steam-client";

export const HISTORY_MIGRATION_ID = "updates-history-4588";
const HEADING = "## Also on this day";
const PICTURE_RE = /\(pic:(\d+)\)/g;
/** Pictures read at the same time. */
const AT_ONCE = 6;

export interface HistoryPicture {
	alt: string;
	/** The bytes that were looked at before they went in here. */
	sha256: string;
	url: string;
}
/** A new entry. `(pic:1)` in the text is its first picture, the cover. */
export interface HistoryEntry {
	body: string;
	date: string;
	id: string;
	link: string;
	major: boolean;
	pictures: HistoryPicture[];
	summary: string;
	title: string;
	type: UpdateType;
}
/** What an entry that is there already gets. */
export interface HistoryDay {
	add: string;
	id: string;
	kind: UpdateSourceKind;
	pictures: HistoryPicture[];
}
export interface History {
	days: HistoryDay[];
	entries: HistoryEntry[];
}

/** Of one moment the big one goes in last: the list has it on top. */
const byDate = (a: HistoryEntry, b: HistoryEntry): number =>
	Date.parse(a.date) - Date.parse(b.date) || Number(a.major) - Number(b.major);

export const HISTORY: History = {
	days: days as HistoryDay[],
	entries: (
		[
			game,
			items,
			launch,
			launcher,
			modes,
			pets,
			play,
			social,
			web,
		].flat() as HistoryEntry[]
	).toSorted(byDate),
};

export type HistoryResult =
	| { created: number; pictures: number; updated: number }
	/** Days without a row: not the live site's database, so nothing is written. */
	| { missing: string[] };

/** A day's entry as it was before the step. */
interface DayBefore {
	body: unknown;
	cover: unknown;
	id: string;
	kind: UpdateSourceKind;
	media: unknown;
	staffEditedAt: Date | null;
}

interface Marker {
	_id: string;
	at: Date;
	before: DayBefore[];
	created: number;
	pictures: number;
	updated: number;
}

const markers = () => mongoose.connection.collection<Marker>("data_migrations");

/** Our copies of all these pictures, by address. */
async function copies(
	pictures: readonly HistoryPicture[],
	fetch: SteamFetch,
	signal?: AbortSignal
): Promise<Map<string, StoredMedia>> {
	const known = new Map<string, StoredMedia>();
	const all = [...new Map(pictures.map((p) => [p.url, p])).values()];
	for (let at = 0; at < all.length; at += AT_ONCE) {
		// biome-ignore lint/performance/noAwaitInLoops: a few at a time, not all at once
		await Promise.all(
			all.slice(at, at + AT_ONCE).map(async ({ sha256, url }) => {
				const copy = await rehostImage(url, fetch, known, signal);
				if (copy.sha256 !== sha256) {
					throw new Error(`not the picture that was looked at: ${url}`);
				}
			})
		);
	}
	return known;
}

const ours = (
	pictures: readonly HistoryPicture[],
	known: Map<string, StoredMedia>
): EntryPicture[] =>
	pictures.map(({ alt, url }) => {
		const copy = known.get(url);
		if (!copy) {
			throw new Error(`no copy of ${url}`);
		}
		return { ...copy, alt, originalUrl: url };
	});

/** The fields a row gets from its pictures: the first one is the cover. */
const pictureFields = (pictures: readonly EntryPicture[]) => ({
	cover: pictures[0] ? { alt: pictures[0].alt, url: pictures[0].url } : null,
	media: pictures.map(({ originalUrl, sha256, url }) => ({
		kind: "image" as const,
		originalUrl,
		sha256,
		url,
	})),
});

async function newRow(
	entry: HistoryEntry,
	known: Map<string, StoredMedia>,
	now: Date
) {
	const { body, id, link, major, summary, title, type } = entry;
	const date = new Date(entry.date);
	const pictures = ours(entry.pictures, known);
	const slug = await freeSlug(title, date);
	const text = body.replace(PICTURE_RE, (_, n: string) => {
		const picture = pictures[Number(n) - 1];
		if (!picture) {
			throw new Error(`${id} has no picture ${n}`);
		}
		return `(${picture.url})`;
	});
	return {
		...pictureFields(pictures),
		body: { format: UPDATE_BODY_FORMAT, text },
		date,
		link,
		major,
		movedAt: now,
		slug,
		source: {
			id: `history-${id}`,
			kind: "titan" as const,
			url: updatePath(slug),
		},
		summary,
		title,
		type,
	};
}

/** The day's own text, then the small fixes, then the pictures. */
const dayText = (text: string, add: string, pictures: EntryPicture[]) =>
	withPictures(
		[withoutPictures(text), ...(add ? [HEADING, add] : [])].join("\n\n"),
		pictures
	);

const rowOf = ({ id, kind }: HistoryDay) => ({
	"source.id": id,
	"source.kind": kind,
});

async function write(
	history: History,
	known: Map<string, StoredMedia>,
	rows: Awaited<ReturnType<typeof newRow>>[],
	now: Date,
	session: mongoose.ClientSession
): Promise<HistoryResult | null> {
	if (await markers().findOne({ _id: HISTORY_MIGRATION_ID }, { session })) {
		return null;
	}
	const before: DayBefore[] = [];
	for (const day of history.days) {
		// biome-ignore lint/performance/noAwaitInLoops: one session takes one command at a time
		const row = await UpdateEntryModel.findOne(rowOf(day), null, { session })
			.select("body cover media staffEditedAt")
			.lean();
		before.push({
			body: row?.body ?? null,
			cover: row?.cover ?? null,
			id: day.id,
			kind: day.kind,
			media: row?.media ?? [],
			staffEditedAt: row?.staffEditedAt ?? null,
		});
		const pictures = ours(day.pictures, known);
		await UpdateEntryModel.updateOne(
			rowOf(day),
			{
				$set: {
					...pictureFields(pictures),
					body: {
						format: UPDATE_BODY_FORMAT,
						text: dayText(row?.body?.text ?? "", day.add, pictures),
					},
					staffEditedAt: now,
				},
			},
			{ runValidators: true, session, timestamps: false }
		);
	}
	await UpdateEntryModel.create(rows, { ordered: true, session });
	const result = {
		created: rows.length,
		pictures: known.size,
		updated: history.days.length,
	};
	await markers().insertOne(
		{ _id: HISTORY_MIGRATION_ID, at: now, before, ...result },
		{ session }
	);
	return result;
}

/** Runs the step once; null when the marker says it already ran. */
export async function writeHistoryOnce({
	fetch = fetchPicture,
	history = HISTORY,
	now = new Date(),
	signal,
}: {
	fetch?: SteamFetch;
	history?: History;
	now?: Date;
	signal?: AbortSignal;
} = {}): Promise<HistoryResult | null> {
	if (await markers().findOne({ _id: HISTORY_MIGRATION_ID })) {
		return null;
	}
	const there = await UpdateEntryModel.find({
		"source.id": { $in: history.days.map(({ id }) => id) },
	})
		.select("source")
		.lean();
	const has = new Set(there.map(({ source }) => `${source.kind} ${source.id}`));
	const missing = history.days
		.map(({ id, kind }) => `${kind} ${id}`)
		.filter((key) => !has.has(key));
	if (missing.length > 0) {
		return { missing };
	}
	const known = await copies(
		[...history.entries, ...history.days].flatMap(({ pictures }) => pictures),
		fetch,
		signal
	);
	const rows = await Promise.all(
		history.entries.map((entry) => newRow(entry, known, now))
	);
	try {
		return await withTransaction((session) =>
			write(history, known, rows, now, session)
		);
	} catch (error) {
		// Another replica wrote the marker first.
		if (
			isDuplicateKeyError(error) &&
			(await markers().findOne({ _id: HISTORY_MIGRATION_ID }))
		) {
			return null;
		}
		throw error;
	}
}
