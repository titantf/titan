// The /leaderboard card: the top rows of one board, as on the website.
import type { LeaderboardRow } from "../backend";
import type { Board } from "../definitions";
import { BOARD_TITLES } from "../definitions";
import { cleanName, countryCode, num } from "../text";
import type { CardAssets, CardSpec } from "./frame";
import { flagImage, header, label, page } from "./frame";
import type { CardNode } from "./h";
import { h } from "./h";
import { COLORS, FONT } from "./theme";

type LeaderboardSpec = Extract<CardSpec, { kind: "leaderboard" }>;

const ROW = 44;
const RANK_WIDTH = 56;
const COLUMN_WIDTH = 112;
// Every block has a fixed height, so the card's height follows from the row
// count: page padding 40, card padding and border 54, header 30, title 62,
// column heads 38.
const FIXED_HEIGHT = 224;

/** The card's height in CSS pixels for a number of rows. */
export const leaderboardHeight = (rows: number) => FIXED_HEIGHT + rows * ROW;

interface Column {
	/** The first column is the one the board is sorted by and stands out. */
	head: string;
	value: (r: LeaderboardRow) => string;
}

const COLUMNS: Record<Board, Column[]> = {
	countries: [
		{ head: "XP", value: (r) => num(r.score) },
		{ head: "Players", value: (r) => num(r.players) },
	],
	dodgeball: [
		{ head: "SR", value: (r) => num(r.skillRating) },
		{ head: "Top speed", value: (r) => `${num(r.topSpeed)} mph` },
	],
	overall: [
		{ head: "XP", value: (r) => num(r.score) },
		{ head: "Level", value: (r) => num(r.level) },
		{ head: "KDR", value: (r) => (r.kdr ?? 0).toFixed(2) },
	],
};

const NAME_HEADS: Record<Board, string> = {
	countries: "Country",
	dodgeball: "Player",
	overall: "Player",
};

function rankColor(rank: number): string {
	if (rank === 1) {
		return COLORS.gold;
	}
	if (rank === 2) {
		return COLORS.silver;
	}
	return rank === 3 ? COLORS.bronze : COLORS.mutedForeground;
}

const cell = (width: number, ...children: (CardNode | string)[]) =>
	h({ justifyContent: "flex-end", width }, ...children);

function row(
	board: Board,
	r: LeaderboardRow,
	index: number,
	assets: CardAssets
): CardNode {
	const [first, ...rest] = COLUMNS[board];
	return h(
		{
			alignItems: "center",
			backgroundColor: index % 2 === 0 ? COLORS.tint : "transparent",
			borderRadius: 12,
			fontSize: 18,
			height: ROW,
			padding: "0 14px",
		},
		h(
			{
				color: rankColor(r.rank),
				fontFamily: FONT.display,
				fontSize: 18,
				fontWeight: 800,
				width: RANK_WIDTH,
			},
			`#${r.rank}`
		),
		h(
			{ alignItems: "center", flexGrow: 1, gap: 12, minWidth: 0 },
			flagImage(assets, countryCode(r.countryCode), 24),
			h(
				{
					color: COLORS.foreground,
					fontWeight: 700,
					overflow: "hidden",
					textOverflow: "ellipsis",
					whiteSpace: "nowrap",
				},
				cleanName(r.name) || "Unnamed"
			)
		),
		first
			? cell(
					COLUMN_WIDTH,
					h({ color: COLORS.foreground, fontWeight: 700 }, first.value(r))
				)
			: null,
		...rest.map((c) =>
			cell(
				COLUMN_WIDTH,
				h({ color: COLORS.mutedForeground, fontWeight: 500 }, c.value(r))
			)
		)
	);
}

export function leaderboardCard(
	spec: LeaderboardSpec,
	assets: CardAssets
): CardNode {
	const { board, rows } = spec;
	return page(
		leaderboardHeight(rows.length),
		header(label(spec.site, { letterSpacing: 0.5, textTransform: "none" })),
		h(
			{
				alignItems: "flex-end",
				height: 40,
				justifyContent: "space-between",
				marginTop: 22,
			},
			h(
				{
					color: COLORS.foreground,
					fontFamily: FONT.display,
					fontSize: 30,
					fontWeight: 800,
					letterSpacing: 0.5,
					textTransform: "uppercase",
				},
				BOARD_TITLES[board]
			),
			label(`Top ${rows.length}`, { color: COLORS.brand, paddingBottom: 6 })
		),
		h(
			{ alignItems: "flex-end", height: 24, marginTop: 14, padding: "0 14px" },
			label("#", { width: RANK_WIDTH }),
			label(NAME_HEADS[board], { flexGrow: 1 }),
			...COLUMNS[board].map((c) =>
				label(c.head, { justifyContent: "flex-end", width: COLUMN_WIDTH })
			)
		),
		h(
			{ flexDirection: "column" },
			...rows.map((r, index) => row(board, r, index, assets))
		)
	);
}
