// Videos of an update body: whether each host lets the site embed it. YouTube
// and Vimeo answer their public oEmbed endpoint with 401, 403 or 404 when a
// video may not be embedded (or is gone); the entry page then shows a link
// card instead of a player that would only say "Video unavailable". Other
// hosts have no such check and are embedded as before.
import { FeedFetchError } from "../social/news/errors";
import type { SteamFetch } from "./steam-client";

export interface StoredVideo {
	canEmbed: boolean;
	url: string;
}

const OEMBED_MAX_BYTES = 256 * 1024;
const REFUSED = new Set([401, 403, 404]);
const YT_EMBED_RE =
	/^https:\/\/www\.youtube(?:-nocookie)?\.com\/embed\/([\w-]{1,64})$/;
const VIMEO_EMBED_RE = /^https:\/\/player\.vimeo\.com\/video\/(\d{1,20})$/;

/** The oEmbed address that tells whether `embedUrl` may be embedded, if any. */
export function oembedCheckUrl(embedUrl: string): string | null {
	const yt = embedUrl.match(YT_EMBED_RE)?.[1];
	if (yt) {
		const watch = `https://www.youtube.com/watch?v=${yt}`;
		return `https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(watch)}`;
	}
	const vimeo = embedUrl.match(VIMEO_EMBED_RE)?.[1];
	if (vimeo) {
		const page = `https://vimeo.com/${vimeo}`;
		return `https://vimeo.com/api/oembed.json?url=${encodeURIComponent(page)}`;
	}
	return null;
}

/**
 * True or false when the host answered, null when it could not be asked
 * (network trouble after the client's retries).
 */
async function hostAllows(
	check: string,
	fetch: SteamFetch,
	signal?: AbortSignal
): Promise<boolean | null> {
	try {
		await fetch(check, {
			accept: "application/json",
			maxBytes: OEMBED_MAX_BYTES,
			signal,
		});
		return true;
	} catch (error) {
		if (signal?.aborted) {
			throw error;
		}
		if (
			error instanceof FeedFetchError &&
			error.code === "HTTP_ERROR" &&
			REFUSED.has(error.sourceStatus ?? 0)
		) {
			return false;
		}
		return null;
	}
}

/**
 * Each embed URL with whether it may be embedded, asked fresh every run so a
 * video whose owner turns embedding off (or on) follows. When a host cannot be
 * asked, the row keeps what it had (`known`), else it stays embeddable.
 */
export async function checkVideos(
	embeds: readonly string[],
	fetch: SteamFetch,
	known: ReadonlyMap<string, boolean>,
	signal?: AbortSignal
): Promise<StoredVideo[]> {
	const asked = new Map<string, boolean>();
	const out: StoredVideo[] = [];
	for (const url of embeds) {
		let canEmbed = asked.get(url);
		if (canEmbed === undefined) {
			const check = oembedCheckUrl(url);
			// biome-ignore lint/performance/noAwaitInLoops: one request at a time, politely
			const answer = check ? await hostAllows(check, fetch, signal) : true;
			canEmbed = answer ?? known.get(url) ?? true;
			asked.set(url, canEmbed);
		}
		out.push({ canEmbed, url });
	}
	return out;
}

/**
 * A stored `videos` list as the contract has it. Rows written before the
 * embed check hold bare URL strings; those count as embeddable until the next
 * import asks the host.
 */
export function storedVideos(raw: readonly unknown[] | null | undefined) {
	const out: StoredVideo[] = [];
	for (const v of raw ?? []) {
		if (typeof v === "string") {
			out.push({ canEmbed: true, url: v });
		} else if (v && typeof (v as StoredVideo).url === "string") {
			const { canEmbed, url } = v as StoredVideo;
			out.push({ canEmbed: canEmbed !== false, url });
		}
	}
	return out;
}
