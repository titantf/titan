// info.vdf (which tells TF2 the folder is a HUD) and the install notes.

import type { HudLayout } from "../schema/layout";
import { block, leaf } from "../vdf/model";
import { writeVdf } from "../vdf/write";

/** The HUD format version TF2 expects; HUDs below it are ignored. */
export const UI_VERSION = "3";

export function infoFile(folder: string): string {
	return writeVdf({
		directives: [],
		pairs: [block(folder, [leaf("ui_version", UI_VERSION)])],
	});
}

export function readmeFile(layout: HudLayout, patchVersion: string): string {
	const lines = [
		`${layout.name}, made with the titan.tf HUD builder.`,
		"",
		"Install: put this folder in Team Fortress 2/tf/custom and restart the game.",
		"Remove any other HUD from tf/custom first; two HUDs at once mix badly.",
		"",
		`Built on TF2's own HUD files from patch ${patchVersion}. If an update moves something,`,
		"build it again on titan.tf: your changes are kept apart from TF2's files (in _titan/tf2).",
	];
	const game = layout.screens.game?.elements ?? {};
	if (game.crosshair && game.crosshair.visible !== false) {
		lines.push(
			"",
			"Crosshair: this HUD draws its own. Type crosshair 0 in the console to hide TF2's."
		);
	}
	if (layout.toggles.transparent) {
		lines.push(
			"",
			"See-through viewmodels: needs DirectX 9 (mat_dxlevel 95 or higher) and r_drawviewmodel 1."
		);
	}
	return `${lines.join("\r\n")}\r\n`;
}
