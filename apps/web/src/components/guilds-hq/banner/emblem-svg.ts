import { emblemMarkup, isEmblem } from "@hype/contracts/guild-emblem-art";

/** Room round the 48 grid for the emblems that are turned and enlarged. */
const PAD = 3;
const BOX = `x="${-PAD}" y="${-PAD}" width="${48 + PAD * 2}" height="${48 + PAD * 2}"`;

/**
 * An emblem as a picture of one colour, for the trophies' engraving: the
 * shape solid, its inner lines cut out. Unknown emblems are the shield, as on
 * the banner.
 */
export function emblemSvg(emblem: string): string {
	// White keeps and black cuts.
	const mask = emblemMarkup(
		isEmblem(emblem) ? emblem : "shield",
		"#fff",
		"#000"
	);
	return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${-PAD} ${-PAD} ${48 + PAD * 2} ${48 + PAD * 2}" width="256" height="256"><mask id="m" maskUnits="userSpaceOnUse" ${BOX}>${mask}</mask><rect ${BOX} mask="url(#m)"/></svg>`;
}
