// The class select (classselection.res) and team menu (teammenu.res) screens.

import { element, ui } from "./define";
import type { ElementDef, ElementKind, Paint, ScreenDef } from "./types";

const CLASS_FILE = ui("classselection");
const TEAM_FILE = ui("teammenu");

/** Class names as the panels spell them: the button, then the count label. */
const CLASSES = [
	["scout", "Scout", "numScout"],
	["soldier", "Soldier", "numSoldier"],
	["pyro", "Pyro", "numPyro"],
	["demoman", "Demoman", "numDemoman"],
	["heavyweapons", "Heavy", "numHeavy"],
	["engineer", "Engineer", "numEngineer"],
	["medic", "Medic", "numMedic"],
	["sniper", "Sniper", "numSniper"],
	["spy", "Spy", "numSpy"],
] as const;

function panelIn(file: string) {
	return (
		id: string,
		kind: ElementKind,
		name: string,
		panel: string,
		paint: Paint = "none"
	): ElementDef => element(id, kind, name, file, panel, { paint });
}

const inClass = panelIn(CLASS_FILE);
const inTeam = panelIn(TEAM_FILE);

export const CLASSES_SCREEN: ScreenDef = {
	elements: [
		...CLASSES.map(([panel, name]) =>
			inClass(panel, "classes", `${name} button`, panel)
		),
		inClass("random", "classes", "Random button", "random"),
		...CLASSES.map(([panel, name, count]) =>
			inClass(`${panel}Count`, "label", `${name} count`, count, "text")
		),
		inClass("offense", "label", "Offense heading", "Offense", "text"),
		inClass("defense", "label", "Defense heading", "Defense", "text"),
		inClass("support", "label", "Support heading", "Support", "text"),
		inClass("title", "label", "Title", "ClassMenuSelect", "text"),
		inClass("hint", "label", "Hint", "Hint", "text"),
		inClass(
			"loadout",
			"loadout",
			"Edit loadout button",
			"EditLoadoutButton",
			"text"
		),
		inClass("reset", "button", "Reset button", "ResetButton", "text"),
		inClass("cancel", "button", "Cancel button", "CancelButton", "text"),
		inClass("teamCount", "label", "Team count", "CountLabel", "text"),
		inClass("you", "image", "Your class image", "localPlayerImage", "image"),
		inClass(
			"youBg",
			"image",
			"Your class background",
			"localPlayerBG",
			"image"
		),
		inClass("model", "panel", "Class model", "TFPlayerModel"),
		inClass("tips", "panel", "Class tips", "ClassTipsPanel"),
		inClass("footer", "image", "Footer bar", "ShadedBar", "image"),
	],
	id: "classes",
	name: "Class select",
	set: "upward",
};

export const TEAM_SCREEN: ScreenDef = {
	elements: [
		inTeam("blue", "button", "BLU door", "teambutton0"),
		inTeam("red", "button", "RED door", "teambutton1"),
		inTeam("auto", "button", "Random door", "teambutton2"),
		inTeam("spectate", "button", "Spectate", "teambutton3"),
		inTeam("blueCount", "label", "BLU player count", "BlueCount", "text"),
		inTeam("redCount", "label", "RED player count", "RedCount", "text"),
		inTeam(
			"spectateLabel",
			"label",
			"Spectate label",
			"TeamMenuSpectate",
			"text"
		),
		inTeam("title", "label", "Title", "TeamMenuSelect", "text"),
		inTeam("map", "label", "Map name", "mapname", "text"),
		inTeam("mapInfo", "panel", "Map info", "MapInfo"),
		element(
			"highlander",
			"label",
			"Highlander notice",
			TEAM_FILE,
			"HighlanderLabel",
			{
				paint: "text",
				shadow: "HighlanderLabelShadow",
			}
		),
		element("full", "label", "Teams full notice", TEAM_FILE, "TeamsFullLabel", {
			paint: "text",
			shadow: "TeamsFullLabelShadow",
		}),
		inTeam("fullArrow", "image", "Teams full arrow", "TeamsFullArrow", "image"),
		inTeam("cancel", "button", "Cancel button", "CancelButton", "text"),
		inTeam("footer", "image", "Footer bar", "ShadedBar", "image"),
	],
	id: "team",
	name: "Team menu",
	set: "upward",
};
