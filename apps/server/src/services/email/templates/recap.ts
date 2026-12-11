// Recap mail: the monthly recap (which doubles as the season wrap now that
// seasons are calendar months), a standalone season result, the account
// birthday. Optional stats are left out when the data does not exist.
import { z } from "zod";
import type { Block, StatRow } from "./layout";
import {
	button,
	formatCents,
	formatDuration,
	formatNumber,
	heading,
	note,
	paragraph,
	renderLayout,
	statTable,
} from "./layout";
import type { Template } from "./registry";
import { EmailDataError } from "./registry";

function parse<T extends z.ZodType>(
	kind: string,
	schema: T,
	data: unknown
): z.infer<T> {
	const result = schema.safeParse(data);
	if (!result.success) {
		throw new EmailDataError(kind, result.error.issues);
	}
	return result.data;
}

const count = z.number().int().min(0);
const MONTH_KEY = /^\d{4}-(?:0[1-9]|1[0-2])$/u;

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
	/** Kills this month (from the profile totals; null before the second recap). */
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
		.regex(/^\d{17}$/u)
		.nullable()
		.default(null),
	topServer: z
		.object({ name: z.string().trim().min(1).max(120), seconds: count })
		.nullable()
		.default(null),
	xpGained: count.nullable().default(null),
});
export type MonthlyRecapData = z.input<typeof monthlyRecapData>;

/** "November 2026" for `2026-11`. */
export function monthLabel(month: string, locale: string): string {
	const [year, m] = month.split("-").map(Number);
	const date = new Date(Date.UTC(year ?? 1970, (m ?? 1) - 1, 1));
	try {
		return new Intl.DateTimeFormat(locale, {
			month: "long",
			timeZone: "UTC",
			year: "numeric",
		}).format(date);
	} catch {
		return month;
	}
}

/** "up 20% on October", "down 5% on October", "same as October". */
export function compare(
	now: number,
	before: number | null | undefined,
	previousLabel: string
): string | null {
	if (before === null || before === undefined) {
		return null;
	}
	if (before === 0) {
		return now > 0 ? `new this month (none in ${previousLabel})` : null;
	}
	const change = Math.round(((now - before) / before) * 100);
	if (change === 0) {
		return `same as ${previousLabel}`;
	}
	return change > 0
		? `up ${change}% on ${previousLabel}`
		: `down ${Math.abs(change)}% on ${previousLabel}`;
}

function previousMonthKey(month: string): string {
	const [year, m] = month.split("-").map(Number);
	const date = new Date(Date.UTC(year ?? 1970, (m ?? 1) - 2, 1));
	return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}`;
}

const boardName = (board: (typeof RANK_BOARDS)[number], label: string) => {
	if (board === "xp") {
		return "All-time XP board";
	}
	if (board === "country") {
		return label ? `${label} XP board` : "Country XP board";
	}
	return "Season board";
};

function seasonBlocks(season: SeasonBlockData, locale: string): Block[] {
	return [
		heading(`${season.name} final standings`),
		statTable([
			{
				hint: `of ${formatNumber(season.players, locale)} players`,
				label: "Final rank",
				value: `#${formatNumber(season.rank, locale)}`,
			},
			{ label: "Season XP", value: formatNumber(season.xp, locale) },
			{ label: "Season level", value: formatNumber(season.level, locale) },
		]),
		...(season.badges.length > 0
			? [paragraph(`Badges earned: ${season.badges.join(", ")}.`)]
			: []),
	];
}

export const monthlyRecap: Template = (data, ctx) => {
	const d = parse("monthly-recap", monthlyRecapData, data);
	const { locale } = ctx;
	const label = monthLabel(d.month, locale);
	const prevLabel =
		monthLabel(previousMonthKey(d.month), locale).split(" ")[0] ?? "";
	const rows: StatRow[] = [
		{
			hint: compare(d.playSeconds, d.previous?.playSeconds, prevLabel),
			label: "Play time",
			value: formatDuration(d.playSeconds),
		},
	];
	if (d.xpGained !== null) {
		rows.push({
			hint: compare(d.xpGained, d.previous?.xpGained, prevLabel),
			label: "XP gained",
			value: formatNumber(d.xpGained, locale),
		});
	}
	rows.push({
		hint:
			d.levelsGained && d.levelsGained > 0
				? `up ${d.levelsGained} this month`
				: null,
		label: "Level",
		value: formatNumber(d.level, locale),
	});
	if (d.topServer) {
		rows.push({
			hint: formatDuration(d.topServer.seconds),
			label: "Most played server",
			value: d.topServer.name,
		});
	}
	if (d.kills !== null) {
		rows.push({ label: "Kills", value: formatNumber(d.kills, locale) });
	}
	rows.push({
		hint: compare(
			d.creditsEarnedCents,
			d.previous?.creditsEarnedCents,
			prevLabel
		),
		label: "Credits earned",
		value: formatCents(d.creditsEarnedCents, locale),
	});
	const ranks = d.ranks.filter((r) => r.board !== "season");
	const blocks: Block[] = [
		paragraph(`Here is your ${label} on TITAN.`),
		statTable(rows),
		...(ranks.length > 0
			? [
					heading("Where you place"),
					statTable(
						ranks.map((r) => ({
							label: boardName(r.board, r.label),
							value: `#${formatNumber(r.rank, locale)}`,
						}))
					),
				]
			: []),
		...(d.season ? seasonBlocks(d.season, locale) : []),
		button("See your profile", d.steamId ? `/u/${d.steamId}` : "/stats"),
		note("Numbers cover the calendar month in UTC."),
	];
	return renderLayout({
		blocks,
		ctx,
		optOutLabel: "monthly recap emails",
		preheader: `${formatDuration(d.playSeconds)} played in ${label}`,
		subject: d.season
			? `Your ${label} on TITAN, and how ${d.season.name} ended`
			: `Your ${label} on TITAN`,
		title: d.season ? `${label} and ${d.season.name}` : `Your ${label}`,
	});
};

/* season-result ------------------------------------------------------------ */

export const seasonResult: Template = (data, ctx) => {
	const d = parse("season-result", seasonBlockData, data);
	return renderLayout({
		blocks: [
			paragraph(`${d.name} is over. Here is where you finished.`),
			...seasonBlocks(d, ctx.locale).slice(1),
			button("See the leaderboards", "/leaderboards"),
		],
		ctx,
		optOutLabel: "monthly recap emails",
		preheader: `You finished ${d.name} at #${d.rank}`,
		subject: `${d.name}: you finished #${d.rank}`,
		title: `${d.name} results`,
	});
};

/* birthday ----------------------------------------------------------------- */

export const birthdayData = z.object({
	years: z.number().int().min(1).max(100),
});

export const birthday: Template = (data, ctx) => {
	const d = parse("birthday", birthdayData, data);
	const years = d.years === 1 ? "one year" : `${d.years} years`;
	return renderLayout({
		blocks: [
			paragraph(
				`You joined TITAN ${years} ago today. Thanks for playing with us.`
			),
			button("Jump back in", "/servers"),
		],
		ctx,
		optOutLabel: "monthly recap emails",
		preheader: `${years} on TITAN`,
		subject: `Happy TITAN birthday: ${years}`,
		title: "Happy TITAN birthday",
	});
};
