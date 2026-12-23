/*
 * Level badges (#1240): one badge per admin rank (#1164), per contributor
 * level, per donor level (#676) and per Hero, YouTube and Twitch level (#1431),
 * and their small in-game chat icons (#1241).
 *
 * Badges are static 64 x 64 SVGs in apps/web/public/level-badges (no text, so
 * no fonts), the same in light and dark. Prestige climbs as on the medals
 * (badges-3d medal kit): the rim's metal goes steel, silver, gold, platinum,
 * diamond and, for admins, titan; the enamel keeps the rank's colour
 * (ADMIN_RANK_COLORS) or the Contributor red.
 *   Admin: a shield with 1, 2, then 3 rank stripes; Marshal adds a star,
 *   Overseer a laurel, Paragon a crown with gems.
 *   Contributor: the contributor medal's cog and spanner; Engineer adds
 *   rivets, Architect gems.
 *   Donor: a heart on emerald enamel in a scalloped rim, the same metals as
 *   the contributor levels; Benefactor adds rivets, Titan gems.
 *   Hero: a star on amber enamel in a sunburst rim. YouTube: a play button on
 *   red enamel in a screen. Twitch: a broadcast on purple enamel in a hexagon.
 *   All three climb in the same metals, with rivets at 4 and gems at 5.
 *
 * Chat icons are coloured glyphs that titan's plugins already print in TF2
 * chat (★ ☆ ✦ ✧), as `\x07RRGGBB` + glyph per part: the star in the role's
 * colour, the sparkles in the badge's metal. The admin icon is a filled star
 * and the contributor icon starts as an outlined one, as on the role marks;
 * the donor icon is the same in emerald (no plugin prints it yet).
 *
 * No imports but types: client components load it.
 */

import type { AdminRank } from "./admin-xp";
import type { LevelRole } from "./role-levels";

export const LEVEL_BADGE_DIR = "/level-badges";

/** A chat icon: glyphs in order, each with its colour (RRGGBB, no #). */
export type ChatIcon = readonly (readonly [glyph: string, color: string])[];

export interface LevelBadgeArt {
	chat: ChatIcon;
	/** Public path of the SVG. */
	src: string;
}

export const ADMIN_RANK_BADGES: Record<AdminRank, LevelBadgeArt> = {
	marshal: {
		chat: [
			["★", "C2621A"],
			["✧", "C2DEE1"],
		],
		src: `${LEVEL_BADGE_DIR}/admin-marshal.svg`,
	},
	overseer: {
		chat: [
			["✧", "AFE0F7"],
			["★", "A774F2"],
			["✧", "AFE0F7"],
		],
		src: `${LEVEL_BADGE_DIR}/admin-overseer.svg`,
	},
	paragon: {
		chat: [
			["✦", "3CB4F2"],
			["★", "E0B341"],
			["✦", "3CB4F2"],
		],
		src: `${LEVEL_BADGE_DIR}/admin-paragon.svg`,
	},
	recruit: {
		chat: [["★", "9CA3AF"]],
		src: `${LEVEL_BADGE_DIR}/admin-recruit.svg`,
	},
	sentinel: {
		chat: [["★", "0F9488"]],
		src: `${LEVEL_BADGE_DIR}/admin-sentinel.svg`,
	},
	warden: {
		chat: [["★", "2B7FD0"]],
		src: `${LEVEL_BADGE_DIR}/admin-warden.svg`,
	},
};

/** Contributor levels 1 to 5 (CONTRIBUTOR_LEVELS), index 0 is level 1. */
export const CONTRIBUTOR_LEVEL_BADGES: readonly LevelBadgeArt[] = [
	{ chat: [["☆", "EB2B2B"]], src: `${LEVEL_BADGE_DIR}/contributor-1.svg` },
	{ chat: [["★", "EB2B2B"]], src: `${LEVEL_BADGE_DIR}/contributor-2.svg` },
	{
		chat: [
			["★", "EB2B2B"],
			["✧", "EFCA61"],
		],
		src: `${LEVEL_BADGE_DIR}/contributor-3.svg`,
	},
	{
		chat: [
			["✧", "C2DEE1"],
			["★", "EB2B2B"],
			["✧", "C2DEE1"],
		],
		src: `${LEVEL_BADGE_DIR}/contributor-4.svg`,
	},
	{
		chat: [
			["✦", "AFE0F7"],
			["★", "EB2B2B"],
			["✦", "AFE0F7"],
		],
		src: `${LEVEL_BADGE_DIR}/contributor-5.svg`,
	},
];

/** Donor levels 1 to 5 (DONOR_LEVELS), index 0 is level 1. */
export const DONOR_LEVEL_BADGES: readonly LevelBadgeArt[] = [
	{ chat: [["☆", "2FA36B"]], src: `${LEVEL_BADGE_DIR}/donor-1.svg` },
	{
		chat: [
			["★", "2FA36B"],
			["✧", "CACED3"],
		],
		src: `${LEVEL_BADGE_DIR}/donor-2.svg`,
	},
	{
		chat: [
			["★", "2FA36B"],
			["✧", "EFCA61"],
		],
		src: `${LEVEL_BADGE_DIR}/donor-3.svg`,
	},
	{
		chat: [
			["✧", "C2DEE1"],
			["★", "2FA36B"],
			["✧", "C2DEE1"],
		],
		src: `${LEVEL_BADGE_DIR}/donor-4.svg`,
	},
	{
		chat: [
			["✦", "AFE0F7"],
			["★", "2FA36B"],
			["✦", "AFE0F7"],
		],
		src: `${LEVEL_BADGE_DIR}/donor-5.svg`,
	},
];

/** Levels 1 to 5 of a role: its star in `color`, sparkles in the rim's metal. */
const levelArt = (role: LevelRole, color: string): readonly LevelBadgeArt[] => {
	const chats: readonly ChatIcon[] = [
		[["☆", color]],
		[
			["★", color],
			["✧", "CACED3"],
		],
		[
			["★", color],
			["✧", "EFCA61"],
		],
		[
			["✧", "C2DEE1"],
			["★", color],
			["✧", "C2DEE1"],
		],
		[
			["✦", "AFE0F7"],
			["★", color],
			["✦", "AFE0F7"],
		],
	];
	return chats.map((chat, i) => ({
		chat,
		src: `${LEVEL_BADGE_DIR}/${role}-${i + 1}.svg`,
	}));
};

/** Enamel colours of the Hero, Twitch and YouTube badges, also of their titles. */
export const ROLE_LEVEL_BADGE_COLORS = {
	hero: "E07A12",
	twitch: "7A45E6",
	youtube: "D8202B",
} as const;

/** The badges of every role with levels (ROLE_LEVELS), index 0 is level 1. */
export const ROLE_LEVEL_BADGES: Record<LevelRole, readonly LevelBadgeArt[]> = {
	contributor: CONTRIBUTOR_LEVEL_BADGES,
	donor: DONOR_LEVEL_BADGES,
	hero: levelArt("hero", ROLE_LEVEL_BADGE_COLORS.hero),
	twitch: levelArt("twitch", ROLE_LEVEL_BADGE_COLORS.twitch),
	youtube: levelArt("youtube", ROLE_LEVEL_BADGE_COLORS.youtube),
};

/** The badge of a role's level (clamped to 1-5). */
export function roleLevelBadge(role: LevelRole, level: number): LevelBadgeArt {
	const badges = ROLE_LEVEL_BADGES[role];
	const i = Math.min(badges.length - 1, Math.max(0, Math.floor(level) - 1));
	return badges[i] as LevelBadgeArt;
}

/** The badge of a contributor level (clamped to 1-5). */
export function contributorLevelBadge(level: number): LevelBadgeArt {
	const i = Math.min(
		CONTRIBUTOR_LEVEL_BADGES.length - 1,
		Math.max(0, Math.floor(level) - 1)
	);
	return CONTRIBUTOR_LEVEL_BADGES[i] as LevelBadgeArt;
}

/** A chat icon as SourceMod colour codes: "\x07RRGGBB★\x07RRGGBB✧". */
export function chatIconCodes(icon: ChatIcon): string {
	return icon.map(([glyph, color]) => `\x07${color}${glyph}`).join("");
}
