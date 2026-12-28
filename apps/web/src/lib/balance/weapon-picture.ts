// The TF2 picture of every weapon in the balance lists (#1785) and in the
// Weapondex (#4586), by the weapon's id: an item id, or a weapon class, which has the picture of the
// stock weapon. `bun run balance:pictures` writes the JSON from the site's
// TF2 item data.
import pictures from "./weapon-pictures.json";

const ICONS: Readonly<Record<string, string>> = pictures;
/** Weapons the item data does not have, with a picture of the site's own. */
const OWN: Readonly<Record<string, string>> = {
	"1152": "/hud/tf2/grappling-hook.webp",
};

/** What the shared item tile draws; null for a weapon without a picture. */
export function weaponPicture(
	id: string
): { icon: string } | { src: string } | null {
	const icon = ICONS[id];
	if (icon) {
		return { icon };
	}
	const src = OWN[id];
	return src ? { src } : null;
}
