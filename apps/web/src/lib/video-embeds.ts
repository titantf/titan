// Whether a YouTube video in posted HTML may play on this site. The site asks
// YouTube's public oEmbed endpoint (app/video-embeds): it answers 401 or 403
// when the owner turned embedding off, and 404 when the video is private or
// gone. Posts then show a link card or nothing, never a player that only says
// "Video unavailable" (components/site/video-link-cards).
import { decodeEntities } from "@hype/contracts/html-text";

/** `embed`: the player works. `link`: show a card to YouTube. `gone`: hide it. */
export type VideoEmbedState = "embed" | "gone" | "link";

export interface VideoEmbedCheck {
	state: VideoEmbedState;
	/** The video's title, when YouTube gave one. */
	title: string | null;
}

/** A YouTube video id: 11 letters, digits, dashes or underscores. */
export const YOUTUBE_ID_RE = /^[\w-]{11}$/;

const EMBED_SRC_RE =
	/^https:\/\/www\.youtube(?:-nocookie)?\.com\/embed\/([\w-]{11})(?:[?#][^\s]*)?$/;
const TITLE_META_RE = /<meta\s+name="title"\s+content="([^"]{1,400})"/;
const OVERLAY_TITLE_RE =
	/"playerOverlayVideoDetailsRenderer":\{"title":\{"simpleText":"((?:[^"\\]|\\.){1,400})"/;
const TITLE_MAX = 160;

/** The id of a YouTube player's `src`, or null for any other frame. */
export function youtubeIdOf(src: string): string | null {
	return src.match(EMBED_SRC_RE)?.[1] ?? null;
}

/** YouTube's page for the video, where it plays when embedding is off. */
export const youtubeWatchUrl = (id: string) =>
	`https://www.youtube.com/watch?v=${id}`;

/** The video's still, served by YouTube for every public video. */
export const youtubeThumbUrl = (id: string) =>
	`https://i.ytimg.com/vi/${id}/hqdefault.jpg`;

/** The oEmbed address that tells whether the video may be embedded. */
export const youtubeOembedUrl = (id: string) =>
	`https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(youtubeWatchUrl(id))}`;

/** What an oEmbed status code means for the player, null when unclear. */
export function stateOfStatus(status: number): VideoEmbedState | null {
	if (status >= 200 && status < 300) {
		return "embed";
	}
	if (status === 401 || status === 403) {
		return "link";
	}
	if (status === 404) {
		return "gone";
	}
	return null;
}

/** A title fit to show: entities read, spaces folded, length capped. */
export function cleanTitle(raw: unknown): string | null {
	if (typeof raw !== "string") {
		return null;
	}
	const text = decodeEntities(raw).replace(/\s+/g, " ").trim();
	if (!text) {
		return null;
	}
	return text.length > TITLE_MAX ? `${text.slice(0, TITLE_MAX - 1)}…` : text;
}

/** A JSON string literal's text (`&` and the like read), or null. */
function jsonText(literal: string | undefined): string | null {
	if (literal === undefined) {
		return null;
	}
	try {
		return JSON.parse(`"${literal}"`) as string;
	} catch {
		return null;
	}
}

/**
 * The title on a YouTube watch page: its `<meta name="title">`, else the
 * player overlay's title, which YouTube still fills when it asks a server to
 * sign in and leaves the meta tag empty.
 */
export function titleFromWatchPage(html: string): string | null {
	return (
		cleanTitle(html.match(TITLE_META_RE)?.[1]) ??
		cleanTitle(jsonText(html.match(OVERLAY_TITLE_RE)?.[1]))
	);
}
