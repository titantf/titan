// The words of server boosts (#429) and server levels (#6311), and what a
// member can do with each of their two boosts. Pure: tested without a page
// (boosts-model.test.ts).
import {
	type BoostServer,
	type MyServerBoost,
	nextServerBoostLevel,
	SERVER_BOOST_LEVELS,
	SERVER_BOOST_WAIT_DAYS,
	SERVER_BOOST_XP_HOURS,
	type ServerBoostLevel,
	type ServerBoostMark,
	type ServerBoostMode,
	type ServerBoostPlayer,
	serverBoostXpPct,
} from "@hype/contracts/server-boosts-rules";

import { countLabel } from "@/lib/format";

import { timeLeft } from "../play/live-now-model";

export const BOOSTS_HREF = "/servers/boosts";
/** The server a link asks to boost: the Boosts page has it picked already. */
export const BOOST_SERVER_PARAM = "server";

/** Both under the servers' keys; the first one refreshes both. */
export const SERVER_BOOSTS_KEY = ["servers", "boosts"] as const;
export const MY_BOOSTS_KEY = [...SERVER_BOOSTS_KEY, "me"] as const;

const [FIRST_LEVEL, ...HIGHER_LEVELS] = SERVER_BOOST_LEVELS;

/** The extra XP of a level: "+25% XP". */
export const boostXp = (
	level: ServerBoostLevel,
	mode: ServerBoostMode
): string => `+${serverBoostXpPct(level, mode)}% XP`;

/** What one boost gives on any server. */
const FIRST_XP = boostXp(FIRST_LEVEL.level, "play");

export const levelLabel = (level: ServerBoostLevel): string =>
	level === 0 ? "No level yet" : `Level ${level}`;

/** "1 boost", "4 boosts". */
export const boostCount = (boosts: number): string =>
	countLabel(boosts, "boost");

/** What is missing for the next level: "2 more boosts for Level 3". */
export function nextLevelText(boosts: number): string {
	const next = nextServerBoostLevel(boosts);
	if (!next) {
		return "The highest level";
	}
	const { level, missing } = next;
	return boosts === 0
		? `${boostCount(missing)} for ${levelLabel(level)}`
		: `${countLabel(missing, "more boost")} for ${levelLabel(level)}`;
}

/** How full each level's part of the bar is, in percent. */
export function levelFills(
	boosts: number
): { level: ServerBoostLevel; pct: number }[] {
	return SERVER_BOOST_LEVELS.map((step, index) => {
		const from = SERVER_BOOST_LEVELS[index - 1]?.boosts ?? 0;
		const part = (boosts - from) / (step.boosts - from);
		return {
			level: step.level,
			pct: Math.round(Math.min(1, Math.max(0, part)) * 100),
		};
	});
}

/** "4 make it Level 2 and 8 make it Level 3" */
const STEPS_TEXT = HIGHER_LEVELS.map(
	(step) => `${step.boosts} make it ${levelLabel(step.level)}`
).join(" and ");

/** What boosts do, for a visitor. */
export const BOOST_RULE = `Everyone on a boosted server gets ${FIRST_XP} or more for ${SERVER_BOOST_XP_HOURS} hours, counted from its newest boost. Boosts on one server add up: ${STEPS_TEXT}.`;

/** What a server without a boost would get. */
export const NO_BOOST_TEXT = `Nobody boosts this server now. One boost gives everyone on it ${FIRST_XP} for ${SERVER_BOOST_XP_HOURS} hours.`;

/** Over the list of levels. */
export const LEVELS_TEXT = `Every boost on a server counts, also after its ${SERVER_BOOST_XP_HOURS} hours of extra XP. A level keeps the perks of the ones before it.`;

/** The description of the Boosts page for search engines. */
export const BOOSTS_DESCRIPTION = `Boost a Titan TF2 server with Titan+: everyone on it gets ${FIRST_XP} for ${SERVER_BOOST_XP_HOURS} hours. More boosts raise its level, for more XP and perks.`;

/** Players a badge names before "and 2 more". */
const MAX_NAMES = 2;

export const boosterName = (player: ServerBoostPlayer): string =>
	player.name || player.steamId || "Unknown";

/** Time until `iso` ("1 d 4 h"); null without one or once it has passed. */
export const leftUntil = (iso: string | null, now: number): string | null =>
	iso === null ? null : timeLeft(Date.parse(iso) - now);

/** "Boosted by Ann, Ben and 2 more". */
export function boostedBy(players: readonly ServerBoostPlayer[]): string {
	const names = players.slice(0, MAX_NAMES).map(boosterName);
	const more = players.length - names.length;
	if (more > 0) {
		return `Boosted by ${names.join(", ")} and ${more} more`;
	}
	return `Boosted by ${names.join(" and ")}`;
}

/** The extra XP of a boosted server now, or that it has run out. */
export function boostXpText(
	{ level, mode, xpEndsAt }: ServerBoostMark,
	now: number
): string {
	const left = leftUntil(xpEndsAt, now);
	return left
		? `${boostXp(level, mode)} for everyone here, ${left} left.`
		: `The ${SERVER_BOOST_XP_HOURS} hours of extra XP are over. A new boost starts them again.`;
}

/** The badge: "Level 2 +25% XP" while the extra XP runs, else "Level 2". */
export const boostBadgeText = ({
	level,
	mode,
	xpEndsAt,
}: ServerBoostMark): string =>
	xpEndsAt ? `${levelLabel(level)} ${boostXp(level, mode)}` : levelLabel(level);

/** The hint on the badge: who boosts it, how long the XP runs, what is next. */
export const boostTip = (boost: ServerBoostMark, now: number): string =>
	`${boostedBy(boost.players)}. ${boostXpText(boost, now)} ${nextLevelText(boost.boosts)}.`;

/**
 * A server in the list to pick from. With its place, as two can share a name,
 * and with a word when it is off: its 48 hours of extra XP would run for nobody.
 */
export const boostServerLabel = (
	{ name, online }: BoostServer,
	place: string
): string => `${name}, ${place}${online ? "" : ", offline"}`;

export interface BoostSlotState {
	/** It can be placed now. */
	canPlace: boolean;
	/** The line under the boost's name. */
	line: string;
	/** The button that places it. */
	placeLabel: string;
}

/** What one of the member's boosts can do. `plus`: Titan+ is active. */
export function boostSlotState(
	boost: MyServerBoost,
	{ now, plus }: { now: number; plus: boolean }
): BoostSlotState {
	const placeLabel = boost.server ? "Place again" : "Place boost";
	if (!plus) {
		return {
			canPlace: false,
			line: boost.server
				? "Sleeping until you have Titan+ again."
				: "Not on a server.",
			placeLabel,
		};
	}
	const wait = leftUntil(boost.freeAt, now);
	if (wait) {
		return {
			canPlace: false,
			line: `You can place it again in ${wait}.`,
			placeLabel,
		};
	}
	return {
		canPlace: true,
		line: boost.server
			? "You can move it, or place it here again for more XP."
			: "Ready to place.",
		placeLabel,
	};
}

/** The confirm step says what it gives and that the boost then has to wait. */
export const PLACE_TEXT = `Everyone on the server gets at least ${FIRST_XP} for ${SERVER_BOOST_XP_HOURS} hours, and the boost counts for the server's level. The boost then waits ${SERVER_BOOST_WAIT_DAYS} days before you can place it again, even if you take it off sooner.`;

/** What taking a boost off means now. `plus`: Titan+ is active. */
export function takeOffText(
	boost: MyServerBoost,
	{ now, plus }: { now: number; plus: boolean }
): string {
	if (!plus) {
		// It sleeps: it gives no XP that could stop.
		return "You need Titan+ to place the boost again.";
	}
	const wait = leftUntil(boost.freeAt, now);
	return `Extra XP the server has from this boost stops now, and its level can drop. ${
		wait
			? `You can place the boost again in ${wait}.`
			: "You can place the boost again at any time."
	}`;
}
