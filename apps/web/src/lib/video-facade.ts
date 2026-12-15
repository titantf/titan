import { youtubeIdOf, youtubeThumbUrl } from "./video-embeds";

// YouTube players in user HTML (posts, profile walls, forum) start as their
// still and a play button: a player is about 1 MB of YouTube script per
// video, loaded with the page even when nobody plays it. A press swaps the
// still for the player (site/video-link-cards.ts), which then plays at once.

const IFRAME = /<iframe\b([^>]*)>\s*<\/iframe>/gi;
const SRC = /\bsrc="([^"]*)"/i;
const AMP = /&amp;/g;
const ATTR_UNSAFE = /[&"<>]/g;
const ATTR_ESCAPES: Readonly<Record<string, string>> = {
	'"': "&quot;",
	"&": "&amp;",
	"<": "&lt;",
	">": "&gt;",
};

/** The class of a still that stands in for a YouTube player. */
export const VIDEO_FACADE = "video-facade";
/** Its attribute holding the player's address. */
export const VIDEO_FACADE_SRC = "data-youtube-src";

const attr = (value: string) =>
	value.replace(ATTR_UNSAFE, (c) => ATTR_ESCAPES[c] ?? c);

/** The still and play button for the player at `src` (a YouTube embed URL). */
function facade(src: string, id: string): string {
	const still = `url(&quot;${youtubeThumbUrl(id)}&quot;)`;
	return (
		`<button type="button" class="${VIDEO_FACADE}" ${VIDEO_FACADE_SRC}="${attr(src)}"` +
		` aria-label="Play the video" style="background-image:${still}">` +
		'<span class="video-link-play"><svg viewBox="0 0 24 24" aria-hidden="true">' +
		'<path d="M8 5.5v13l10.5-6.5z" fill="currentColor"></path></svg></span></button>'
	);
}

/**
 * `html` (sanitized by the API) with every YouTube player swapped for its
 * still. Other frames stay as they are. Pure, so the server and the client
 * render the same markup.
 */
export function videoFacades(html: string): string {
	if (!html.includes("<iframe")) {
		return html;
	}
	return html.replace(IFRAME, (tag, attrs: string) => {
		const src = SRC.exec(attrs)?.[1]?.replace(AMP, "&");
		const id = src ? youtubeIdOf(src) : null;
		return src && id ? facade(src, id) : tag;
	});
}

/** The player for a still, playing at once (the press was the intent). */
export function playerFor(button: HTMLElement): HTMLIFrameElement | null {
	const src = button.getAttribute(VIDEO_FACADE_SRC) ?? "";
	if (!youtubeIdOf(src)) {
		return null;
	}
	const url = new URL(src);
	url.searchParams.set("autoplay", "1");
	const frame = document.createElement("iframe");
	frame.src = url.toString();
	frame.allow = "autoplay; encrypted-media; fullscreen; picture-in-picture";
	frame.allowFullscreen = true;
	frame.title = "YouTube video";
	return frame;
}
