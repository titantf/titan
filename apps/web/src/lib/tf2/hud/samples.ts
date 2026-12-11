// What the board writes in the panels TF2 fills while you play (your health,
// the map, the names in the kill feed), so the preview shows one believable
// moment of a match. Which panels that moment shows is in hud-moment.ts.

import type { ElementDef, PanelDef, ScreenId } from "@hype/tf-hud";

import { panelKey } from "./layout";
import type { PreviewState } from "./moment";
import { STATE_VALUES } from "./moment";

type Sample = string | ((state: PreviewState) => string);

export const PLAYERS = [
	"batters_up",
	"le_sapeur",
	"herr_doktor",
	"Dell_Conagher",
	"tavish.d",
	"pocket.medic",
	"rocket_jumper",
	"crocodile_sniper",
	"pyro_plushie",
	"sandvich_maker",
	"bonk_boy",
	"mvm_tank_fan",
] as const;

const CLASS_NAMES = ["Scout", "Soldier", "Medic", "Engineer", "Sniper"];

/** Text TF2 sets at run time, keyed "screen:element" or "screen:element.part". */
const TEXT: Readonly<Record<string, Sample>> = {
	"classes:hint": "Press a number key to pick a class",
	"classes:teamCount": "12 players",
	"classes:title": "Select a class",
	"freezecam:killer.label": "You were killed by",
	"freezecam:killer.name": "le_sapeur",
	"freezecam:screenshot": "F5 saves a screenshot",
	"game:alert": "Your team captured the point",
	"game:ammo.clip": (state) => String(STATE_VALUES.ammo[state.ammo].clip),
	"game:ammo.noClip": (state) => String(STATE_VALUES.ammo[state.ammo].reserve),
	"game:ammo.reserve": (state) => String(STATE_VALUES.ammo[state.ammo].reserve),
	"game:chat.filters": "Filters",
	"game:countdown": "5",
	"game:damage.lastDamage": "62",
	"game:disguise.name": "Disguised as Scout",
	"game:disguise.weapon": "Scattergun",
	"game:flags.blueScore": "2",
	"game:flags.playingTo": "Playing to 3",
	"game:flags.redScore": "1",
	"game:health.max": "150",
	"game:health.value": (state) => String(STATE_VALUES.health[state.health]),
	"game:hint": "Press E to call for a Medic",
	"game:itemMeter.label": "Charge",
	"game:metal.value": "200",
	"game:streak": "batters_up is on a killing spree!",
	"game:targetId.data": "Health 125 / 125",
	"game:targetId.name": "batters_up",
	"game:timer.overtime": "Overtime",
	"game:timer.serverTime": "Server time left 24:12",
	"game:timer.setup": "Setup",
	"game:timer.suddenDeath": "Sudden death",
	"game:timer.value": "4:59",
	"game:timer.waiting": "Waiting for players",
	"game:uber.count": "2",
	"game:uber.label": (state) => `ÜberCharge ${STATE_VALUES.uber[state.uber]}%`,
	"mvm:credits.value": "$400",
	"scores:scoreboard.blueCount": "12 players",
	"scores:scoreboard.blueName": "BLU",
	"scores:scoreboard.blueScore": "2",
	"scores:scoreboard.map": "ctf_2fort",
	"scores:scoreboard.playerName": "batters_up",
	"scores:scoreboard.playerScore": "42",
	"scores:scoreboard.queue": "In queue 0",
	"scores:scoreboard.redCount": "11 players",
	"scores:scoreboard.redName": "RED",
	"scores:scoreboard.redScore": "1",
	"scores:scoreboard.server": "titan.tf community server",
	"scores:scoreboard.spectators": "Spectators 1",
	"scores:scoreboard.timeLeft": "14:32",
	"scores:scoreboard.timeLeftLabel": "Time left",
	"spectator:buyBack": "Buy back for 50 credits",
	"spectator:cam": "Change camera",
	"spectator:camKey": "Space",
	"spectator:classOrTeam": "Press , to change class",
	"spectator:map": "Map ctf_2fort",
	"spectator:next": "Next player",
	"spectator:nextKey": "Mouse 1",
	"spectator:previous": "Previous player",
	"spectator:previousKey": "Mouse 2",
	"spectator:reinforcements": "Respawn in 8 seconds",
	"spectator:tip": "Tip: an Engineer's sentry needs metal to go up a level",
	"team:blueCount": "12",
	"team:full": "Teams are full",
	"team:highlander": "Highlander mode",
	"team:map": "ctf_2fort",
	"team:redCount": "11",
	"team:spectateLabel": "Spectate",
	"team:title": "Select a team",
	"winpanel:winPanel.advancing": "BLU advances",
	"winpanel:winPanel.details": "Round time 4:12",
	"winpanel:winPanel.points": "Points this round",
	"winpanel:winPanel.reason": "BLU captured the enemy intelligence",
	"winpanel:winPanel.streakCount": "7",
	"winpanel:winPanel.streakLeader": "Longest killstreak",
	"winpanel:winPanel.topPlayers": "Top players this round",
	"winpanel:winPanel.winner": "BLU wins!",
};

const WORD_ENDINGS = / (?:button|heading|label|notice|count)$/iu;
const NUMBERED = /(?<slot>\d)(?<field>Name|Class|Score)$/u;
const COUNT = /Count$/u;

/** A row of a table ("player2Name"): a name, a class or a score. */
function numbered(id: string): string | undefined {
	const match = NUMBERED.exec(id);
	if (!match) {
		return;
	}
	const index = Number(match[1]) - 1;
	switch (match[2]) {
		case "Name":
			return PLAYERS[index % PLAYERS.length];
		case "Class":
			return CLASS_NAMES[index % CLASS_NAMES.length];
		default:
			return String(24 - index * 5);
	}
}

/** The text a text panel shows in the preview. */
export function sampleText(
	screen: ScreenId,
	element: ElementDef,
	part: PanelDef | undefined,
	state: PreviewState
): string {
	const sample = TEXT[panelKey(screen, element.id, part?.id)];
	if (sample !== undefined) {
		return typeof sample === "string" ? sample : sample(state);
	}
	const def = part ?? element;
	if (COUNT.test(def.id)) {
		return "2";
	}
	return numbered(def.id) ?? def.name.replace(WORD_ENDINGS, "");
}

/** Parts drawn as a progress bar although TF2 makes them text panels. */
const BARS = new Set(["meter", "meter1", "meter2", "meter3", "meter4"]);

export function isBar(part: PanelDef): boolean {
	return BARS.has(part.id);
}

/** How full a bar is in the preview, from 0 to 1. */
export function barFill(element: string, state: PreviewState): number {
	if (element === "uber") {
		return STATE_VALUES.uber[state.uber] / 100;
	}
	return element === "itemMeter" ? 1 : 0.6;
}
