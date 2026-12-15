/**
 * Which emote image URLs the formatters may draw. Many emotes came over from
 * the old site with URLs that no longer load: plain http, or uploads on hosts
 * that expire or block hotlinking (Discord attachments, the old free image
 * hosts). Those render as text instead of a broken picture: the emote's name
 * in an old post (./legacy-emotes.ts), its `:code:` in a new one.
 * The web client does the same for any other emote picture that fails to
 * load (components/media-viewer/html-images.tsx).
 */

/** No spaces or Markdown-breaking characters, so it fits `![](url)`. */
const SAFE_URL_RE = /^(https:\/\/|\/(?!\/))[^\s()<>]+$/i;
const HTTP_RE = /^http:\/\//i;
const PROTOCOL_RELATIVE_RE = /^\/\//;

/** Discord attachment links expire; its emoji CDN (`/emojis/`) does not. */
const DISCORD_HOSTS = new Set(["cdn.discordapp.com", "media.discordapp.net"]);
const DISCORD_ATTACHMENT_RE = /^\/(?:attachments|ephemeral-attachments)\//;

/** Image hosts that shut down or no longer serve hotlinked pictures. */
const DEAD_HOSTS = [
	"tinypic.com",
	"photobucket.com",
	"imageshack.us",
	"imageshack.com",
	"gfycat.com",
	"ubisafe.org",
	// Pages about a picture, or refused outside their own site.
	"drive.google.com",
	"discordemoji.com",
];

const isDeadHost = (host: string) =>
	DEAD_HOSTS.some((dead) => host === dead || host.endsWith(`.${dead}`));

/**
 * The URL to draw an emote with, or null to keep its `:code:` text. A plain
 * http URL is upgraded to https (a host without https then fails in the
 * browser, which shows the text too).
 */
export function usableEmoteImage(
	raw: string | null | undefined
): string | null {
	let value = raw?.trim() ?? "";
	if (PROTOCOL_RELATIVE_RE.test(value)) {
		value = `https:${value}`;
	} else if (HTTP_RE.test(value)) {
		value = value.replace(HTTP_RE, "https://");
	}
	if (!SAFE_URL_RE.test(value)) {
		return null;
	}
	if (value.startsWith("/")) {
		return value;
	}
	let url: URL;
	try {
		url = new URL(value);
	} catch {
		return null;
	}
	const host = url.hostname.toLowerCase();
	if (
		isDeadHost(host) ||
		(DISCORD_HOSTS.has(host) && DISCORD_ATTACHMENT_RE.test(url.pathname))
	) {
		return null;
	}
	return value;
}

/** Emote rows → lower-cased name to usable image; rows without one are left out. */
export function emoteImageMap(
	docs: readonly { image?: string | null; name: string }[]
): Map<string, string> {
	return new Map(
		docs.flatMap((d) => {
			const image = usableEmoteImage(d.image);
			return image ? [[d.name.toLowerCase(), image] as const] : [];
		})
	);
}
