// The card of the game commands (/season, /servers and so on): a title and
// blocks under it. A command says what to show as blocks; the card, its
// height, its pictures and the text version of it (game/panel-reply.ts) all
// follow from them, so a new command needs no drawing code.
import { cleanName, countryCode } from "../text";
import { type CardCurrency, withIcon } from "./currency";
import {
	type CardAssets,
	flagImage,
	header,
	label,
	listFlags,
	page,
} from "./frame";
import { type CardNode, h, type Style } from "./h";
import {
	bar,
	type Figure,
	NAME_LINE,
	oneLine,
	picture,
	rankCell,
	TILE_HEIGHT,
	tiles,
	titleLine,
} from "./parts";
import { COLORS, FONT, svgDataUri } from "./theme";

/** One line of a list. */
export interface PanelRow {
	/** The last value is an amount of this currency: its icon goes before it. */
	currency?: CardCurrency;
	/** Country code of the flag before the name. */
	flag?: string | null;
	/** Muted text under the name. */
	note?: string;
	/** A picture before the name; null draws the first letter instead. */
	picture?: string | null;
	/** Place in a ranking. */
	rank?: number;
	/** `text` is a sentence, such as an event's title, and no player's name. */
	sentence?: boolean;
	/** A progress bar under the line, 0 to 1. */
	share?: number;
	text: string;
	/** Figures on the right. The last one stands out. */
	values?: string[];
}

export type PanelBlock =
	| {
			/** The big figure on the right. */
			figure?: Figure & { note?: string };
			flag?: string | null;
			lines: string[];
			name: string;
			picture: string | null;
			/** A drawing from our own server, shown instead of `picture`. */
			svg?: string | null;
			type: "hero";
	  }
	| { items: Figure[]; type: "tiles" }
	| {
			currency?: CardCurrency;
			label: string;
			note?: string;
			share: number;
			type: "progress";
			value: string;
	  }
	| { head?: string; rows: PanelRow[]; type: "rows" }
	| { text: string; type: "text" };

export interface PanelSpec {
	blocks: PanelBlock[];
	kind: "panel";
	/** File name of the picture without its ending. */
	name: string;
	/** True: a private answer, which the card says. */
	private: boolean;
	/** The short fact beside the title. */
	right: string | null;
	site: string;
	title: string;
}

const PAD = 14;
const RANK_WIDTH = 56;
const PICTURE = 40;
const HERO_PICTURE = 104;
const VALUE_WIDTH = 124;
const ROW_FONT = 18;
const FIGURE_FONT = 42;
const PROGRESS_FONT = 16;
/** Page and card padding, border, header and the title line. */
const FIXED_HEIGHT = 124 + 62;
const GAP = 18;
const HEAD = 28;

/* --------------------------------- heights -------------------------------- */

const rowHeight = (r: PanelRow) =>
	(r.note !== undefined || r.picture !== undefined ? 58 : 44) +
	(r.share === undefined ? 0 : 16);

function blockHeight(b: PanelBlock): number {
	switch (b.type) {
		case "hero":
			return HERO_PICTURE;
		case "progress":
			return b.note ? 68 : 40;
		case "rows":
			return (
				(b.head ? HEAD : 0) + b.rows.reduce((sum, r) => sum + rowHeight(r), 0)
			);
		case "text":
			return 26;
		default:
			return TILE_HEIGHT;
	}
}

/** The card's height in CSS pixels. Every block's height is fixed. */
export const panelHeight = (spec: PanelSpec): number =>
	spec.blocks.reduce((sum, b) => sum + GAP + blockHeight(b), FIXED_HEIGHT);

/* --------------------------------- blocks --------------------------------- */

const MUTED = {
	color: COLORS.mutedForeground,
	fontSize: 17,
	fontWeight: 500,
} as const;

/**
 * A number on the right of a row. It is never cut: it takes the width it
 * needs (at least VALUE_WIDTH, so short values line up) and the row's name
 * gets narrower and ends in "..." instead.
 */
const valueCell = (value: string, style: Style, currency?: CardCurrency) =>
	h(
		{
			flexShrink: 0,
			justifyContent: "flex-end",
			minWidth: VALUE_WIDTH,
			paddingLeft: 12,
		},
		withIcon(currency, ROW_FONT, h({ whiteSpace: "nowrap", ...style }, value))
	);

function row(
	r: PanelRow,
	index: number,
	assets: CardAssets,
	flag: CardNode | null
): CardNode {
	const last = (r.values?.length ?? 0) - 1;
	return h(
		{
			backgroundColor: index % 2 === 0 ? COLORS.tint : "transparent",
			borderRadius: 12,
			flexDirection: "column",
			height: rowHeight(r),
			justifyContent: "center",
			padding: `0 ${PAD}px`,
		},
		h(
			{ alignItems: "center", fontSize: ROW_FONT },
			r.rank === undefined ? null : rankCell(r.rank, RANK_WIDTH),
			h(
				{
					alignItems: "center",
					flexBasis: 0,
					flexGrow: 1,
					gap: 12,
					minWidth: 0,
				},
				r.picture === undefined
					? null
					: picture(assets.image(r.picture), r.text, PICTURE, "contain"),
				flag,
				h(
					{
						flexBasis: 0,
						flexDirection: "column",
						flexGrow: 1,
						gap: 1,
						minWidth: 0,
					},
					oneLine(r.text, { color: COLORS.foreground, fontWeight: 700 }),
					r.note === undefined
						? null
						: oneLine(r.note, { ...MUTED, fontSize: 15 })
				)
			),
			...(r.values ?? []).map((value, i) =>
				valueCell(
					value,
					i === last
						? { color: COLORS.foreground, fontWeight: 700 }
						: { color: COLORS.mutedForeground, fontWeight: 500 },
					i === last ? r.currency : undefined
				)
			)
		),
		r.share === undefined
			? null
			: h({ marginTop: 8, width: "100%" }, bar(r.share, 8))
	);
}

function hero(
	b: Extract<PanelBlock, { type: "hero" }>,
	assets: CardAssets
): CardNode {
	return h(
		{ alignItems: "center", gap: 22, height: HERO_PICTURE },
		picture(
			b.svg ? svgDataUri(b.svg) : assets.image(b.picture),
			b.name,
			HERO_PICTURE,
			"contain"
		),
		h(
			{
				flexBasis: 0,
				flexDirection: "column",
				flexGrow: 1,
				gap: 2,
				minWidth: 0,
			},
			h(
				{ alignItems: "center", gap: 12, minWidth: 0 },
				flagImage(assets, countryCode(b.flag), 30),
				oneLine(b.name, {
					color: COLORS.foreground,
					fontSize: 32,
					fontWeight: 700,
					lineHeight: NAME_LINE,
				})
			),
			...b.lines.map((line) => oneLine(line, MUTED))
		),
		b.figure
			? h(
					{
						alignItems: "flex-end",
						flexDirection: "column",
						flexShrink: 0,
						gap: 2,
					},
					label(b.figure.label),
					withIcon(
						b.figure.currency,
						FIGURE_FONT,
						h(
							{
								color: COLORS.brand,
								fontFamily: FONT.display,
								fontSize: FIGURE_FONT,
								fontWeight: 800,
								lineHeight: 1.05,
							},
							b.figure.value
						)
					),
					b.figure.note ? h({ ...MUTED, fontSize: 15 }, b.figure.note) : null
				)
			: null
	);
}

function block(b: PanelBlock, assets: CardAssets): CardNode {
	switch (b.type) {
		case "hero":
			return hero(b, assets);
		case "progress":
			return h(
				{ flexDirection: "column", gap: 10 },
				h(
					{ height: 20, justifyContent: "space-between" },
					oneLine(b.label, {
						color: COLORS.foreground,
						fontSize: PROGRESS_FONT,
						fontWeight: 700,
					}),
					withIcon(
						b.currency,
						PROGRESS_FONT,
						h({ ...MUTED, flexShrink: 0, fontSize: PROGRESS_FONT }, b.value)
					)
				),
				bar(b.share),
				b.note ? oneLine(b.note, { ...MUTED, fontSize: 15 }) : null
			);
		case "rows": {
			const flagOf = listFlags(
				assets,
				b.rows.map((r) => r.flag)
			);
			return h(
				{ flexDirection: "column" },
				b.head ? label(b.head, { height: HEAD }) : null,
				...b.rows.map((r, index) => row(r, index, assets, flagOf(r.flag)))
			);
		}
		case "text":
			return oneLine(b.text, MUTED);
		default:
			return tiles(b.items);
	}
}

export function panelCard(spec: PanelSpec, assets: CardAssets): CardNode {
	return page(
		panelHeight(spec),
		header(
			spec.private
				? h(
						{
							backgroundColor: COLORS.secondary,
							borderRadius: 999,
							padding: "6px 12px",
						},
						label("Only you see this", { fontSize: 12 })
					)
				: label(spec.site, { letterSpacing: 0.5, textTransform: "none" })
		),
		titleLine(cleanName(spec.title), spec.right),
		...spec.blocks.map((b) =>
			h(
				{
					flexDirection: "column",
					flexShrink: 0,
					height: blockHeight(b),
					marginTop: GAP,
				},
				block(b, assets)
			)
		)
	);
}

/* --------------------------------- pictures ------------------------------- */

/** Country codes of the flags on the card. */
export const panelFlags = (spec: PanelSpec): (string | null | undefined)[] =>
	spec.blocks.flatMap((b) => {
		if (b.type === "rows") {
			return b.rows.map((r) => r.flag);
		}
		return b.type === "hero" ? [b.flag] : [];
	});

/** Addresses of the pictures on the card. */
export const panelImages = (spec: PanelSpec): (string | null | undefined)[] =>
	spec.blocks.flatMap((b) => {
		if (b.type === "rows") {
			return b.rows.map((r) => r.picture);
		}
		return b.type === "hero" ? [b.picture] : [];
	});
