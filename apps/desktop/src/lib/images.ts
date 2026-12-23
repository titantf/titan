// Which remote images the launcher's own chat and avatars load. Chat emotes
// are any https URL a player pasted, so loading them as-is would hand every
// viewer's IP address to whoever hosts the picture; this filter keeps such
// pictures off the page, so an emote from elsewhere stays its `:name:` text
// and an avatar from elsewhere shows initials instead of a broken image.
//
// Feed posts are the website's own: their pictures are https links to any
// host (Discord, Tenor, Reddit...), shown as on titan.tf. So the window's CSP
// (`img-src` in src-tauri/tauri.conf.json) allows any https picture, as the
// site's does (#743); images.test.ts holds it to that.

/** titan's media host, YouTube's video stills and Steam's avatar hosts, https only. */
export const IMAGE_HOSTS: readonly string[] = [
	"media.titan.tf",
	"i.ytimg.com",
	"avatars.steamstatic.com",
	"avatars.akamai.steamstatic.com",
	"avatars.cloudflare.steamstatic.com",
	"avatars.fastly.steamstatic.com",
	"steamcdn-a.akamaihd.net",
];

const HOSTS = new Set(IMAGE_HOSTS);

// The class portrait a player chose as avatar (#434) is drawn by titan.tf
// itself; nothing else on that host is a picture for the launcher.
const CLASS_PORTRAIT = /^\/api\/core\/avatar\/class\/[a-z]+\/[a-z0-9-]+\.png$/u;

/**
 * `url` when the launcher may show it: an https URL on IMAGE_HOSTS or a class
 * portrait on titan.tf (default port, no credentials), or an inline
 * `data:image/` picture. Otherwise null.
 */
export function shownImage(url: string | null | undefined): string | null {
	if (!url) {
		return null;
	}
	if (url.startsWith("data:image/")) {
		return url;
	}
	let parsed: URL;
	try {
		parsed = new URL(url);
	} catch {
		return null;
	}
	const allowed =
		parsed.protocol === "https:" &&
		parsed.port === "" &&
		parsed.username === "" &&
		parsed.password === "" &&
		(HOSTS.has(parsed.hostname) ||
			(parsed.hostname === "titan.tf" && CLASS_PORTRAIT.test(parsed.pathname)));
	return allowed ? parsed.href : null;
}
