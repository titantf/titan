// Whether a panel is drawn: the one rule the compiler writes into the HUD
// and the builder previews. A panel the layout hides stays hidden, one it
// shows stays shown even where a switch would hide it, and otherwise minimal
// mode hides in-game decoration and streamer mode hides who you are. Panels
// TF2 does not have (the crosshair) exist only when the layout uses them.

import type { PanelDef, ScreenId } from "../catalogue/types";
import type { HudLayout, PanelStyle } from "./layout";

type Toggles = HudLayout["toggles"];

/** Whether a switch hides the panel; minimal mode only acts in game, like TF2's cl_hud_minmode. */
function hiddenBySwitch(
	def: PanelDef,
	style: PanelStyle | undefined,
	toggles: Toggles,
	screen: ScreenId
): boolean {
	if (style?.visible === true) {
		return false;
	}
	const minmode = screen === "game" && toggles.minmode;
	return Boolean((minmode && def.decor) || (toggles.streamer && def.personal));
}

/**
 * Whether the HUD draws the panel. `forced` makes a panel TF2 does not have
 * even when the layout does not style it (the hitmarker switch).
 */
export function panelShown(
	def: PanelDef,
	style: PanelStyle | undefined,
	toggles: Toggles,
	screen: ScreenId,
	forced = false
): boolean {
	if (style?.visible === false) {
		return false;
	}
	if (def.create && !(style || forced)) {
		return false;
	}
	return !hiddenBySwitch(def, style, toggles, screen);
}

/** Whether the hitmarker panel is made: the switch is on or the layout styles it. */
export function hitmarkerEnabled(layout: HudLayout): boolean {
	const style = layout.screens.game?.elements.hitmarker;
	if (style?.visible === false) {
		return false;
	}
	return layout.toggles.hitmarker || style !== undefined;
}

/** Whether a switch of the layout makes this element although it is not styled. */
export function forcedBySwitch(
	layout: HudLayout,
	screen: ScreenId,
	element: string
): boolean {
	return (
		screen === "game" && element === "hitmarker" && layout.toggles.hitmarker
	);
}
