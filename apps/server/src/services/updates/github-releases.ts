// The GitHub releases of titan.tf as updates (#1962): one entry a day, in plain
// words, with a link to the full notes. An AI writes it (./releases/ai.ts,
// #1999); without one the lines are picked by rules (./releases/plain.ts). It
// grows while the day goes on and is written only when its notes changed. Staff
// can edit or hide it in Admin → Updates; from then on it is theirs.
//
// An entry only names what players have: a release counts on the day it went
// live (./live-releases.ts), not when it was published. Its pictures are the
// proof pictures of the finished issues (./release-pictures.ts, #4588).
//
// Quiet: it shows in the lists, and nobody gets a chat line or a Discord post.
// The repository is public, so the read needs no token; with one the limit is
// higher.
import { createHash } from "node:crypto";

import { UPDATE_BODY_FORMAT } from "@hype/contracts/updates-limits";
import { UpdateEntryModel } from "@hype/db";

import { ENV } from "../../env.server";
import { logEvent } from "../../lib/request-log";
import { type GithubFetch, headersFor } from "../github/contributors";
import { clip } from "./bbcode/convert";
import { type LiveNow, liveNow, liveReleases, readFrom } from "./live-releases";
import type { StoredMedia } from "./media";
import {
	pick as picturesFor,
	picturesIn,
	storePictures,
	withoutPictures,
	withPictures,
} from "./release-pictures";
import { writeWithAi } from "./releases/ai";
import { type AskAi, serverAi } from "./releases/opencode";
import {
	plainBody,
	plainNotes,
	plainSummary,
	type ReleaseNote,
	type SourceLine,
	sourceLines,
} from "./releases/plain";
import { freeSlug } from "./slug";
import type { SteamFetch } from "./steam-client";

const REPO_URL = "https://github.com/titantf/titan";
const API_URL = "https://api.github.com/repos/titantf/titan/releases";
const PER_PAGE = 100;
/** A busy day has about 200 releases, and the first run reads every day. */
const MAX_PAGES = 40;
const FETCH_TIMEOUT_MS = 20_000;
const DAY_MS = 86_400_000;
/** How long a day's entry shows in the games. */
const IN_GAME_DAYS = 30;
/** The first day with an entry, and how far back a run looks for unwritten ones. */
const FIRST_DAY = "2026-12-15";
const LOOK_BACK_DAYS = 14;
/** Days written at the same time: the AI needs a minute or two for a busy one. */
const AT_ONCE = 4;
/** Today waits until there is this much to say; a day that is over does not. */
const MIN_LINES = 3;

export interface Release extends ReleaseNote {
	at: Date;
	/** The commit it was built from (a launcher release only says `main`). */
	commit: string;
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
	typeof value === "object" && value !== null;

/** A published release, or null for a draft and for what is not a release. */
function readRelease(value: unknown): Release | null {
	if (
		!isRecord(value) ||
		value.draft === true ||
		typeof value.tag_name !== "string" ||
		typeof value.published_at !== "string"
	) {
		return null;
	}
	const at = new Date(value.published_at);
	return Number.isNaN(at.getTime())
		? null
		: {
				at,
				body: typeof value.body === "string" ? value.body : "",
				commit:
					typeof value.target_commitish === "string"
						? value.target_commitish
						: "",
				tag: value.tag_name,
			};
}

export interface ReleaseReadOptions {
	fetch?: GithubFetch;
	signal?: AbortSignal;
}

/**
 * The releases since `since`, newest first; a text when GitHub did not answer
 * all of it. A day is then left as it is: half a day would undo the other half.
 */
export async function readReleases(
	since: Date,
	options: ReleaseReadOptions = {}
): Promise<Release[] | string> {
	const doFetch = options.fetch ?? fetch;
	const found: Release[] = [];
	for (let page = 1; page <= MAX_PAGES; page += 1) {
		const timeout = AbortSignal.timeout(FETCH_TIMEOUT_MS);
		let rows: unknown;
		try {
			// biome-ignore lint/performance/noAwaitInLoops: the next page is only asked for when this one is all recent
			const res = await doFetch(
				`${API_URL}?per_page=${PER_PAGE}&page=${page}`,
				{
					headers: headersFor(ENV.GITHUB_SYNC_TOKEN),
					signal: options.signal
						? AbortSignal.any([options.signal, timeout])
						: timeout,
				}
			);
			if (!res.ok) {
				return `GitHub answered ${res.status}`;
			}
			rows = await res.json();
		} catch (error) {
			return `GitHub not read: ${error instanceof Error ? error.message : String(error)}`;
		}
		if (!Array.isArray(rows)) {
			return "GitHub sent no list";
		}
		const releases = rows.flatMap((row) => readRelease(row) ?? []);
		const recent = releases.filter((release) => release.at >= since);
		found.push(...recent);
		// A page of drafts only says nothing about the next one.
		const past = releases.length > 0 && recent.length === 0;
		if (rows.length < PER_PAGE || past) {
			break;
		}
	}
	return found.sort((a, b) => b.at.getTime() - a.at.getTime());
}

const PLUGIN_TAG_RE = /^plugins-v\d/;

/** The full notes: the one release, or everything between the day's first and last. */
function notesLink(releases: readonly Release[]): string {
	const [newest] = releases;
	if (newest && releases.length === 1) {
		return `${REPO_URL}/releases/tag/${newest.tag}`;
	}
	const plugins = releases.filter(({ tag }) => PLUGIN_TAG_RE.test(tag));
	const [last] = plugins;
	const first = plugins.at(-1);
	return first && last && first !== last
		? `${REPO_URL}/compare/${first.tag}...${last.tag}`
		: `${REPO_URL}/releases`;
}

const dayName = (day: string): string =>
	new Date(`${day}T00:00:00Z`).toLocaleDateString("en-GB", {
		day: "numeric",
		month: "long",
		timeZone: "UTC",
	});

type DayResult =
	| "created"
	/** The AI did not answer well: the text it has stays until the next run. */
	| "kept"
	| "same"
	| "staff"
	| "updated"
	| "waiting";

interface DayText {
	body: string;
	summary: string;
	title?: string;
	writtenFrom?: string;
}

interface DayOptions {
	/** Null = no AI on this server: the plain lines. */
	ai?: AskAi | null;
	/** Which day it is (UTC), for what is past. */
	now?: Date;
	/** Reads a picture of the notes; tests pass their own. */
	pictures?: SteamFetch;
	signal?: AbortSignal;
}

const dayOf = (date: Date): string => date.toISOString().slice(0, 10);

/** Raise the number to have every day of the window written again. */
const WRITER = "1";

/** What the AI reads, as one short mark: the same lines give the same mark. */
const markOf = (lines: readonly SourceLine[]): string =>
	`${WRITER}:${createHash("sha256").update(JSON.stringify(lines)).digest("hex")}`;

/** The lines picked by rules, for when there is no AI text. */
function plainText(
	releases: readonly Release[],
	minLines: number
): DayText | null {
	const notes = plainNotes(releases);
	const lines = notes.added.length + notes.fixed.length + notes.launcher.length;
	return lines < minLines
		? null
		: { body: plainBody(notes), summary: clip(plainSummary(notes)) };
}

/** The AI's text, or null when there is none to use; the reason is logged. */
async function aiText(
	day: string,
	lines: readonly SourceLine[],
	ai: AskAi,
	options: { signal?: AbortSignal; title?: string }
): Promise<DayText | null> {
	const text = await writeWithAi(day, lines, ai, options);
	if (typeof text === "string") {
		logEvent("warn", { action: "updates.ai_text", day, reason: text });
		return null;
	}
	return { ...text, writtenFrom: markOf(lines) };
}

const endsAt = (date: Date): Date =>
	new Date(date.getTime() + IN_GAME_DAYS * DAY_MS);

/** What a new text changes in the entry. */
const fieldsOf = (text: DayText, releases: readonly Release[]) => ({
	summary: text.summary,
	type: sourceLines(releases).every((line) => line.fix)
		? ("fix" as const)
		: ("new" as const),
	...(text.title ? { title: text.title } : {}),
	...(text.writtenFrom ? { writtenFrom: text.writtenFrom } : {}),
});

const keyOf = (day: string) => ({
	"source.id": day,
	"source.kind": "github" as const,
});

const rowOf = (day: string) =>
	UpdateEntryModel.findOne(keyOf(day))
		.select(
			"body.text cover date game link media staffEditedAt summary title writtenFrom"
		)
		.lean();
type Row = Awaited<ReturnType<typeof rowOf>>;

/** The new text of a day, or why it keeps what it has. */
async function textFor(
	day: string,
	releases: readonly Release[],
	row: Row,
	{ ai, now, signal }: DayOptions & { now: Date }
): Promise<DayText | "kept" | "same" | "waiting"> {
	const lines = sourceLines(releases);
	const past = day < dayOf(now);
	const minLines = past ? 1 : MIN_LINES;
	const written = row?.writtenFrom;
	if (lines.length < minLines) {
		return "waiting";
	}
	if (written && written === markOf(lines)) {
		return "same";
	}
	const title = written ? row?.title : undefined;
	const byAi = ai ? await aiText(day, lines, ai, { signal, title }) : null;
	if (byAi) {
		return byAi;
	}
	// An entry that is there keeps its text while the AI fails.
	if (row && (ai || written)) {
		return "kept";
	}
	// Without one, a day that is over or a stopped run waits for the AI.
	if (ai && (past || signal?.aborted)) {
		return "waiting";
	}
	const plain = plainText(releases, minLines);
	const same = row?.body && withoutPictures(row.body.text) === plain?.body;
	return same ? "same" : (plain ?? "waiting");
}

/** The text with its pictures; the ones it has are not read again. */
async function illustrated(
	text: { body: string; summary: string; title: string },
	releases: readonly Release[],
	row: Row,
	{ pictures: fetch, signal }: DayOptions
) {
	const known = new Map<string, StoredMedia>(
		(row?.media ?? []).map(({ originalUrl, sha256, url }) => [
			originalUrl,
			{ sha256, url },
		])
	);
	const pictures = await storePictures(
		picturesFor(picturesIn(releases), text),
		{
			fetch,
			known,
			signal,
		}
	);
	const [first] = pictures;
	return {
		body: {
			format: UPDATE_BODY_FORMAT,
			text: withPictures(text.body, pictures),
		},
		...(first ? { cover: { alt: first.alt, url: first.url } } : {}),
		media: pictures.map(({ originalUrl, sha256, url }) => ({
			kind: "image" as const,
			originalUrl,
			sha256,
			url,
		})),
	};
}

/** Write the entry of one day (`2026-12-24`, UTC) from its releases, newest first. */
export async function writeDay(
	day: string,
	releases: readonly Release[],
	{ ai = null, now = new Date(), pictures, signal }: DayOptions = {}
): Promise<DayResult> {
	const row = await rowOf(day);
	if (row?.staffEditedAt) {
		return "staff";
	}
	const [newest] = releases;
	const text = await textFor(day, releases, row, { ai, now, signal });
	const link = notesLink(releases);
	if (!newest || text === "kept" || text === "waiting") {
		return text === "kept" ? text : "waiting";
	}
	const name = `Update of ${dayName(day)}`;
	const written = text === "same" ? null : text;
	const shown = await illustrated(
		{
			body: written?.body ?? withoutPictures(row?.body?.text ?? ""),
			summary: written?.summary ?? row?.summary ?? "",
			title: written?.title ?? row?.title ?? name,
		},
		releases,
		row,
		{ pictures, signal }
	);
	if (!written && row?.link === link && row.body?.text === shown.body.text) {
		return "same";
	}
	const change = {
		...shown,
		link,
		source: { id: day, kind: "github" as const, url: link },
		...(written ? fieldsOf(written, releases) : {}),
	};
	if (row) {
		// Guarded: an edit by staff in this moment stays.
		const { modifiedCount } = await UpdateEntryModel.updateOne(
			{ ...keyOf(day), staffEditedAt: null },
			{
				$set: {
					...change,
					...(row.game ? { "game.endsAt": endsAt(row.date) } : {}),
				},
			},
			{ runValidators: true }
		);
		return modifiedCount > 0 ? "updated" : "staff";
	}
	// The date stays as the day goes on, so it is new to a player once.
	const date = newest.at;
	await UpdateEntryModel.create({
		title: name,
		...change,
		date,
		game: { endsAt: endsAt(date), startsAt: date, toldAt: date },
		// Written up long after: in the lists, but not news to anyone.
		...(day < dayOf(new Date(now.getTime() - DAY_MS)) ? { movedAt: now } : {}),
		// The headline can change while the day goes on, the address does not.
		slug: await freeSlug(name, date),
	});
	return "created";
}

/** The days a run looks at, newest first: today, yesterday, and what is unwritten. */
async function daysToWrite(now: Date, hasAi: boolean): Promise<string[]> {
	const ago = (days: number) => dayOf(new Date(now.getTime() - days * DAY_MS));
	const recent = [ago(0), ago(1)];
	if (!hasAi) {
		return recent;
	}
	const older = Array.from({ length: LOOK_BACK_DAYS - 1 }, (_, i) =>
		ago(i + 2)
	).filter((day) => day >= FIRST_DAY);
	const done = await UpdateEntryModel.find({
		$or: [
			{ staffEditedAt: { $ne: null } },
			{ writtenFrom: { $regex: `^${WRITER}:` } },
		],
		"source.id": { $in: older },
		"source.kind": "github",
	})
		.select("source.id")
		.lean();
	const written = new Set(done.map((row) => row.source?.id));
	return [...recent, ...older.filter((day) => !written.has(day))];
}

/**
 * Today's entry, yesterday's for the releases of its last hour, and with an AI
 * every day since the first one that has no text of it yet.
 */
export async function syncGithubReleases({
	ai = serverAi(),
	live,
	now = new Date(),
	pictures,
	...options
}: ReleaseReadOptions &
	Pick<DayOptions, "ai" | "now" | "pictures"> & {
		/** What players have; read from the site and the servers by default. */
		live?: LiveNow;
	} = {}): Promise<{ days: Record<string, DayResult> } | { reason: string }> {
	const days = await daysToWrite(now, ai !== null);
	const published = await readReleases(
		await readFrom(new Date(`${days.at(-1)}T00:00:00Z`)),
		options
	);
	if (typeof published === "string") {
		return { reason: published };
	}
	let releases: Release[];
	try {
		releases = await liveReleases(
			published,
			live ?? (await liveNow(options)),
			now
		);
	} catch (error) {
		return {
			reason: `Not known what is live: ${error instanceof Error ? error.message : String(error)}`,
		};
	}
	const result: Record<string, DayResult> = {};
	const write = async (day: string) => {
		result[day] = await writeDay(
			day,
			releases.filter((release) => dayOf(release.at) === day),
			{ ai, now, pictures, signal: options.signal }
		);
	};
	for (let i = 0; i < days.length; i += AT_ONCE) {
		// biome-ignore lint/performance/noAwaitInLoops: a few days at once, the newest first
		await Promise.all(days.slice(i, i + AT_ONCE).map(write));
	}
	return { days: result };
}
