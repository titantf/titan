// The pictures of a day's update (#4588). Every hour a workflow puts the proof
// pictures of finished issues at the end of the GitHub release that has the
// change (scripts/ci/release-pictures.ts). The day's entry shows the ones that
// say the same as its text: our own copies, the first one as the cover, which
// the lists show small.
import { logEvent } from "../../lib/request-log";
import { type FetchRequest, guardedFetch } from "../social/news/fetch";
import { rehostImage, type StoredMedia } from "./media";
import type { ReleaseNote } from "./releases/plain";
import type { SteamFetch } from "./steam-client";

const SECTION_RE = /<!-- pictures -->([\s\S]*?)<!-- \/pictures -->/;
const PICTURE_RE = /!\[([^\]\n]+)\]\((https:\/\/[^\s)]+)\)/g;
const HEADING = "## In pictures";
const HOSTS = new Set([
	"gist.githubusercontent.com",
	"raw.githubusercontent.com",
]);
const MAX_PICTURES = 4;
const FETCH_TIMEOUT_MS = 20_000;
const WORD_RE = /[a-z]{4,}/g;

export interface ReleasePicture {
	alt: string;
	url: string;
}
export interface EntryPicture extends StoredMedia {
	alt: string;
	originalUrl: string;
}

const isOurs = (url: string): boolean =>
	URL.canParse(url) && HOSTS.has(new URL(url).hostname);

/** The pictures in the notes of these releases, each once. */
export function picturesIn(releases: readonly ReleaseNote[]): ReleasePicture[] {
	const found = new Map<string, ReleasePicture>();
	for (const { body } of releases) {
		const section = SECTION_RE.exec(body)?.[1] ?? "";
		for (const [, alt = "", url = ""] of section.matchAll(PICTURE_RE)) {
			if (isOurs(url) && !found.has(url)) {
				found.set(url, { alt, url });
			}
		}
	}
	return [...found.values()];
}

/** The start of a word, so that `cards` and `card` are the same. */
const wordsOf = (text: string): Set<string> =>
	new Set((text.toLowerCase().match(WORD_RE) ?? []).map((w) => w.slice(0, 5)));

/** The pictures that show what the text says, the best one first. */
export function pick(
	pictures: readonly ReleasePicture[],
	text: { body: string; summary: string; title: string }
): ReleasePicture[] {
	const parts = [
		{ weight: 3, words: wordsOf(text.title) },
		{ weight: 2, words: wordsOf(text.summary) },
		{ weight: 1, words: wordsOf(text.body) },
	];
	const score = (picture: ReleasePicture): number => {
		const own = [...wordsOf(picture.alt)];
		return parts.reduce(
			(sum, { weight, words }) =>
				sum + weight * own.filter((word) => words.has(word)).length,
			0
		);
	};
	return pictures
		.map((picture) => ({ picture, score: score(picture) }))
		.filter((row) => row.score > 0)
		.toSorted((a, b) => b.score - a.score)
		.slice(0, MAX_PICTURES)
		.map((row) => row.picture);
}

/** The text of an entry without its pictures. */
export function withoutPictures(text: string): string {
	const at = text.lastIndexOf(`\n\n${HEADING}\n\n`);
	return at < 0 ? text : text.slice(0, at);
}

/** The text with these pictures at its end. */
export const withPictures = (
	text: string,
	pictures: readonly EntryPicture[]
): string =>
	pictures.length === 0
		? text
		: [text, HEADING, ...pictures.map((p) => `![${p.alt}](${p.url})`)].join(
				"\n\n"
			);

/** A picture from GitHub: from its two picture hosts only. */
export const fetchPicture: SteamFetch = async (url, options) => {
	if (!isOurs(url)) {
		throw new Error("not a picture host of GitHub");
	}
	const request: FetchRequest = {
		accept: options.accept,
		maxBytes: options.maxBytes,
		signal: options.signal,
		timeoutMs: FETCH_TIMEOUT_MS,
		url,
	};
	const answer = await guardedFetch(request);
	if (answer.notModified) {
		throw new Error("no picture in the answer");
	}
	return { body: answer.body, contentType: answer.contentType };
};

/** Our copies of these pictures; one that cannot be read waits for the next run. */
export async function storePictures(
	pictures: readonly ReleasePicture[],
	options: {
		fetch?: SteamFetch;
		known?: Map<string, StoredMedia>;
		signal?: AbortSignal;
	} = {}
): Promise<EntryPicture[]> {
	const { fetch = fetchPicture, known = new Map(), signal } = options;
	const stored: EntryPicture[] = [];
	for (const { alt, url } of pictures) {
		try {
			// biome-ignore lint/performance/noAwaitInLoops: at most a few, one after the other
			const copy = await rehostImage(url, fetch, known, signal);
			stored.push({ ...copy, alt, originalUrl: url });
		} catch (error) {
			logEvent("warn", {
				action: "updates.picture",
				reason: error instanceof Error ? error.message : String(error),
				url,
			});
		}
	}
	return stored;
}
