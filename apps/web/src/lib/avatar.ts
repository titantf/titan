/**
 * Steam stores one avatar URL per user: `<hash>_full.jpg` (184 px). Chips and
 * lists show avatars at 16-40 px, so they request the 64 px `_medium.jpg`
 * variant of the same hash (sharp on 2x screens, ~10x fewer bytes). Other URLs
 * (Discord, demo/placeholder avatars) are returned unchanged.
 *
 * A player who never set a Steam picture has Steam's grey question mark. That
 * one is dropped, so the player gets our TF2 class silhouette instead.
 */
const STEAM_FULL_AVATAR =
	/^(?<base>https:\/\/avatars\.(?:akamai\.|cloudflare\.)?steamstatic\.com\/[0-9a-f]+)_full\.jpg$/iu;

const STEAM_DEFAULT_AVATAR =
	/\/fef49e7fa7e1997310d705b2a6158ff8dc1cdfeb(?:_medium|_full)?\.jpg$/iu;

export function smallAvatar(
	src: string | null | undefined
): string | undefined {
	if (!src || STEAM_DEFAULT_AVATAR.test(src)) {
		return;
	}
	return src.replace(STEAM_FULL_AVATAR, "$1_medium.jpg");
}
