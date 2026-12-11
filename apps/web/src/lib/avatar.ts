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
	/^(?<base>[Hh][Tt][Tt][Pp][Ss]:\/\/[Aa][Vv][Aa][Tt][Aa][Rr][Ss]\.(?:[Aa][Kk][Aa][Mm][Aa][Ii]\.|[Cc][Ll][Oo][Uu][Dd][Ff][Ll][Aa][Rr][Ee]\.)?[Ss][Tt][Ee][Aa][Mm][Ss][Tt][Aa][Tt][Ii][Cc]\.[Cc][Oo][Mm]\/[0-9A-Fa-f]+)_[Ff][Uu][Ll][Ll]\.[Jj][Pp][Gg]$/u;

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
