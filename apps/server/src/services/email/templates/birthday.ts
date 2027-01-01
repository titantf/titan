// The birthday email (Designer 2, round 2: Shared/design/titan-emails-1212.md
// section 1; round 3 on 13 Dec after Jia Wei found it "just text"). Sent on
// the player's own saved birthday by the email-birthdays job, after that
// year's birthday hat was given. From the top: the year's hero picture, a
// yellow years-on-Titan badge (from the first anniversary of joining), the
// player's own all-time numbers, the hat on their avatar and one "Wear it"
// button. Every number is real: a missing or 0 stat drops its tile, and with
// no stats at all the section is left out.
import { playedMapName } from "@hype/contracts/map-names";
import { z } from "zod";
import { hatAvatarUrl } from "../hat-avatar";
import { PANEL_CLOSE, panelOpen } from "./blocks";
import {
	type Block,
	birthdayGift,
	button,
	emailArt,
	formatNumber,
	hero,
	label,
	paragraph,
	REASONS,
	renderLayout,
	type StatRow,
	safeLocale,
	stats,
	statTable,
} from "./layout";
import { parseData, type Template } from "./registry";
import { COLORS, DISPLAY_FONT, esc, TEAM, TEXT_FONT } from "./tokens";

/** A count; 0 and null both leave the tile out. */
const amount = z.number().int().min(0).nullable().default(null);

export const birthdayStatsData = z.object({
	/** All-time hours played (mostactive total, whole hours). */
	hours: amount,
	kills: amount,
	/** Level from XP; null at level 1. */
	level: amount,
	roundsWon: amount,
	/** The map played longest (official servers), from 1 hour. */
	topMap: z
		.object({
			hours: z.number().int().min(1),
			name: z.string().trim().min(1).max(80),
			rounds: amount,
		})
		.nullable()
		.default(null),
	xp: amount,
});
export type BirthdayStats = z.input<typeof birthdayStatsData>;

export const birthdayData = z.object({
	/** The player's Steam avatar (avatarfull); null shows the hat alone. */
	avatarUrl: z.string().trim().max(500).nullable().default(null),
	/** "Confetti Cone", without the year. */
	hatName: z.string().trim().min(1).max(80),
	/** When the player joined Titan (ISO), for "Since May 2023". */
	joinedAt: z.string().datetime().nullable().default(null),
	stats: birthdayStatsData.nullable().default(null),
	/** The player's local calendar year: the hat's year. */
	year: z.number().int().min(2000).max(2999),
	/** Whole years since the player joined Titan (0 in the first year). */
	yearsOnTitan: z.number().int().min(0).max(100).default(0),
});
export type BirthdayData = z.input<typeof birthdayData>;

/** Hero picture as shown: 600x280 (1200x560 file). */
const HERO_HEIGHT = 280;
const TABLE = `role="presentation" cellpadding="0" cellspacing="0" border="0"`;

function monthYear(iso: string | null, locale: string): string {
	const date = iso ? new Date(iso) : null;
	if (!date || Number.isNaN(date.getTime())) {
		return "";
	}
	return new Intl.DateTimeFormat(safeLocale(locale), {
		month: "long",
		timeZone: "UTC",
		year: "numeric",
	}).format(date);
}

/**
 * The years badge: the count huge on a yellow panel, "Years on Titan" and
 * the month they joined beside it. Fixed ink on yellow in light and dark.
 * "Titan" stays in normal case (the brand is never all caps).
 */
function yearsBadge(years: number, since: string): Block {
	const word = years === 1 ? "Year on Titan" : "Years on Titan";
	const line = since
		? `Since ${since}. Thanks for every round.`
		: "Thanks for every round.";
	return {
		html: `${panelOpen("22px 24px", undefined, TEAM.yellow)}<table ${TABLE}><tr><td valign="middle" style="padding:0 18px 0 0;font-family:${DISPLAY_FONT};font-stretch:125%;font-size:80px;line-height:80px;font-weight:800;color:${COLORS.ink};white-space:nowrap;">${esc(String(years))}</td><td valign="middle"><p style="margin:0;font-family:${DISPLAY_FONT};font-stretch:125%;font-size:22px;line-height:26px;font-weight:800;color:${COLORS.ink};">${esc(word)}</p><p style="margin:6px 0 0;font-family:${TEXT_FONT};font-size:15px;line-height:22px;font-weight:600;color:${COLORS.ink};">${esc(line)}</p></td></tr></table>${PANEL_CLOSE}`,
		text: `${years} ${word}\n${line}`,
	};
}

/** The stat tiles and the top map row; nothing when no stat is known. */
function statBlocks(
	s: z.infer<typeof birthdayStatsData> | null,
	years: number,
	locale: string
): Block[] {
	if (!s) {
		return [];
	}
	const n = (value: number) => formatNumber(value, locale);
	const cells: StatRow[] = [];
	if (s.hours) {
		cells.push({ label: "Hours played", value: `${n(s.hours)} h` });
	}
	if (s.level) {
		cells.push({
			hint: s.xp ? `${n(s.xp)} XP` : undefined,
			label: "Level",
			value: n(s.level),
		});
	}
	if (s.kills) {
		cells.push({ label: "Kills", value: n(s.kills) });
	}
	if (s.roundsWon) {
		cells.push({ label: "Rounds won", value: n(s.roundsWon) });
	}
	const map = s.topMap;
	const mapRow: StatRow[] = map
		? [
				{
					hint: map.rounds
						? `${n(map.hours)} h, ${n(map.rounds)} ${map.rounds === 1 ? "round" : "rounds"}`
						: `${n(map.hours)} h`,
					label: "Most played map",
					value: playedMapName(map.name),
				},
			]
		: [];
	if (cells.length === 0 && mapRow.length === 0) {
		return [];
	}
	return [
		label(
			years === 0
				? "Your numbers so far"
				: `Your ${years === 1 ? "year" : "years"} in numbers`
		),
		stats(cells),
		statTable(mapRow),
	];
}

export const birthday: Template = (data, ctx) => {
	const d = parseData("birthday", birthdayData, data);
	const hat = `${d.hatName} (${d.year})`;
	const alt = `${d.hatName}, the ${d.year} Titan birthday hat`;
	const name = ctx.name.trim();
	const years = d.yearsOnTitan;
	return renderLayout({
		blocks: [
			paragraph("It's your birthday, so we got you something."),
			...(years >= 1
				? [yearsBadge(years, monthYear(d.joinedAt, ctx.locale))]
				: []),
			...statBlocks(d.stats, years, ctx.locale),
			birthdayGift({
				hatAlt: alt,
				hatName: hat,
				pictureUrl: hatAvatarUrl(d.year, d.avatarUrl),
			}),
			button("Wear it", "/loadout/website#look"),
		],
		ctx,
		hero: hero({
			alt,
			height: HERO_HEIGHT,
			src: emailArt(`birthday-hero-${d.year}.png`),
		}),
		kicker: { label: "Birthday", tone: "yellow" },
		preheader: `A hat for your birthday: ${d.hatName} is yours to keep.`,
		reason: REASONS.birthday,
		subject: name ? `Happy birthday, ${name}` : "Happy birthday",
		title: "Happy birthday",
	});
};
