// The screens around a life and a round: spectating, the freeze cam after a
// death, and the win panel at the end of a round.

import { element, frame, part, ui } from "./define";
import type {
	ElementDef,
	ElementKind,
	Paint,
	PanelDef,
	ScreenDef,
} from "./types";

const SPECTATOR = ui("spectator");
const TOURNAMENT = ui("spectatortournament");
const FREEZE = ui("freezepanel_basic");
const FREEZE_BASE = "FreezePanelBase";

/** A spectator panel; the tournament spectator file takes the same change. */
function spectator(
	id: string,
	kind: ElementKind,
	name: string,
	panel: string,
	paint: Paint = "text"
): ElementDef {
	return element(id, kind, name, SPECTATOR, panel, {
		also: [{ file: TOURNAMENT, panel: [panel] }],
		paint,
	});
}

/** The labels and images of one player row of the win panel. */
function playerRow(prefix: string, label: string): PanelDef[] {
	const id = prefix.charAt(0).toLowerCase() + prefix.slice(1);
	return [
		part(`${id}Name`, `${label} name`, `${prefix}Name`, "text", {
			personal: true,
		}),
		part(`${id}Class`, `${label} class`, `${prefix}Class`, "text"),
		part(`${id}Score`, `${label} score`, `${prefix}Score`, "text"),
		part(`${id}Avatar`, `${label} avatar`, `${prefix}Avatar`, "image", {
			personal: true,
		}),
		part(`${id}Badge`, `${label} badge`, `${prefix}Badge`, "none"),
	];
}

export const SPECTATOR_SCREEN: ScreenDef = {
	elements: [
		spectator("topBar", "panel", "Top bar", "topbar", "fill"),
		spectator("bottomBar", "panel", "Bottom bar", "BottomBar", "fill"),
		spectator(
			"bottomBlank",
			"panel",
			"Bottom bar backing",
			"bottombarblank",
			"fill"
		),
		spectator(
			"reinforcements",
			"label",
			"Respawn timer",
			"ReinforcementsLabel"
		),
		spectator("buyBack", "label", "Buy back", "BuyBackLabel"),
		spectator("map", "label", "Map name", "MapLabel"),
		spectator("classOrTeam", "label", "Change class hint", "ClassOrTeamLabel"),
		spectator("camKey", "label", "Camera mode key", "SwitchCamModeKeyLabel"),
		spectator("cam", "label", "Camera mode", "SwitchCamModeLabel"),
		spectator("nextKey", "label", "Next player key", "CycleTargetFwdKeyLabel"),
		spectator("next", "label", "Next player", "CycleTargetFwdLabel"),
		spectator(
			"previousKey",
			"label",
			"Previous player key",
			"CycleTargetRevKeyLabel"
		),
		spectator("previous", "label", "Previous player", "CycleTargetRevLabel"),
		spectator("tip", "label", "Tip", "TipLabel"),
		spectator("item", "panel", "Killer weapon", "itempanel", "none"),
	],
	id: "spectator",
	name: "Spectator",
	set: "badlands",
};

export const FREEZECAM_SCREEN: ScreenDef = {
	elements: [
		element("killer", "player", "Killer panel", FREEZE, FREEZE_BASE, {
			parts: [
				part("label", "Killed by", [FREEZE_BASE, "FreezeLabel"], "text"),
				part("name", "Killer name", [FREEZE_BASE, "FreezeLabelKiller"], "text"),
				part(
					"health",
					"Killer health",
					[FREEZE_BASE, "FreezePanelHealth"],
					"none"
				),
				part("avatar", "Killer avatar", [FREEZE_BASE, "AvatarImage"], "image", {
					personal: true,
				}),
				part(
					"nemesis",
					"Nemesis notice",
					[FREEZE_BASE, "NemesisSubPanel"],
					"none"
				),
				part("bg", "Background", [FREEZE_BASE, "FreezePanelBG"], "fill", {
					decor: true,
				}),
			],
		}),
		element("weapon", "panel", "Killer weapon", FREEZE, "itempanel"),
		element(
			"screenshot",
			"label",
			"Screenshot hint",
			FREEZE,
			"ScreenshotPanel"
		),
	],
	id: "freezecam",
	name: "Freeze cam",
	set: "2fort",
};

export const WINPANEL_SCREEN: ScreenDef = {
	elements: [
		frame("winPanel", "panel", "Win panel", "WinPanel", {
			parts: [
				part("scores", "Team scores", "TeamScoresPanel", "none"),
				part("winner", "Winning team", "WinningTeamLabel", "text", {
					shadow: "WinningTeamLabelDropshadow",
				}),
				part("advancing", "Advancing team", "AdvancingTeamLabel", "text", {
					shadow: "AdvancingTeamLabelDropshadow",
				}),
				part("reason", "Win reason", "WinReasonLabel", "text"),
				part("details", "Details", "DetailsLabel", "text"),
				part("topPlayers", "Top players heading", "TopPlayersLabel", "text"),
				part("points", "Points heading", "PointsThisRoundLabel", "text"),
				part(
					"streakLeader",
					"Killstreak heading",
					"KillStreakLeaderLabel",
					"text"
				),
				part(
					"streakCount",
					"Killstreak count",
					"KillStreakMaxCountLabel",
					"text"
				),
				...playerRow("Player1", "First player"),
				...playerRow("Player2", "Second player"),
				...playerRow("Player3", "Third player"),
				...playerRow("KillStreakPlayer1", "Killstreak leader"),
				part("border", "Border", "WinPanelBGBorder", "fill", { decor: true }),
				part("bar", "Shaded bar", "ShadedBar", "image", { decor: true }),
				part("line", "Line", "HorizontalLine", "image", { decor: true }),
				part("line2", "Second line", "HorizontalLine2", "image", {
					decor: true,
				}),
			],
			partsFile: ui("winpanel"),
		}),
		frame("arenaWinPanel", "panel", "Arena win panel", "ArenaWinPanel"),
		frame("mvmWinPanel", "panel", "MvM win panel", "PVEWinPanel"),
	],
	id: "winpanel",
	name: "Round end",
	set: "upward",
};
