// Titan's birthday email (Designer 2, 13 Dec 2026). Titan was founded on
// 10 November 2015 (@hype/contracts/flair-titan-birthday); every year on
// that day it has a birthday, with a hat of its own. Sent in the birthday
// week to players with news emails on, after that year's Titan hat was given
// to them. From the top: the year's hero (the hat over Titan's sword), a
// Titan blue age badge with the founding date, Titan's own numbers, the
// player's own line (since when they play here), the hat on their avatar and
// one "Wear it" button. Every number is real: a missing or 0 count drops its
// tile, and with none the section is left out.
import {
	ordinal,
	TITAN_FOUNDED,
	titanAge,
} from "@hype/contracts/flair-titan-birthday";
import { z } from "zod";

import { hatAvatarUrl } from "../hat-avatar";
import { BLOCK_GAP, PANEL_RADIUS } from "./blocks";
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
} from "./layout";
import { parseData, type Template } from "./registry";
import { COLORS, DISPLAY_FONT, esc, TEXT_FONT } from "./tokens";

/** Ink on Titan blue, the same in light and dark. */
const INK = "#111921";

/** A count; 0 and null both leave the tile out. */
const amount = z.number().int().min(0).nullable().default(null);

export const titanBirthdayStatsData = z.object({
	/** Countries players have joined from, all time. */
	countries: amount,
	/** Hours played on Titan servers, all time (whole hours). */
	hours: amount,
	/** Unique players, all time. */
	players: amount,
	/** Rounds played on Titan servers, all time. */
	rounds: amount,
});
export type TitanBirthdayStats = z.input<typeof titanBirthdayStatsData>;

export const titanBirthdayData = z.object({
	/** The player's Steam avatar (avatarfull); null draws the default avatar. */
	avatarUrl: z.string().trim().max(500).nullable().default(null),
	/** "Founders' Topper", without the year. */
	hatName: z.string().trim().min(1).max(80),
	/** When the player joined Titan (ISO), for "You've been here since ...". */
	joinedAt: z.string().datetime().nullable().default(null),
	/** Titan's own all-time numbers; null leaves the section out. */
	stats: titanBirthdayStatsData.nullable().default(null),
	/** The birthday's year: the hat's year. Titan turns year - 2015. */
	year: z.number().int().min(2016).max(2999),
});
export type TitanBirthdayData = z.input<typeof titanBirthdayData>;

/** Hero picture as shown: 600x280 (1200x560 file). */
const HERO_HEIGHT = 280;
const TABLE = `role="presentation" cellpadding="0" cellspacing="0" border="0"`;

const dateFormat = (locale: string, parts: Intl.DateTimeFormatOptions) =>
	new Intl.DateTimeFormat(safeLocale(locale), { ...parts, timeZone: "UTC" });

/** "10 November 2015" in the reader's language. */
const foundedOn = (locale: string): string =>
	dateFormat(locale, { day: "numeric", month: "long", year: "numeric" }).format(
		new Date(TITAN_FOUNDED)
	);

function monthYear(iso: string | null, locale: string): string {
	const date = iso ? new Date(iso) : null;
	if (!date || Number.isNaN(date.getTime())) {
		return "";
	}
	return dateFormat(locale, { month: "long", year: "numeric" }).format(date);
}

/**
 * The age badge: Titan's age huge on a Titan blue panel, "Years of Titan"
 * and the founding date beside it. Titan blue carries ink in light and dark.
 */
function ageBadge(age: number, founded: string): Block {
	const word = age === 1 ? "Year of Titan" : "Years of Titan";
	const line = `Founded ${founded}.`;
	return {
		html: `<table ${TABLE} width="100%" style="margin:0 0 ${BLOCK_GAP}px;"><tr><td bgcolor="${COLORS.blue}" style="background:${COLORS.blue};border-radius:${PANEL_RADIUS}px;padding:22px 24px;"><table ${TABLE}><tr><td valign="middle" style="padding:0 18px 0 0;font-family:${DISPLAY_FONT};font-stretch:125%;font-size:80px;line-height:80px;font-weight:800;color:${INK};white-space:nowrap;">${esc(String(age))}</td><td valign="middle"><p style="margin:0;font-family:${DISPLAY_FONT};font-stretch:125%;font-size:22px;line-height:26px;font-weight:800;color:${INK};">${esc(word)}</p><p style="margin:6px 0 0;font-family:${TEXT_FONT};font-size:15px;line-height:22px;font-weight:600;color:${INK};">${esc(line)}</p></td></tr></table></td></tr></table>`,
		text: `${age} ${word}\n${line}`,
	};
}

/**
 * Titan's numbers; nothing when no count is known. The label is set in caps,
 * so it never names the brand.
 */
function statBlocks(
	s: z.infer<typeof titanBirthdayStatsData> | null,
	age: number,
	locale: string
): Block[] {
	if (!s) {
		return [];
	}
	const n = (value: number) => formatNumber(value, locale);
	const cells: StatRow[] = [];
	if (s.players) {
		cells.push({ label: "Players", value: n(s.players) });
	}
	if (s.countries) {
		cells.push({ label: "Countries", value: n(s.countries) });
	}
	if (s.hours) {
		cells.push({ label: "Hours played", value: `${n(s.hours)} h` });
	}
	if (s.rounds) {
		cells.push({ label: "Rounds played", value: n(s.rounds) });
	}
	return cells.length > 0
		? [label(`${age} years in numbers`), stats(cells)]
		: [];
}

export const titanBirthday: Template = (data, ctx) => {
	const d = parseData("titan-birthday", titanBirthdayData, data);
	const age = titanAge(d.year);
	const nth = ordinal(age);
	const founded = foundedOn(ctx.locale);
	const since = monthYear(d.joinedAt, ctx.locale);
	const hat = `${d.hatName} (${d.year})`;
	const alt = `${d.hatName}, the hat of Titan's ${nth} birthday`;
	return renderLayout({
		blocks: [
			paragraph(
				`Titan started on ${founded}. This week it turns ${age}, so we made a birthday hat and gave you one.`
			),
			ageBadge(age, founded),
			...statBlocks(d.stats, age, ctx.locale),
			...(since
				? [paragraph(`You've been here since ${since}. Thanks for playing.`)]
				: []),
			birthdayGift({
				hatAlt: alt,
				hatName: hat,
				lead: "Your birthday hat",
				line: "is yours to keep. Every Titan birthday has its own.",
				pictureUrl: hatAvatarUrl(d.year, d.avatarUrl, "titan"),
			}),
			button("Wear it", "/loadout#look"),
		],
		ctx,
		hero: hero({
			alt,
			height: HERO_HEIGHT,
			src: emailArt(`titan-birthday-hero-${d.year}.png`),
		}),
		kicker: { label: "Birthday week", tone: "blue" },
		preheader: `Founded ${founded}. Your ${d.hatName} is waiting.`,
		reason: REASONS.news,
		subject: `Titan turns ${age}`,
		title: `Titan turns ${age}`,
	});
};
