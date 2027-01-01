/**
 * The still of a site look for the share cards. A look's stored picture,
 * "/site-look/<id>", is a name and not a file: the website draws the look
 * itself (ItemImg), which a card cannot do. The looks made of a picture have
 * one in public/ and are listed here, as do TF2's Unusual effects and poses; a
 * name style, a hat, a drawn banner or a plate has none, and its card keeps
 * the Titan mark.
 */
import { flairSlug } from "@hype/contracts/flair-worn";
import { siteFlairOfImage } from "@hype/contracts/site-items";
import { siteThemeOfItem } from "@hype/contracts/site-themes";
import {
	tf2Wardrobe,
	tf2WardrobeOfImage,
	unusualEffectId,
} from "@hype/contracts/wardrobe-tf2";

export interface SiteLookStill {
	/** A scene, cut to fill a picture panel; else an object on its colour. */
	fills: boolean;
	/** Made of light: it needs a dark ground to be seen. */
	glows?: true;
	src: string;
}

const BACKDROP = "backdrop-";
const THEME = "theme-";
const THEME_BANNER = "banner-theme-";
const THEME_FRAME = "frame-theme-";

/** The picture the look at `image` is drawn with, or null when it has none. */
export function siteLookStill(
	image: string | null | undefined
): SiteLookStill | null {
	const id = siteFlairOfImage(image) ?? tf2WardrobeOfImage(image);
	if (!id) {
		return null;
	}
	const site = siteThemeOfItem(id);
	if (site) {
		return { fills: false, src: `/site-themes/${site}.svg` };
	}
	if (id.startsWith(THEME)) {
		return { fills: true, src: `/themes/${flairSlug(id)}/day.webp` };
	}
	if (id.startsWith(THEME_BANNER)) {
		const theme = id.slice(THEME_BANNER.length);
		return { fills: true, src: `/themes/${theme}/banner-day.webp` };
	}
	if (id.startsWith(THEME_FRAME)) {
		const theme = id.slice(THEME_FRAME.length);
		return { fills: false, src: `/themes/${theme}/frame.webp` };
	}
	if (id.startsWith(BACKDROP)) {
		return { fills: false, src: `/avatars/backdrop/${flairSlug(id)}.webp` };
	}
	const effect = unusualEffectId(id);
	if (effect !== undefined) {
		return { fills: false, glows: true, src: `/art/unusual/${effect}.webp` };
	}
	return tf2Wardrobe(id)?.kind === "stance"
		? { fills: false, src: `/art/looks/${id}.webp` }
		: null;
}
