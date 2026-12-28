// Parts every card shares: the black page, the card surface and the header
// with the Titan mark and wordmark.

import type { LeaderboardRow } from "../backend";
import type { PlayerCard } from "../backend-player";
import type { Board } from "../definitions";
import { countryCode } from "../text";
import { type CardNode, type Child, h, img } from "./h";
import type { PanelSpec } from "./panel";
import { COLORS, FONT, markSvg, svgDataUri, WORDMARK } from "./theme";

/** Card width in CSS pixels; the PNG is drawn at SCALE times this. */
export const CARD_WIDTH = 800;
export const SCALE = 2;
const PAGE_PAD = 20;
const CARD_PAD = 30;
/** Room between the card's borders. */
export const CONTENT_WIDTH = CARD_WIDTH - 2 * (PAGE_PAD + CARD_PAD + 1);

/** What a card shows. Only real data from the backend goes in here. */
export type CardSpec =
	| {
			kind: "rank";
			player: PlayerCard;
			/** Host of the website, shown in the header (e.g. titan.tf). */
			site: string;
	  }
	| {
			board: Board;
			kind: "leaderboard";
			rows: LeaderboardRow[];
			site: string;
	  }
	| PanelSpec;

/** Pictures a card needs, already loaded (render.ts). Null: not available. */
export interface CardAssets {
	/** A flag as a data URI, by lower-case country code. */
	flag: (code: string) => string | null;
	/** A picture as a data URI, by the address the card names it by. */
	image: (url: string | null) => string | null;
}

const MARK = svgDataUri(markSvg(COLORS.foreground));

/** The black page with the card surface on it. */
export function page(height: number, ...children: Child[]): CardNode {
	return h(
		{
			backgroundColor: COLORS.background,
			boxSizing: "border-box",
			fontFamily: FONT.text,
			height,
			padding: PAGE_PAD,
			width: CARD_WIDTH,
		},
		h(
			{
				backgroundColor: COLORS.card,
				border: `1px solid ${COLORS.border}`,
				borderRadius: 28,
				boxSizing: "border-box",
				color: COLORS.foreground,
				flexDirection: "column",
				flexGrow: 1,
				minWidth: 0,
				overflow: "hidden",
				padding: `26px ${CARD_PAD}px`,
			},
			...children
		)
	);
}

/** Mark and wordmark on the left, `right` (a label or the site) on the right. */
export function header(right: Child): CardNode {
	return h(
		{ alignItems: "center", justifyContent: "space-between", width: "100%" },
		h(
			{ alignItems: "center", gap: 12 },
			img(MARK, 22, 30),
			h(
				{
					color: COLORS.foreground,
					fontFamily: FONT.display,
					fontSize: 18,
					fontWeight: 800,
					letterSpacing: 1,
					textTransform: "uppercase",
				},
				WORDMARK
			)
		),
		right
	);
}

/** Small muted capitals: labels over figures, column heads, the site. */
export function label(
	text: string,
	style: Record<string, string | number> = {}
) {
	return h(
		{
			color: COLORS.mutedForeground,
			fontSize: 13,
			fontWeight: 700,
			letterSpacing: 1.4,
			textTransform: "uppercase",
			...style,
		},
		text
	);
}

/** Flags before the names of a list. */
const LIST_FLAG = 24;

/**
 * Draws the flag before each name of a list. Once one line has a flag, a line
 * without one keeps its place empty, so that all names start at one edge.
 */
export function listFlags(
	assets: CardAssets,
	countries: readonly (string | null | undefined)[]
): (country: string | null | undefined) => CardNode | null {
	const draw = (country: string | null | undefined) =>
		flagImage(assets, countryCode(country), LIST_FLAG);
	const none = countries.some((country) => draw(country) !== null)
		? h({ flexShrink: 0, width: LIST_FLAG })
		: null;
	return (country) => draw(country) ?? none;
}

/** A flag the size of a line of text, or nothing when there is none. */
export function flagImage(
	assets: CardAssets,
	code: string | null,
	width: number
): CardNode | null {
	const src = code ? assets.flag(code) : null;
	return src
		? img(src, width, Math.round((width * 2) / 3), {
				borderRadius: 4,
				objectFit: "cover",
			})
		: null;
}
