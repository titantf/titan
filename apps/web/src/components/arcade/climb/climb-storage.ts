/**
 * What The Climb keeps in this browser: the class and team picked (the
 * look of a signed-out player, and a quick start for a signed-in one) and
 * the bests. Private mode or a full disk just means nothing sticks.
 */

import type { ClimbLook } from "@hype/contracts/climb";
import { climbClassSchema, climbTeamSchema } from "@hype/contracts/climb";

const KEY = "titan-arcade:climb";

function read(name: string): string | null {
	try {
		return localStorage.getItem(`${KEY}:${name}`);
	} catch {
		return null;
	}
}

function write(name: string, value: string) {
	try {
		localStorage.setItem(`${KEY}:${name}`, value);
	} catch {
		// Private mode: it just doesn't stick.
	}
}

/** The climber everybody starts as. */
export const DEFAULT_LOOK: ClimbLook = { cls: "scout", team: "red" };

export function readLook(): ClimbLook {
	const cls = climbClassSchema.safeParse(read("class"));
	const team = climbTeamSchema.safeParse(read("team"));
	return {
		cls: cls.success ? cls.data : DEFAULT_LOOK.cls,
		team: team.success ? team.data : DEFAULT_LOOK.team,
	};
}

export function writeLook(look: ClimbLook) {
	write("class", look.cls);
	write("team", look.team);
}

/** A best floor kept here: `best` of all time, `daily:<n>` of a day. */
export function readBest(name: string): number {
	return Number(read(name)) || 0;
}

export function writeBest(name: string, floor: number) {
	write(name, String(floor));
}
