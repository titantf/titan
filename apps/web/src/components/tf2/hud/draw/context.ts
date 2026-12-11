// What every drawing on the board needs to know: the layout it draws, the
// screen it is on and the moment of the match it shows.

import type { HudLayout, ScreenId } from "@hype/tf-hud";
import type { ReactNode } from "react";

import type { BoardElement, BoardPanel } from "@/lib/tf2/hud/frames";
import type { PreviewState } from "@/lib/tf2/hud/moment";

export interface DrawContext {
	layout: HudLayout;
	screen: ScreenId;
	state: PreviewState;
}

/** What a drawing of one panel gets: the panel, its element and the context. */
export interface ArtProps {
	ctx: DrawContext;
	element: BoardElement;
	panel: BoardPanel;
}

/** A drawing of one panel, keyed by panelKey ("screen:element" or "screen:element.part"). */
export type Art = (props: ArtProps) => ReactNode;

export type ArtTable = Readonly<Record<string, Art>>;
