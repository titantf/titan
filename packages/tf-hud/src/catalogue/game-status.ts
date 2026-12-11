// The in-game status panels: timers and objectives, target IDs, class
// specific meters (metal, charge, disguise) and the smaller notices.

import {
	element,
	frame,
	HUDLAYOUT,
	part,
	setting,
	shadowed,
	ui,
} from "./define";
import type { ElementDef } from "./types";

const TIMER_FILE = ui("hudobjectivetimepanel");

export const STATUS_ELEMENTS: readonly ElementDef[] = [
	element(
		"timer",
		"timer",
		"Round timer",
		ui("hudmatchstatus"),
		"ObjectiveStatusTimePanel",
		{
			parts: [
				part(
					"value",
					"Time",
					["ObjectiveStatusTimePanel", "TimePanelValue"],
					"text",
					{ number: true }
				),
				part("bg", "Background", "TimePanelBG", "image", {
					decor: true,
					file: TIMER_FILE,
				}),
				part("progress", "Progress ring", "TimePanelProgressBar", "image", {
					decor: true,
					file: TIMER_FILE,
				}),
				part("setup", "Setup label", "SetupLabel", "text", {
					file: TIMER_FILE,
				}),
				part("overtime", "Overtime label", "OvertimeLabel", "text", {
					file: TIMER_FILE,
				}),
				part("suddenDeath", "Sudden death label", "SuddenDeathLabel", "text", {
					file: TIMER_FILE,
				}),
				part(
					"waiting",
					"Waiting for players",
					"WaitingForPlayersLabel",
					"text",
					{ file: TIMER_FILE }
				),
				part(
					"serverTime",
					"Server time limit",
					"ServerTimeLimitLabel",
					"text",
					{ file: TIMER_FILE }
				),
			],
		}
	),
	frame("kothTimer", "timer", "King of the Hill timers", "HudKothTimeStatus", {
		parts: [
			part("blue", "BLU timer", "BlueTimer", "none"),
			part("red", "RED timer", "RedTimer", "none"),
			part("active", "Active timer marker", "ActiveTimerBG", "image", {
				decor: true,
			}),
		],
		partsFile: ui("hudobjectivekothtimepanel"),
	}),
	frame("targetId", "player", "Target ID", "CMainTargetID", {
		parts: [
			part("name", "Name", "TargetNameLabel", "text"),
			part("data", "Details", "TargetDataLabel", "text"),
			part("health", "Health", "SpectatorGUIHealth", "none"),
			part("avatar", "Avatar", "AvatarImage", "image", { personal: true }),
			part("bg", "Background", "TargetIDBG", "image", { decor: true }),
		],
		partsFile: ui("targetid"),
	}),
	frame("healTarget", "player", "Heal target ID", "CSecondaryTargetID"),
	frame(
		"spectatorTargetId",
		"player",
		"Spectated player ID",
		"CSpectatorTargetID"
	),
	frame("disguise", "status", "Disguise status", "DisguiseStatus", {
		parts: [
			part("name", "Disguise name", "DisguiseNameLabel", "text"),
			part("weapon", "Disguise weapon", "WeaponNameLabel", "text"),
			part("model", "Weapon model", "itemmodelpanel", "none"),
			part("bg", "Background", "DisguiseStatusBG", "image", { decor: true }),
		],
		partsFile: ui("disguisestatuspanel"),
	}),
	frame("metal", "meter", "Engineer metal", "CHudAccountPanel", {
		parts: [
			part("value", "Metal", "AccountValue", "text", { number: true }),
			part("icon", "Metal icon", "MetalIcon", "image", { decor: true }),
			part("bg", "Background", "AccountBG", "image", { decor: true }),
		],
		partsFile: ui("hudaccountpanel"),
	}),
	frame("buildings", "status", "Building status", "BuildingStatus_Engineer", {
		also: [{ file: HUDLAYOUT, panel: ["BuildingStatus_Spy"] }],
	}),
	frame("itemMeter", "meter", "Item meter", "HudItemEffectMeter", {
		parts: [
			part("label", "Label", "ItemEffectMeterLabel", "text"),
			part("meter", "Meter", "ItemEffectMeter", "text"),
			part("bg", "Background", "ItemEffectMeterBG", "image", { decor: true }),
		],
		partsFile: ui("huditemeffectmeter"),
	}),
	frame("demoCharge", "meter", "Shield charge", "HudDemomanCharge", {
		parts: [part("meter", "Meter", "ChargeMeter", "text")],
		partsFile: ui("huddemomancharge"),
	}),
	frame("bowCharge", "meter", "Bow charge", "HudBowCharge"),
	element(
		"teamStatus",
		"status",
		"Team status bar",
		ui("hudmatchstatus"),
		"TeamStatus"
	),
	element(
		"roundCounter",
		"status",
		"Round counter",
		ui("hudmatchstatus"),
		"RoundCounter"
	),
	element(
		"countdown",
		"label",
		"Round start countdown",
		ui("hudmatchstatus"),
		"CountdownLabel",
		{
			paint: "text",
			shadow: "CountdownLabelShadow",
		}
	),
	element(
		"flags",
		"status",
		"Flag panel",
		ui("hudobjectiveflagpanel"),
		"ObjectiveStatusFlagPanel",
		{
			parts: [
				shadowed("blueScore", "BLU score", "BlueScore", { number: true }),
				shadowed("redScore", "RED score", "RedScore", { number: true }),
				part("playingTo", "Playing to", "PlayingTo", "text"),
				part("playingToBg", "Playing to background", "PlayingToBG", "image", {
					decor: true,
				}),
				part("blueFlag", "BLU flag", "BlueFlag", "none"),
				part("redFlag", "RED flag", "RedFlag", "none"),
				part("carried", "Carried flag", "CaptureFlag", "none"),
			],
		}
	),
	frame("controlPoints", "status", "Control points", "HudControlPointIcons"),
	frame("capture", "status", "Capture progress", "HudCapturePanel"),
	frame("bossHealth", "meter", "Boss health", "HudBossHealth"),
	frame("voice", "status", "Voice chat", "HudVoiceStatus", {
		settings: [
			setting("itemWide", "Name width", "item_wide", "int", {
				max: 300,
				min: 40,
			}),
		],
	}),
	frame("alert", "label", "Alerts", "HudAlert"),
	frame("hint", "label", "Hints", "HudHintDisplay"),
	frame("weaponSelection", "panel", "Weapon selection", "HudWeaponSelection"),
	frame("quickSwitch", "panel", "Loadout quick switch", "ItemQuickSwitchPanel"),
	frame("inspect", "panel", "Inspect panel", "HudInspectPanel"),
	frame("streak", "label", "Killstreak notice", "CTFStreakNotice"),
];
