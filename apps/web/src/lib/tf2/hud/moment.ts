// The moment of a match the board shows, and which panels it shows. The
// moment is a round on the screen's map, in a game mode you pick (capture
// the flag, control points, King of the Hill), playing a class you pick: the
// class decides the meters TF2 shows (Über for the Medic, metal and buildings
// for the Engineer). The health, ammo and Über states light the theme's
// state colours.
// TF2 swaps some panels in and out at run time whatever the file says (the
// clip or the no clip number, the round timer, the class meters), so the
// file's "visible" alone cannot tell. A panel the moment does not show is
// still on the board, as an outline you can pick and move; picked, it draws.

import type { ScreenId } from "@hype/tf-hud";
import type { TfClass } from "@hype/tf-stage";

import { panelKey } from "./layout";

/** A game state the preview can show. */
export interface PreviewState {
	ammo: "full" | "low";
	/** The class you play. */
	cls: TfClass;
	health: "normal" | "buffed" | "low";
	objective: "ctf" | "cp" | "koth";
	uber: "charging" | "full";
}

export const START_STATE: PreviewState = {
	ammo: "full",
	cls: "soldier",
	health: "normal",
	objective: "ctf",
	uber: "charging",
};

export const STATE_PICKS = {
	ammo: [
		{ id: "full", name: "Ammo" },
		{ id: "low", name: "Low" },
	],
	health: [
		{ id: "normal", name: "Health" },
		{ id: "buffed", name: "Overheal" },
		{ id: "low", name: "Low" },
	],
	objective: [
		{ id: "ctf", name: "CTF" },
		{ id: "cp", name: "Points" },
		{ id: "koth", name: "KOTH" },
	],
	uber: [
		{ id: "charging", name: "Über" },
		{ id: "full", name: "Ready" },
	],
} as const satisfies {
	[K in Exclude<keyof PreviewState, "cls">]: readonly {
		id: PreviewState[K];
		name: string;
	}[];
};

/** The numbers each state shows. */
export const STATE_VALUES = {
	ammo: { full: { clip: 6, reserve: 32 }, low: { clip: 1, reserve: 4 } },
	health: { buffed: 185, low: 38, normal: 125 },
	uber: { charging: 64, full: 100 },
} as const;

type Shows = boolean | ((state: PreviewState) => boolean);

const onPoints = (state: PreviewState) => state.objective !== "ctf";
const playing =
	(...classes: TfClass[]) =>
	(state: PreviewState) =>
		classes.includes(state.cls);

/** Keyed "screen:element" or "screen:element.part"; the rest follow their file. */
const MOMENTS: Readonly<Record<string, Shows>> = {
	// Picking your first class: TF2 offers Cancel only once you have one.
	"classes:cancel": false,
	"classes:you": true,
	"classes:youBg": true,
	"freezecam:killer.nemesis": false,
	"freezecam:screenshot": true,
	"freezecam:weapon": true,
	"game:ammo": (state) => state.cls !== "medic",
	"game:ammo.clip": true,
	"game:ammo.low": (state) => state.ammo === "low",
	"game:ammo.noClip": false,
	"game:ammo.reserve": true,
	"game:bossHealth": false,
	"game:bowCharge": playing("sniper"),
	"game:buildings": playing("engineer"),
	"game:capture": onPoints,
	"game:chat.filters": false,
	"game:chat.input": false,
	"game:controlPoints": onPoints,
	"game:demoCharge": playing("demoman"),
	"game:disguise": playing("spy"),
	"game:flags": (state) => state.objective === "ctf",
	"game:flags.carried": false,
	"game:health.bonus": (state) => state.health !== "normal",
	"game:itemMeter": playing("scout"),
	"game:kothTimer": (state) => state.objective === "koth",
	"game:metal": playing("engineer"),
	"game:playerClass.image": false,
	"game:playerClass.spy": false,
	"game:roundCounter": false,
	"game:streak": false,
	"game:targetId": true,
	"game:targetId.health": false,
	"game:timer": (state) => state.objective !== "koth",
	"game:timer.overtime": false,
	"game:timer.serverTime": false,
	"game:timer.setup": false,
	"game:timer.suddenDeath": false,
	"game:timer.waiting": false,
	"game:uber": playing("medic"),
	"game:uber.count": false,
	"game:uber.meter1": false,
	"game:uber.meter2": false,
	"game:uber.meter3": false,
	"game:uber.meter4": false,
	"game:uber.resist": false,
	"game:voice": false,
	"game:weaponSelection": false,
	"menu:disconnect": false,
	"menu:vr": false,
	"mvm:boss": false,
	"mvm:credits": true,
	"mvm:summary": false,
	"scores:scoreboard.blueName": true,
	"scores:scoreboard.duelStats": false,
	"scores:scoreboard.mvm": false,
	"scores:scoreboard.redName": true,
	"winpanel:arenaWinPanel": false,
	"winpanel:mvmWinPanel": false,
	"winpanel:winPanel.advancing": false,
};

/**
 * Whether the moment shows a panel: the moment's own rule, or else what
 * TF2's file says (`visible` "0" is off).
 */
export function inMoment(
	screen: ScreenId,
	key: { element: string; part?: string },
	visibleInFile: string | undefined,
	state: PreviewState
): boolean {
	const shows = MOMENTS[panelKey(screen, key.element, key.part)];
	if (shows === undefined) {
		return visibleInFile !== "0";
	}
	return typeof shows === "function" ? shows(state) : shows;
}
