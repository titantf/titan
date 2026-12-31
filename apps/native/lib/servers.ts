// What the server screens say about a server. Platform-free (bun-tested).
import { cleanServerName } from "@hype/contracts/server-name";

import { plural } from "./format";
import type { LivePlayer, ServerView } from "./types";

const PLACE_CODE = /^[A-Z]{2,3}$/;

/** US states that older rows carry as their country: VA is not Vatican City. */
const US_STATES = new Set("AZ IA IL LA NY OR TX VA WA WY".split(" "));

/** The flag of a two-letter place code: phones draw these two signs as one. */
function flagOf(code: string): string {
	const alias = code === "UK" ? "GB" : code;
	const iso = US_STATES.has(code) ? "US" : alias;
	return iso.length === 2
		? String.fromCodePoint(
				...[...iso].map((sign) => 0x1_f1_a5 + (sign.codePointAt(0) ?? 0))
			)
		: "";
}

/**
 * Where the server's machine runs ("🇺🇸 VA", "🇩🇪 DE"): its registry country
 * code with its flag, else its region. The rule of `serverPlaceCode`
 * (@hype/game-contract/server-places), which this app does not depend on.
 */
export function placeOf(
	server: Pick<ServerView, "countryId" | "region">
): string {
	const country = server.countryId.trim().toUpperCase();
	return PLACE_CODE.test(country)
		? `${flagOf(country)} ${country}`.trim()
		: server.region;
}

type State = NonNullable<ServerView["state"]>;
type Room = Pick<ServerView, "live" | "state">;

/** People on a server and people joining it: the seats taken. */
const seated = (state: State): number => state.players + state.connecting;

const freeSeats = (state: State): number =>
	Math.max(0, state.slots - seated(state));

/** Free seats when all of them are kept for Titan+ and staff, else 0. */
export function plusSeats(state: State): number {
	const free = freeSeats(state);
	return free <= (state.reserved ?? 0) ? free : 0;
}

/** What stands under the player count: who still gets in. */
export function seatNote({ live, state }: Room): string {
	if (!(live && state)) {
		return "";
	}
	if (freeSeats(state) === 0) {
		return "Full";
	}
	const kept = plusSeats(state);
	if (kept > 0) {
		return `Last ${kept} for Titan+`;
	}
	return state.connecting > 0 ? `${state.connecting} joining` : "";
}

/** "3 / 7" on a map with waves, else "". */
export const waveOf = (state: State): string =>
	state.currentWave > 0 || state.totalWaves > 0
		? `${state.currentWave} / ${state.totalWaves}`
		: "";

/** What the server is playing: mission, wave and round, as on the website. */
export function runLine(state: ServerView["state"]): string {
	if (!state) {
		return "";
	}
	const wave = waveOf(state);
	return [
		state.mission ? state.missionName || state.mission : "",
		wave ? `Wave ${wave}` : "",
		state.status,
	]
		.filter(Boolean)
		.join(" · ");
}

/** Room for a new player first, then empty, Titan+ seats only, full, offline. */
function roomRank({ live, state }: Room): number {
	if (!(live && state)) {
		return 4;
	}
	if (freeSeats(state) === 0) {
		return 3;
	}
	if (plusSeats(state) > 0) {
		return 2;
	}
	return state.players > 0 ? 0 : 1;
}

/** The order of the list: where a player can go now, the busiest first. */
export const byRoom = (a: Room, b: Room): number =>
	roomRank(a) - roomRank(b) ||
	Number(a.state?.locked ?? false) - Number(b.state?.locked ?? false) ||
	(b.state?.players ?? 0) - (a.state?.players ?? 0);

/** What a server is called, up or down: the website's rule. */
export const serverNameOf = (
	server: Pick<ServerView, "address" | "alias" | "state">
): string =>
	server.state?.hostname || cleanServerName(server.alias) || server.address;

/**
 * What a server without a state is: down, or not known because the status
 * check stands still. Then the player may still try to join, as on the website.
 */
export const downWord = (statusKnown?: boolean): "offline" | "unknown" =>
	statusKnown === false ? "unknown" : "offline";

/** The class, level and state of a player: "BLU · Demoman · Lv 12 · Away". */
export function playerFacts(player: LivePlayer): string[] {
	const { away, className, level, rebirths = 0, team } = player;
	return [
		team === "spectator" ? "Spectator" : team.toUpperCase(),
		className && className[0]?.toUpperCase() + className.slice(1),
		`Lv ${level}`,
		rebirths > 0 ? plural(rebirths, "rebirth") : "",
		away ? "Away" : "",
	].filter(Boolean);
}
