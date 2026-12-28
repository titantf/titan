// WebP pictures in emails: the site's own ones and the avatars players make on
// the site. Outlook and some other mail apps do not show WebP, so an email asks
// the website for a PNG copy (apps/web/src/app/img/mail):
// /art/items/a.webp → /img/mail/art/items/a.png.

const MEDIA = "https://media.titan.tf/";
const MAIL_ART_BASE = "/img/mail/";
const NAME = String.raw`(?:art|wardrobe)(?:\/[\w-]+)+|media\/looks\/[0-9a-f]{32}\/[a-z0-9-]+(?:\.[0-9a-f]{32}-\d+-\d+)?`;
const WEBP = new RegExp(`^(${NAME})\\.webp$`);
const PNG = new RegExp(`^(${NAME})\\.png$`);

/** Both sides of the PNG copy, in pixels: twice an email's item picture. */
export const MAIL_ART_SIZE = 96;

/**
 * The PNG copy's path for a WebP picture: one of the site's own, by its path
 * ("/art/items/a.webp"), or a player's 3D avatar, by its address. Null for
 * others.
 */
export function mailArtPath(url: string): string | null {
	const path = url.startsWith(MEDIA)
		? `media/${url.slice(MEDIA.length)}`
		: url.slice(1);
	const known = url.startsWith(MEDIA) || url.startsWith("/");
	const name = known ? WEBP.exec(path)?.[1] : undefined;
	return name ? `${MAIL_ART_BASE}${name}.png` : null;
}

/**
 * The picture a PNG copy is made from, from the parts of the copy's address
 * after /img/mail/: a file under apps/web/public, or `media/looks/...` for
 * a player's 3D avatar. Null for any other address.
 */
export function mailArtSource(parts: readonly string[]): string[] | null {
	const name = PNG.exec(parts.join("/"))?.[1];
	return name ? `${name}.webp`.split("/") : null;
}
