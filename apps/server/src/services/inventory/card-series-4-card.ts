// How a card of Series 4: Titan EX (#1053) is made, for its two card lists
// (card-series-4.ts and card-series-4-late.ts).
import type { CardDef } from "./card-series";

const S4_ART = "https://titan.tf/art/cards/series4";
/** Raise it when the pictures are drawn again: browsers keep an old one. */
const S4_DRAWING = 2;

const CREDIT = "SFM art by AstralFaif.";

/** One of the banners of the old titan.tf front page. */
export const BANNER = "It was a banner on the old titan.tf front page.";

/** One of the full-size renders that was never a front page banner. */
export const ORIGINAL = "Cut from their full-size original render.";

export const exCard = (
	legacyId: number,
	slug: string,
	name: string,
	scene: string,
	where: string,
	quality: CardDef["quality"]
): CardDef => ({
	description: `${scene} ${where} ${CREDIT}`,
	image: `${S4_ART}/${slug}.png?v=${S4_DRAWING}`,
	legacyId,
	name: `Trading Card Series 4: ${name}`,
	quality,
});
