// Who posted a Steam group announcement. Steam's events JSON blanks the
// poster (posterid and creator_steamid are "0" for every post), but the
// public announcement page names them in its byline:
//   <div class="announcement_byline"> 24 Apr, 2016 @ 5:42am - <a ...>myst</a>
// The importer reads that name once per post; a post keeps it afterwards.
import type { SteamFetch } from "./steam-client";

const PAGE_MAX_BYTES = 2 * 1024 * 1024;
export const AUTHOR_MAX = 64;
const BYLINE_RE =
	/<div[^>]*class="[^"]*\bannouncement_byline\b[^"]*"[^>]*>[\s\S]*?<a\b[^>]*>([^<]{1,200})<\/a>/i;
const ENTITY_RE = /&(#x[\da-f]{1,6}|#\d{1,7}|amp|lt|gt|quot|apos|#39);/gi;
const SPACES_RE = /\s+/g;
// Control and format characters have no place in a display name.
const CONTROL_RE = /[\p{Cc}\p{Cf}]/gu;

const NAMED: Record<string, string> = {
	"#39": "'",
	amp: "&",
	apos: "'",
	gt: ">",
	lt: "<",
	quot: '"',
};

function decodeEntities(text: string): string {
	return text.replace(ENTITY_RE, (whole, name: string) => {
		const key = name.toLowerCase();
		if (NAMED[key]) {
			return NAMED[key];
		}
		const code = key.startsWith("#x")
			? Number.parseInt(key.slice(2), 16)
			: Number.parseInt(key.slice(1), 10);
		return Number.isFinite(code) && code > 0 && code <= 0x10_ff_ff
			? String.fromCodePoint(code)
			: whole;
	});
}

/** The poster's display name from an announcement page, or null. */
export function parseByline(html: string): string | null {
	const raw = html.match(BYLINE_RE)?.[1];
	if (!raw) {
		return null;
	}
	const name = decodeEntities(raw)
		.replace(CONTROL_RE, "")
		.replace(SPACES_RE, " ")
		.trim();
	return name ? [...name].slice(0, AUTHOR_MAX).join("") : null;
}

/**
 * The poster of the announcement at `postUrl`, or null when the page names
 * nobody or cannot be read (the post is imported without an author then, and
 * the next run asks again).
 */
export async function fetchSteamAuthor(
	postUrl: string,
	fetch: SteamFetch,
	signal?: AbortSignal
): Promise<string | null> {
	try {
		const page = await fetch(postUrl, {
			accept: "text/html",
			maxBytes: PAGE_MAX_BYTES,
			signal,
		});
		return parseByline(page.body.toString("utf8"));
	} catch (error) {
		if (signal?.aborted) {
			throw error;
		}
		return null;
	}
}
