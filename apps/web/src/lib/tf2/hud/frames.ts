// Every panel of a screen as the board lays it out: where it sits in TF2's
// 480 unit space for the preview ratio, whether the HUD draws it with this
// layout (the engine's own rule), and the default and layout style it is
// drawn with.

import type {
	ElementDef,
	ElementStyle,
	HudLayout,
	Paint,
	PanelDef,
	PanelStyle,
	ScreenDef,
} from "@hype/tf-hud";
import { forcedBySwitch, panelShown } from "@hype/tf-hud";
import type {
	ElementDefaults,
	HudDefaults,
	PanelDefaults,
} from "@hype/tf-hud/server";
import type { Extent, Frame } from "./geometry";
import { elementFrame, panelRect } from "./geometry";
import type { Target } from "./layout";
import { elementStyle, sameTarget } from "./layout";

export interface BoardPanel {
	def: PanelDef;
	defaults: PanelDefaults | undefined;
	frame: Frame;
	/** Whether the HUD draws it with this layout. */
	shown: boolean;
	style: PanelStyle | undefined;
	target: Target;
}

export interface BoardElement extends BoardPanel {
	def: ElementDef;
	defaults: ElementDefaults | undefined;
	parts: BoardPanel[];
	style: ElementStyle | undefined;
}

function partPanels(
	def: ElementDef,
	frame: Frame,
	layout: HudLayout,
	screen: ScreenDef,
	defaults: ElementDefaults | undefined
): BoardPanel[] {
	const style = elementStyle(layout, screen.id, def.id);
	const parent = { tall: frame.tall, wide: frame.wide };
	return def.parts.map((part) => {
		const partStyle = style?.parts?.[part.id];
		const partDefaults = defaults?.parts[part.id];
		const rect = panelRect(partDefaults, partStyle?.placement, parent);
		return {
			def: part,
			defaults: partDefaults,
			frame: {
				...rect,
				left: frame.left + rect.left,
				parent,
				parentLeft: frame.left,
				parentTop: frame.top,
				top: frame.top + rect.top,
			},
			shown: panelShown(part, partStyle, layout.toggles, screen.id),
			style: partStyle,
			target: { element: def.id, part: part.id, screen: screen.id },
		};
	});
}

/** The elements of a screen and their parts, laid out for a ratio. */
export function screenPanels(
	screen: ScreenDef,
	defaults: HudDefaults,
	layout: HudLayout,
	ratio: number
): BoardElement[] {
	const screenDefaults = defaults[screen.id];
	const lookup = (def: ElementDef) => ({
		defaults: screenDefaults[def.id],
		placement: elementStyle(layout, screen.id, def.id)?.placement,
	});
	return screen.elements.map((def) => {
		const style = elementStyle(layout, screen.id, def.id);
		const element = screenDefaults[def.id];
		const frame = elementFrame(screen, def, ratio, lookup);
		const forced = forcedBySwitch(layout, screen.id, def.id);
		return {
			def,
			defaults: element,
			frame,
			parts: partPanels(def, frame, layout, screen, element),
			shown: panelShown(def, style, layout.toggles, screen.id, forced),
			style,
			target: { element: def.id, screen: screen.id },
		};
	});
}

/** The element or part a target names. */
export function findPanel(
	elements: readonly BoardElement[],
	target: Target | undefined
): BoardPanel | undefined {
	if (!target) {
		return;
	}
	const element = elements.find((entry) => entry.def.id === target.element);
	if (!target.part) {
		return element;
	}
	return element?.parts.find((part) => sameTarget(part.target, target));
}

/** Off until the game or the layout turns it on: TF2 hides it, or the HUD has to make it. */
export function offByDefault(panel: BoardPanel): boolean {
	return panel.defaults?.visible === "0" || Boolean(panel.def.create);
}

const CONTAINER_SHARE = 0.25;

function area(frame: Frame): number {
	return frame.wide * frame.tall;
}

/**
 * An element that spans a large part of the screen (the kill feed, the
 * building status, the scoreboard): only what it draws takes clicks, so the
 * elements in its empty space can still be picked.
 */
export function isContainer(frame: Frame, screen: Extent): boolean {
	return area(frame) >= CONTAINER_SHARE * screen.wide * screen.tall;
}

/** The order the board stacks elements in: large ones under small ones. */
export function drawOrder(elements: readonly BoardElement[]): BoardElement[] {
	return elements.toSorted((a, b) => area(b.frame) - area(a.frame));
}

/** The `visible` value that flips whether the HUD draws a panel. */
export function flippedVisible(
	panel: BoardPanel,
	layout: HudLayout
): boolean | undefined {
	if (panel.shown) {
		return false;
	}
	const { visible: _visible, ...rest } = panel.style ?? {};
	const own = Object.keys(rest).length > 0 ? rest : undefined;
	const { element, part, screen } = panel.target;
	const forced = !part && forcedBySwitch(layout, screen, element);
	return panelShown(panel.def, own, layout.toggles, screen, forced)
		? undefined
		: true;
}

/** Backgrounds and glows a part's name marks as lying under the rest. */
const UNDER = /bg$|background|bonus|border/iu;
const PAINT_LAYER: Readonly<Record<Paint, number>> = {
	fill: 0,
	image: 1,
	none: 2,
	text: 3,
};

function layer(part: BoardPanel): number {
	return PAINT_LAYER[part.def.paint] - (UNDER.test(part.def.id) ? 0.5 : 0);
}

/**
 * The order the board stacks an element's parts in: fills, then images,
 * then text on top, backgrounds under the rest, as TF2's files stack them
 * with zpos.
 */
export function partOrder(parts: readonly BoardPanel[]): BoardPanel[] {
	return parts.toSorted((a, b) => layer(a) - layer(b));
}
