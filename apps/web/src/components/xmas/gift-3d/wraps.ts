// The papers the 3D present is wrapped in. Advent presents use the room's
// own papers (../advent/present-wraps.tsx) so the 3D present matches the SVG
// one it stands in for; Secret Santa parcels use the five papers of the
// parcel picker (secret-santa/parcel-3d.css), here as plain colours because
// a WebGL texture cannot read CSS tokens. Pure data: no three.js.

import type { SantaPaper } from "@hype/contracts/secret-santa";

import { WRAPS, type Wrap } from "../advent/present-wraps";

/** The prints of the advent papers, plus the Secret Santa ones. */
export type GiftPrint =
	Wrap["print"] | "candy" | "kraft" | "sprinkle" | "tartan";

export interface GiftWrap {
	/** A second print colour (the red dots of pine, the green of candy). */
	accent?: string;
	/** The print's colour on the paper. */
	ink: string;
	paper: string;
	print: GiftPrint;
	ribbon: string;
	ribbonDark: string;
}

/** The advent paper of wrap `index` (the room's placedPresent(day).wrap). */
export function adventWrap(index: number): GiftWrap {
	const count = WRAPS.length;
	return WRAPS[((index % count) + count) % count] as Wrap;
}

/** Secret Santa's gold ribbon (--sd-ribbon and --sd-ribbon-shade). */
const SANTA_RIBBON = { ribbon: "#f0c64f", ribbonDark: "#c4952c" } as const;

/** The five Secret Santa papers, as secret-santa.css paints them. */
export const SANTA_WRAPS: Record<SantaPaper, GiftWrap> = {
	candy: {
		...SANTA_RIBBON,
		accent: "#2f6b4a",
		ink: "#c0312b",
		paper: "#f6f1e2",
		print: "candy",
	},
	frost: {
		...SANTA_RIBBON,
		accent: "#f6f1e2",
		ink: "#f6f1e2",
		paper: "#78aed0",
		print: "sprinkle",
	},
	kraft: {
		...SANTA_RIBBON,
		ink: "#bb9b6f",
		paper: "#d6b98f",
		print: "kraft",
	},
	pine: {
		...SANTA_RIBBON,
		accent: "#c0312b",
		ink: "#f6f1e2",
		paper: "#2f6b4a",
		print: "sprinkle",
	},
	tartan: {
		...SANTA_RIBBON,
		accent: "#f6f1e2",
		ink: "#7f1f1b",
		paper: "#c0312b",
		print: "tartan",
	},
};

/** A key that changes when the paper does (rebuilds the scene). */
export const wrapKey = (wrap: GiftWrap): string =>
	`${wrap.print}:${wrap.paper}:${wrap.ink}:${wrap.accent ?? ""}:${wrap.ribbon}`;
