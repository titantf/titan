// The birthday gift picture: the year's hat already on the player's avatar,
// as ONE picture the server draws (hat-avatar-render.ts, served by
// GET /api/core/email/hat/<year>/<avatar>.png). Mail clients cannot be
// trusted to stack two pictures: Gmail drops `position`, Outlook ignores
// negative margins, so a hat laid over an avatar in HTML lands beside or
// above the head. This module only builds the link (no image code), so the
// templates can import it.
import { absoluteSiteUrl } from "../../lib/site";

/** Shown size of the picture in the email (the file is twice as big). */
export const HAT_AVATAR_SIZE = { height: 106, width: 80 } as const;

/** The file name for a player without a usable Steam picture. */
export const DEFAULT_AVATAR_KEY = "default";

/** Steam's grey question mark: drawn as our default avatar instead (like the site). */
export const STEAM_DEFAULT_AVATAR_HASH =
	"fef49e7fa7e1997310d705b2a6158ff8dc1cdfeb";

/**
 * A Steam avatar link (any size, any of Steam's avatar hosts). The picture is
 * named by its 40-character hash, so the route only ever asks Steam for
 * `<hash>_full.jpg` and never fetches a link a stranger chose.
 */
const STEAM_AVATAR =
	/^https:\/\/(?:avatars\.(?:(?:akamai|cloudflare|fastly)\.)?steamstatic\.com|steamcdn-a\.akamaihd\.net)\/(?:steamcommunity\/public\/images\/avatars\/[0-9a-f]{2}\/)?([0-9a-f]{40})(?:_full|_medium)?\.jpg$/i;

/** The Steam picture hash of an avatar link, or null (not Steam, or Steam's default). */
export function steamAvatarHash(url: string | null | undefined): string | null {
	const hash = STEAM_AVATAR.exec((url ?? "").trim())?.[1]?.toLowerCase();
	return hash && hash !== STEAM_DEFAULT_AVATAR_HASH ? hash : null;
}

/** Site path of the hat-on-avatar picture for `year`. */
export const hatAvatarPath = (
	year: number,
	avatarUrl: string | null | undefined
): string =>
	`/api/core/email/hat/${year}/${steamAvatarHash(avatarUrl) ?? DEFAULT_AVATAR_KEY}.png`;

/** Absolute link of the hat-on-avatar picture (what the email shows). */
export const hatAvatarUrl = (
	year: number,
	avatarUrl: string | null | undefined
): string => absoluteSiteUrl(hatAvatarPath(year, avatarUrl));
