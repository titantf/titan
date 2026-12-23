// The title in the game snapshot (`profile.title`): the title over the head
// (never in chat, #1241: chat shows role icons, ../game/core/chat-icons.ts)
// and the XP bonus the boosts panel shows. The title is the one the player
// wears (#945): the item in their Title slot, picked in Loadout >
// Title on the site or with !titles in game. Nothing is shown without one.
// The XP bonus comes from the titles they hold, worn or not.
//
// The Sponsor role title (#945) is account-wide on the site, but in game a
// sponsor is marked only on the server they sponsor, by titan-chat's
// "★ Sponsor" (bootstrap `sponsor.steamId`). Worn, it shows no game tag, so
// it never reads "Sponsor" on a server they do not sponsor (#1129).
//
// Staff also get their admin XP rank (`profile.adminBadge`, #1164), shown
// next to the name; a change of rank or level reaches connected players
// through refreshGameTitles like a title.
import {
	formatTitleGradient,
	gameTitleGradient,
	parseTitleGradient,
} from "@hype/contracts/title-gradient";
import {
	REGION_OWNER_XP_BOOST_PCT,
	titleDef,
} from "@hype/contracts/titles-catalog";
import { unusualGameSpec } from "@hype/contracts/unusual-effect-list";

import { logEvent } from "../../lib/request-log";
import { adminBadgesFor } from "../admin-xp/badge";
import { bumpRevs, revFromDate } from "../game/core/revs";

import { equippedTitleOf } from "./equipped";
import { findTitleDefinition } from "./grants";
import { currentHolders } from "./holders";

/** Role titles the game never shows as a tag (see the top of this file). */
const SITE_ONLY_TITLE_KEYS = ["sponsor"] as const;

export interface GameTitle {
	/** RRGGBB of the tag, "" without a title. */
	color: string;
	/**
	 * Gradient spec of the title, stops lifted to read on black (#1343,
	 * contracts/title-gradient.ts); absent on a solid title.
	 */
	gradient?: string;
	/** Text of the tag ("Gift Giver", "Admin"), "" without a title. */
	name: string;
	/** Effect of an Unusual title (#1449), as the plugin reads it; absent without one. */
	unusual?: string;
	/** XP bonus in percent while holding it (0 = none). */
	xpBoostPct: number;
}

export const NO_GAME_TITLE: GameTitle = { color: "", name: "", xpBoostPct: 0 };

/**
 * The admin XP badge in the game snapshot (`profile.adminBadge`, #1164): a
 * current staff member's admin rank, shown next to their name in chat and on
 * the target HUD. The level is always sent: a game server is trusted, and the
 * plugin shows it only to staff viewers. `rank` "" and `level` 0 = none.
 */
export interface GameAdminBadge {
	level: number;
	rank: string;
	rankName: string;
}

export const NO_GAME_ADMIN_BADGE: GameAdminBadge = {
	level: 0,
	rank: "",
	rankName: "",
};

/**
 * The admin badge of a player, or NO_GAME_ADMIN_BADGE (not staff, no admin
 * XP yet, or the ledger could not be read: the profile still loads).
 */
export async function gameAdminBadgeOf(
	userId: unknown
): Promise<GameAdminBadge> {
	const key = String(userId);
	const badge = await adminBadgesFor([key], { viewerIsStaff: true })
		.then((badges) => badges.get(key))
		.catch((error: unknown) => {
			logEvent("warn", { action: "titles.admin_badge_failed" }, error);
			return null;
		});
	if (!badge) {
		return NO_GAME_ADMIN_BADGE;
	}
	return {
		level: badge.level ?? 0,
		rank: badge.rank,
		rankName: badge.rankName,
	};
}

/**
 * Tell the game servers that these players' `profile` section changed (a
 * title was given, worn, taken off or taken away), so a connected player's
 * chat tag follows without a reconnect. Best effort: a failure is logged, and
 * the XP boost never depends on it (the server computes it per award).
 */
export async function refreshGameTitles(
	steamIds: Iterable<string | null | undefined>,
	now: Date = new Date()
): Promise<void> {
	const unique = [...new Set([...steamIds].filter(Boolean))] as string[];
	const rev = revFromDate(now);
	await Promise.all(
		unique.map((steamId) =>
			bumpRevs(steamId, ["profile"], rev).catch((error: unknown) => {
				logEvent("warn", { action: "titles.rev_bump_failed" }, error);
			})
		)
	);
}

/** XP bonus of the titles of the day or region this player holds now. */
async function heldBoostPct(userId: string, now: Date): Promise<number> {
	const mine = (await currentHolders(now)).filter(
		(row) => row.userId === userId && titleDef(row.titleId)
	);
	return Math.min(
		REGION_OWNER_XP_BOOST_PCT,
		mine.reduce((best, row) => Math.max(best, row.boostPct), 0)
	);
}

export async function gameTitleOf(
	userId: unknown,
	now: Date = new Date()
): Promise<GameTitle> {
	const key = String(userId);
	const [worn, xpBoostPct, siteOnly] = await Promise.all([
		equippedTitleOf(key),
		heldBoostPct(key, now),
		Promise.all(SITE_ONLY_TITLE_KEYS.map((k) => findTitleDefinition(k))),
	]);
	const shown =
		worn && !siteOnly.some((def) => def && String(def._id) === worn.itemId)
			? worn
			: null;
	const gradient = parseTitleGradient(shown?.gradient);
	const unusual = unusualGameSpec(shown?.unusual?.id);
	return {
		color: shown?.gameColor ?? "",
		...(gradient
			? { gradient: formatTitleGradient(gameTitleGradient(gradient)) }
			: {}),
		name: shown?.name ?? "",
		...(unusual ? { unusual } : {}),
		xpBoostPct,
	};
}
