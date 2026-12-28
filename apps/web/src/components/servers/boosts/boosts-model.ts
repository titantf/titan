// The words of server boosts (#429), and what a member can do with each of
// their two. Pure: tested without a page (boosts-model.test.ts).
import {
	type BoostServer,
	type MyServerBoost,
	SERVER_BOOST_WAIT_DAYS,
	SERVER_BOOST_XP_HOURS,
	SERVER_BOOST_XP_PCT,
	type ServerBoostMark,
	type ServerBoostPlayer,
} from "@hype/contracts/server-boosts-rules";

import { timeLeft } from "../play/live-now-model";

export const BOOSTS_HREF = "/servers/boosts";
/** The server a link asks to boost: the Boosts page has it picked already. */
export const BOOST_SERVER_PARAM = "server";

/** Both under the servers' keys; the first one refreshes both. */
export const SERVER_BOOSTS_KEY = ["servers", "boosts"] as const;
export const MY_BOOSTS_KEY = [...SERVER_BOOSTS_KEY, "me"] as const;

export const BOOST_XP = `+${SERVER_BOOST_XP_PCT}% XP`;

/** What a boost does, in one sentence. */
export const BOOST_RULE = `Everyone on the server gets ${BOOST_XP} for ${SERVER_BOOST_XP_HOURS} hours, counted from its newest boost.`;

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
export function boostXpText(xpEndsAt: string | null, now: number): string {
	const left = leftUntil(xpEndsAt, now);
	return left
		? `${BOOST_XP} for everyone here, ${left} left.`
		: `The ${SERVER_BOOST_XP_HOURS} hours of extra XP are over. A new boost starts them again.`;
}

/** The hint on the badge: who boosts it and how long the XP runs. */
export const boostTip = (boost: ServerBoostMark, now: number): string =>
	`${boostedBy(boost.players)}. ${boostXpText(boost.xpEndsAt, now)}`;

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
export const PLACE_TEXT = `${BOOST_RULE} The boost then waits ${SERVER_BOOST_WAIT_DAYS} days before you can place it again, even if you take it off sooner.`;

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
	return `Extra XP the server has from this boost stops now. ${
		wait
			? `You can place the boost again in ${wait}.`
			: "You can place the boost again at any time."
	}`;
}
