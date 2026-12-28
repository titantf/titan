// What a player can do at a pet stadium, and its words (#3613).
import { MAP_MODE_LABEL, modeOfMap } from "@hype/contracts/maps-limits";
import type { OwnPet } from "@hype/contracts/pets/api";
import type { FamilyPet } from "@hype/contracts/pets/breeding-api";
import { STADIUM, STADIUM_PAY } from "@hype/contracts/pets/stadiums";
import type {
	StadiumDetail,
	StadiumFight,
} from "@hype/contracts/pets/stadiums-api";

import { formatCreditsFull } from "@/lib/format";

import { staysHome } from "../expeditions/expedition-words";

export const familyName = (pet: FamilyPet): string =>
	pet.name || pet.speciesName;

/** Tells maps of one name apart: the map's mode, else the name of its file. */
export function stadiumMode(map: string): string {
	const mode = modeOfMap(map);
	return mode === "other" ? map : MAP_MODE_LABEL[mode];
}

/** Why this pet cannot go in or fight, or null. */
export const cannotFight = (
	own: Pick<OwnPet, "food" | "grownAt">,
	now: Date
): string | null =>
	staysHome(own, now) ??
	(own.food < STADIUM.foodToEnter
		? `Hungry, needs ${STADIUM.foodToEnter}% food`
		: null);

export type StadiumHelp = "servers" | "sign-in";

export type StadiumMove =
	/** Pick a pet and put it in. */
	| { kind: "enter" }
	/** Pick pets and fight for it. */
	| { kind: "challenge" }
	/** Not now, but at this moment. */
	| { kind: "wait"; text: string; until: string }
	/** Not possible, why, and what the player can do about it. */
	| { help?: StadiumHelp; kind: "no"; text: string };

const no = (text: string): StadiumMove => ({ kind: "no", text });

/** What the player can do here now. The server checks it again. */
export function stadiumMove(
	stadium: Pick<
		StadiumDetail,
		| "defenders"
		| "holder"
		| "inRotation"
		| "name"
		| "now"
		| "protectedUntil"
		| "you"
	>
): StadiumMove {
	const { defenders, holder, inRotation, name, protectedUntil, you } = stadium;
	if (!you) {
		return {
			help: "sign-in",
			kind: "no",
			text: "Sign in to put a pet in or to challenge the holder.",
		};
	}
	if (defenders.some(({ mine }) => mine)) {
		return no("Your pet guards this stadium.");
	}
	if (!inRotation) {
		return no(
			`No Titan server plays ${name} any more, so nobody can take part.`
		);
	}
	const room = holder?.guild ? STADIUM.guildPets : STADIUM.soloPets;
	if (you.own && defenders.length >= room) {
		return no("Your guild has all its pets in here.");
	}
	if (you.barredUntil) {
		return {
			kind: "wait",
			text: "You lost this stadium. You can come back in",
			until: you.barredUntil,
		};
	}
	if (holder && !you.own && protectedUntil) {
		return {
			kind: "wait",
			text: "It was just taken. You can challenge the holder in",
			until: protectedUntil,
		};
	}
	if (!you.here) {
		return {
			help: "servers",
			kind: "no",
			text: `Join a Titan server that plays ${name} to take part.`,
		};
	}
	return { kind: holder && !you.own ? "challenge" : "enter" };
}

/** What a pet brings in and what it takes, said before it goes in. */
export const STADIUM_TERMS = `A pet in a stadium earns ${formatCreditsFull(STADIUM_PAY.first)} for its first full hour and ${formatCreditsFull(STADIUM_PAY.more)} more for each next one, up to ${formatCreditsFull(STADIUM_PAY.most)} an hour. It needs ${STADIUM.foodToEnter}% food to go in or to fight.`;

/** What a battle costs, and that one pet of the winner stays. */
export const BATTLE_TERMS = `A battle costs each pet that fights ${STADIUM.foodPerFight}% food. When you win, the strongest of your pets still standing guards the stadium and the others stay with you.`;

/** One battle in a line: how many pets each side beat. */
export function fightLine({ rounds, won }: StadiumFight): string {
	const beaten = rounds.filter((round) => round.won).length;
	const lost = rounds.length - beaten;
	return won
		? `Won ${beaten} to ${lost} and took the stadium`
		: `Lost ${beaten} to ${lost}`;
}
