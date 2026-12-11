// Mann vs. Machine: the wave bar, credits, boss bar and round summaries.

import { element, frame, part, ui } from "./define";
import type { ElementDef, ScreenDef } from "./types";

const STATUS = ui("hudmannvsmachinestatus");

function status(id: string, name: string, panel: string): ElementDef {
	return element(id, "status", name, STATUS, panel);
}

export const MVM_SCREEN: ScreenDef = {
	elements: [
		status("wave", "Wave status", "WaveStatusPanel"),
		status("boss", "Boss status", "BossStatusPanel"),
		status("worldCurrency", "Credits on the ground", "InWorldCurrencyPanel"),
		status("summary", "Wave summary", "WaveCompleteSummaryPanel"),
		status("warning", "Tank warning", "WarningSwoop"),
		status("upgrades", "Upgrade levels", "UpgradeLevelContainer"),
		frame("credits", "meter", "Credits", "CurrencyStatusPanel", {
			parts: [
				part("value", "Credits", "Currency", "text", {
					number: true,
					shadow: "CurrencyShadow",
				}),
				part("border", "Border", "WhiteBG", "fill", { decor: true }),
				part("bg", "Background", "GreenBG", "fill", { decor: true }),
			],
			partsFile: ui("hudcurrencyaccount"),
		}),
		frame("upgradeStation", "panel", "Upgrade station", "HudUpgradePanel"),
	],
	id: "mvm",
	name: "Mann vs. Machine",
	set: "mannworks",
};
