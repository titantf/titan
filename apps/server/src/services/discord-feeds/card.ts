// The one look of every post the site makes in Discord: Titan blue edge, a
// linked title, and the mark with the site's name underneath.
import { cutText } from "@hype/game-contract";

import { absoluteSiteUrl } from "../../lib/site";

/** Titan blue (the bot cards' brand colour). */
export const BRAND_COLOR = 0x4b_de_ff;

const TITLE_MAX = 256;
const DESCRIPTION_MAX = 4000;

export interface Card {
	/** Small line above the title: what kind of post this is. */
	author?: string;
	color?: number;
	/** Discord Markdown; user text must be escaped (text.ts). */
	description?: string;
	/** After the site's name in the last line, e.g. a source. */
	footer?: string;
	/** A site path or an https picture. */
	image?: string | null;
	timestamp?: Date;
	title: string;
	/** A site path or a full https address the title links to. */
	url?: string;
}

/** Discord takes no site paths. */
const fullAddress = (address: string): string =>
	address.startsWith("/") ? absoluteSiteUrl(address) : address;

/** A picture on the site, or one on https elsewhere. Discord refuses others. */
const pictureAddress = (image: string): string | undefined =>
	image.startsWith("/") || image.startsWith("https://")
		? fullAddress(image)
		: undefined;

/** A Discord message holding one card. Nobody is ever pinged by it. */
export function cardMessage(card: Card): Record<string, unknown> {
	const url = card.url && fullAddress(card.url);
	const image = card.image && pictureAddress(card.image);
	return {
		allowed_mentions: { parse: [] },
		embeds: [
			{
				color: card.color ?? BRAND_COLOR,
				footer: {
					icon_url: absoluteSiteUrl("/apple-icon.png"),
					text: card.footer ? `titan.tf · ${card.footer}` : "titan.tf",
				},
				title: cutText(card.title, TITLE_MAX),
				...(url ? { url } : {}),
				...(card.author ? { author: { name: card.author } } : {}),
				...(card.description
					? { description: cutText(card.description, DESCRIPTION_MAX) }
					: {}),
				...(image ? { image: { url: image } } : {}),
				...(card.timestamp ? { timestamp: card.timestamp.toISOString() } : {}),
			},
		],
	};
}
