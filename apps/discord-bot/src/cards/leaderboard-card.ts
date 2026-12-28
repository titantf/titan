// The /leaderboard card: the top rows of one board, as on the website.
import type { LeaderboardRow } from "../backend";
import { BOARD_TITLES, type Board } from "../definitions";
import { cleanName, levelText, num } from "../text";
import {
	type CardAssets,
	type CardSpec,
	header,
	label,
	listFlags,
	page,
} from "./frame";
import { type CardNode, h } from "./h";
import { column, rankCell, titleLine } from "./parts";
import { COLORS } from "./theme";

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
		{ head: "Level", value: levelText },
		{ head: "KDR", value: (r) => (r.kdr ?? 0).toFixed(2) },
	],
};

const NAME_HEADS: Record<Board, string> = {
	countries: "Country",
	dodgeball: "Player",
	overall: "Player",
};

function row(
	board: Board,
	r: LeaderboardRow,
	index: number,
	flag: CardNode | null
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
		rankCell(r.rank, RANK_WIDTH),
		h(
			{ alignItems: "center", flexGrow: 1, gap: 12, minWidth: 0 },
			flag,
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
			? column(
					COLUMN_WIDTH,
					h({ color: COLORS.foreground, fontWeight: 700 }, first.value(r))
				)
			: null,
		...rest.map((c) =>
			column(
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
	const flagOf = listFlags(
		assets,
		rows.map((r) => r.countryCode)
	);
	return page(
		leaderboardHeight(rows.length),
		header(label(spec.site, { letterSpacing: 0.5, textTransform: "none" })),
		titleLine(BOARD_TITLES[board], `Top ${rows.length}`),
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
			...rows.map((r, index) => row(board, r, index, flagOf(r.countryCode)))
		)
	);
}
