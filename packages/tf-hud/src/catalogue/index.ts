// Every screen of the builder, in the order the builder lists them.

import { GAME_SCREEN } from "./game";
import { MENU_SCREEN } from "./menu";
import { MVM_SCREEN } from "./mvm";
import { FREEZECAM_SCREEN, SPECTATOR_SCREEN, WINPANEL_SCREEN } from "./rounds";
import { SCORES_SCREEN } from "./scoreboard";
import { CLASSES_SCREEN, TEAM_SCREEN } from "./select";
import type {
	ElementDef,
	PanelDef,
	PanelRef,
	ScreenDef,
	ScreenId,
} from "./types";

export const HUD_SCREENS: readonly ScreenDef[] = [
	GAME_SCREEN,
	SCORES_SCREEN,
	CLASSES_SCREEN,
	MENU_SCREEN,
	TEAM_SCREEN,
	SPECTATOR_SCREEN,
	FREEZECAM_SCREEN,
	WINPANEL_SCREEN,
	MVM_SCREEN,
];

const SCREENS_BY_ID = new Map(HUD_SCREENS.map((screen) => [screen.id, screen]));

export function findScreen(id: ScreenId): ScreenDef {
	const screen = SCREENS_BY_ID.get(id);
	if (!screen) {
		throw new Error(`Unknown screen ${id}`);
	}
	return screen;
}

export function findElement(
	screen: ScreenId,
	id: string
): ElementDef | undefined {
	return SCREENS_BY_ID.get(screen)?.elements.find((entry) => entry.id === id);
}

export function findPart(
	element: ElementDef,
	id: string
): PanelDef | undefined {
	return element.parts.find((entry) => entry.id === id);
}

/** The file a part lives in. */
export function partFile(element: ElementDef, part: PanelDef): string {
	return part.file ?? element.partsFile ?? element.file;
}

/** A panel an element claims in TF2's files, with the entry that owns it. */
export interface ClaimedPanel {
	/** The element or part the panel belongs to. */
	owner: PanelDef;
	ref: PanelRef;
	/**
	 * "panel": the element's or a part's own panel or a copy of it; "shadow":
	 * a drop shadow that follows it; "setting": a panel a setting writes to,
	 * which other entries may share.
	 */
	role: "panel" | "setting" | "shadow";
}

/** Every panel an element, its parts and its settings touch. */
export function claimedPanels(element: ElementDef): ClaimedPanel[] {
	const claimed: ClaimedPanel[] = [];
	const claim = (
		owner: PanelDef,
		file: string,
		panel: readonly string[] | undefined,
		role: ClaimedPanel["role"]
	) => {
		if (panel) {
			claimed.push({ owner, ref: { file, panel }, role });
		}
	};
	for (const ref of [element, ...(element.also ?? [])]) {
		claim(element, ref.file, ref.panel, "panel");
	}
	claim(element, element.file, element.shadow, "shadow");
	for (const part of element.parts) {
		const file = partFile(element, part);
		claim(part, file, part.panel, "panel");
		claim(part, file, part.shadow, "shadow");
	}
	for (const setting of element.settings) {
		for (const target of setting.targets ?? []) {
			claim(element, target.file, target.panel, "setting");
		}
	}
	return claimed;
}
