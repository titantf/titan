// Recap mail: the monthly recap (with the running season so far) and a
// standalone season result (the birthday email lives in ./birthday).
// Optional stats are left out when the data does not exist. Copy is Designer
// 2's 12 Dec 2026 redesign (Shared/design/titan-email-spec-1212.md).
import { z } from "zod";

import {
	type Block,
	button,
	emailArt,
	formatCents,
	formatDuration,
	formatNumber,
	label,
	list,
	note,
	paragraph,
	REASONS,
	rankHero,
	renderLayout,
	rich,
	type StatRow,
	stats,
	statTable,
} from "./layout";
import { parseData as parse, type Template } from "./registry";

const count = z.number().int().min(0);
const MONTH_KEY = /^\d{4}-(0[1-9]|1[0-2])$/;

export const seasonBlockData = z.object({
	badges: z.array(z.string().trim().min(1).max(80)).max(10).default([]),
	level: z.number().int().min(1),
	name: z.string().trim().min(1).max(80),
	number: z.number().int().min(1),
	players: count,
	rank: z.number().int().min(1),
	xp: count,
});
export type SeasonBlockData = z.infer<typeof seasonBlockData>;

export const RANK_BOARDS = ["xp", "country", "season"] as const;

export const monthlyRecapData = z.object({
	/** Kills this month (null when no season was exactly this month). */
	kills: count.nullable().default(null),
	level: z.number().int().min(1),
	/** Levels gained this month (null when unknown). */
	levelsGained: count.nullable().default(null),
	/** `YYYY-MM` (UTC calendar month). */
	month: z.string().regex(MONTH_KEY),
	creditsEarnedCents: count,
	playSeconds: count,
	/** Last month's numbers for the comparison, null when we have none. */
	previous: z
		.object({
			creditsEarnedCents: count.nullable(),
			playSeconds: count.nullable(),
			xpGained: count.nullable(),
		})
		.nullable()
		.default(null),
	ranks: z
		.array(
			z.object({
				board: z.enum(RANK_BOARDS),
				/** Country name for the country board. */
				label: z.string().trim().max(80).default(""),
				rank: z.number().int().min(1),
			})
		)
		.max(5)
		.default([]),
	season: seasonBlockData.nullable().default(null),
	/** SteamID64 for the profile link. */
	steamId: z
		.string()
		.regex(/^\d{17}$/)
		.nullable()
		.default(null),
	topServer: z
		.object({ name: z.string().trim().min(1).max(120), seconds: count })
		.nullable()
		.default(null),
	xpGained: count.nullable().default(null),
});
export type MonthlyRecapData = z.input<typeof monthlyRecapData>;

function monthDate(month: string): Date {
	const [year, m] = month.split("-").map(Number);
	return new Date(Date.UTC(year ?? 1970, (m ?? 1) - 1, 1));
}

function formatMonth(
	month: string,
	locale: string,
	options: Intl.DateTimeFormatOptions
): string {
	try {
		return new Intl.DateTimeFormat(locale, {
			...options,
			timeZone: "UTC",
		}).format(monthDate(month));
	} catch {
		return month;
	}
}

/** "November 2026" for `2026-11`. */
export const monthLabel = (month: string, locale: string): string =>
	formatMonth(month, locale, { month: "long", year: "numeric" });

/** "November" for `2026-11`. */
export const monthName = (month: string, locale: string): string =>
	formatMonth(month, locale, { month: "long" });

/**
 * "7 h more than October", "300 less than October", "same as October", or
 * null when last month is unknown. `show` formats the difference.
 */
export function compare(
	now: number,
	before: number | null | undefined,
	previousLabel: string,
	show: (difference: number) => string = String
): string | null {
	if (before === null || before === undefined) {
		return null;
	}
	const difference = now - before;
	if (difference === 0) {
		return `same as ${previousLabel}`;
	}
	return difference > 0
		? `${show(difference)} more than ${previousLabel}`
		: `${show(-difference)} less than ${previousLabel}`;
}

function previousMonthKey(month: string): string {
	const date = monthDate(month);
	date.setUTCMonth(date.getUTCMonth() - 1);
	return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}`;
}

const boardName = (board: (typeof RANK_BOARDS)[number], name: string) => {
	if (board === "xp") {
		return "XP leaderboard";
	}
	if (board === "country") {
		return `XP leaderboard, ${name || "your country"}`;
	}
	return "Season leaderboard";
};

const levelsUp = (n: number) => (n === 1 ? "1 level up" : `${n} levels up`);

/** "a", "a and b", "a, b and c". */
function joinAnd(parts: readonly string[]): string {
	if (parts.length <= 1) {
		return parts[0] ?? "";
	}
	return `${parts.slice(0, -1).join(", ")} and ${parts.at(-1)}`;
}

const toMinutes = (seconds: number) => Math.floor(seconds / 60);

function recapStats(
	d: z.infer<typeof monthlyRecapData>,
	locale: string,
	prev: string
): StatRow[] {
	const num = (n: number) => formatNumber(n, locale);
	const before = d.previous?.playSeconds ?? null;
	const cells: StatRow[] = [
		{
			// Whole minutes: a few seconds read "less than a minute less than".
			hint: compare(
				toMinutes(d.playSeconds),
				before === null ? null : toMinutes(before),
				prev,
				(minutes) => formatDuration(minutes * 60)
			),
			label: "Played",
			value: formatDuration(d.playSeconds),
		},
	];
	if (d.xpGained !== null) {
		cells.push({
			hint: compare(d.xpGained, d.previous?.xpGained, prev, num),
			label: "XP",
			value: num(d.xpGained),
		});
	}
	if (d.kills !== null) {
		cells.push({ label: "Kills", value: num(d.kills) });
	}
	cells.push({
		hint: compare(
			d.creditsEarnedCents,
			d.previous?.creditsEarnedCents,
			prev,
			(c) => formatCents(c, locale)
		),
		icon: emailArt("credits.png"),
		label: "Credits earned",
		value: formatCents(d.creditsEarnedCents, locale),
	});
	return cells;
}

/** "1,200 players", "1 player". */
const playerCount = (n: number, locale: string): string =>
	`${formatNumber(n, locale)} ${n === 1 ? "player" : "players"}`;

function seasonSoFar(season: SeasonBlockData, locale: string): Block[] {
	return [
		label(`${season.name} so far`),
		statTable([
			{
				hint: `of ${playerCount(season.players, locale)}`,
				label: "Rank",
				value: `#${formatNumber(season.rank, locale)}`,
			},
			{ label: "Season level", value: formatNumber(season.level, locale) },
		]),
		...(season.badges.length > 0
			? [label("Badges so far"), list(season.badges)]
			: []),
	];
}

export const monthlyRecap: Template = (data, ctx) => {
	const d = parse("monthly-recap", monthlyRecapData, data);
	const { locale } = ctx;
	const month = monthName(d.month, locale);
	const prev = monthName(previousMonthKey(d.month), locale);
	const rows: StatRow[] = [
		{
			hint:
				d.levelsGained && d.levelsGained > 0 ? levelsUp(d.levelsGained) : null,
			label: "Level",
			value: formatNumber(d.level, locale),
		},
	];
	if (d.topServer) {
		rows.push({
			hint: formatDuration(d.topServer.seconds),
			label: "Most played server",
			value: d.topServer.name,
		});
	}
	const ranks = d.ranks.filter((r) => r.board !== "season");
	const played = formatDuration(d.playSeconds);
	const rank = d.season ? `#${formatNumber(d.season.rank, locale)}` : null;
	const blocks: Block[] = [
		paragraph("Here's how your month on Titan went."),
		stats(recapStats(d, locale, prev)),
		statTable(rows),
		...(ranks.length > 0
			? [
					label("Where you place"),
					statTable(
						ranks.map((r) => ({
							label: boardName(r.board, r.label),
							value: `#${formatNumber(r.rank, locale)}`,
						}))
					),
				]
			: []),
		...(d.season ? seasonSoFar(d.season, locale) : []),
		button("See your profile", d.steamId ? `/u/${d.steamId}` : "/stats"),
		note(`Numbers cover ${month} in UTC.`),
	];
	const preheader = joinAnd([
		`${played} played`,
		...(d.xpGained === null ? [] : [`${formatNumber(d.xpGained, locale)} XP`]),
		...(d.season && rank ? [`${rank} in ${d.season.name}`] : []),
	]);
	return renderLayout({
		blocks,
		ctx,
		kicker: { label: `${month} recap`, tone: "yellow" },
		reason: REASONS.recap,
		preheader: `${preheader}.`,
		subject:
			d.season && rank
				? `Your ${month} on Titan: ${played} played, ${d.season.name} ${rank}`
				: `Your ${month} on Titan: ${played} played`,
		title: `Your ${month}`,
	});
};

/* season-result ------------------------------------------------------------ */

export const seasonResult: Template = (data, ctx) => {
	const d = parse("season-result", seasonBlockData, data);
	const num = (n: number) => formatNumber(n, ctx.locale);
	const rank = `#${num(d.rank)}`;
	const players = playerCount(d.players, ctx.locale);
	return renderLayout({
		blocks: [
			rich(`${d.name} is over, and you finished {b}.`, `${rank} of ${players}`),
			rankHero(rank, `of ${players}`),
			stats([
				{ label: "Season level", value: num(d.level) },
				{ label: "Season XP", value: num(d.xp) },
			]),
			...(d.badges.length > 0 ? [label("Badges earned"), list(d.badges)] : []),
			button("See the leaderboards", "/leaderboards"),
		],
		ctx,
		kicker: { label: d.name, tone: "yellow" },
		reason: REASONS.recap,
		preheader: `You finished ${d.name} at ${rank} of ${players}.`,
		subject: `${d.name}: you finished ${rank}`,
		title: `${d.name} results`,
	});
};
