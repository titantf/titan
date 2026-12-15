// One panel drawn the way the game draws it: a drawing of its own when TF2
// draws it in code (the kill feed, the class buttons), else by how it paints:
// a label in its scheme font and colour, a progress bar, an image TF2 ships
// (drawn as its shape, since the game's own images stay out of this site),
// or a plain fill.

import type { PanelDef, ScreenId } from "@hype/tf-hud";
import type { CSSProperties } from "react";

import type { BoardPanel } from "@/lib/tf2/hud/frames";
import { panelKey } from "@/lib/tf2/hud/layout";
import type { PreviewState } from "@/lib/tf2/hud/moment";
import { panelColour, units } from "@/lib/tf2/hud/paint";
import { barFill, isBar, PLAYERS } from "@/lib/tf2/hud/samples";

import type { ArtProps } from "./context";
import { GAME_ART } from "./game-art";
import { Bar, Coin } from "./kit";
import { SCREEN_ART } from "./screen-art";
import { PanelText } from "./text";

const ART = { ...GAME_ART, ...SCREEN_ART };

type Shape =
	| "avatar"
	| "blu"
	| "coin"
	| "cross"
	| "cross-bg"
	| "glow"
	| "line"
	| "logo"
	| "low"
	| "marker"
	| "plate"
	| "red"
	| "ring";

const SHAPES: Readonly<Record<string, Shape>> = {
	active: "marker",
	bar: "line",
	blueBg: "blu",
	blueImage: "blu",
	bonus: "glow",
	classImage: "coin",
	cross: "cross",
	crossBg: "cross-bg",
	divider: "line",
	footerLine: "line",
	image: "coin",
	line: "line",
	line2: "line",
	logo: "logo",
	low: "low",
	progress: "ring",
	redBg: "red",
	redImage: "red",
	you: "coin",
};

const AVATAR = /avatar|leader/i;
const PLACE = /\d/;

/** The player whose name sits beside an avatar, so its letter matches. */
function avatarName(screen: ScreenId, def: PanelDef): string {
	if (screen === "freezecam") {
		return PLAYERS[1];
	}
	const place = Number(PLACE.exec(def.id)?.[0] ?? 1);
	return PLAYERS[(place - 1) % PLAYERS.length];
}

function shapeOf(def: PanelDef): Shape {
	if (AVATAR.test(def.id)) {
		return "avatar";
	}
	return SHAPES[def.id] ?? "plate";
}

/** An image panel as the shape the game's image has. */
function PanelImage({
	colour,
	def,
	screen,
	state,
}: {
	colour?: string;
	def: PanelDef;
	screen: ScreenId;
	state: PreviewState;
}) {
	const shape = shapeOf(def);
	const style = colour ? { color: colour } : undefined;
	if (shape === "coin") {
		return (
			<span className="hb-img hb-img--coin" style={style}>
				<Coin cls={state.cls} />
			</span>
		);
	}
	if (shape === "logo") {
		return (
			<span className="hb-img hb-img--logo" style={style}>
				Team Fortress 2
			</span>
		);
	}
	if (shape === "avatar") {
		return (
			<span className="hb-img hb-img--avatar" style={style}>
				{avatarName(screen, def).slice(0, 1).toUpperCase()}
			</span>
		);
	}
	return (
		<i className={`hb-img hb-img--${shape} is-${state.health}`} style={style} />
	);
}

/** An element or a part, drawn by its own drawing or by how it paints. */
export function PanelBody(props: ArtProps) {
	const { ctx, element, panel } = props;
	const part = panel === element ? undefined : panel.def.id;
	const Art = ART[panelKey(ctx.screen, element.def.id, part)];
	if (Art) {
		return <Art {...props} />;
	}
	const colour = panelColour(panel, ctx.layout, ctx.state);
	if (isBar(panel.def)) {
		return <Bar colour={colour} fill={barFill(element.def.id, ctx.state)} />;
	}
	switch (panel.def.paint) {
		case "text":
			return <PanelText {...props} />;
		case "image":
			return (
				<PanelImage
					colour={colour}
					def={panel.def}
					screen={ctx.screen}
					state={ctx.state}
				/>
			);
		case "fill":
			return (
				<i
					className="hb-img hb-img--fill"
					style={colour ? { color: colour } : undefined}
				/>
			);
		default:
			return null;
	}
}

/** Where a panel sits inside its parent box, in TF2's units. */
export function boxStyle(
	panel: BoardPanel,
	parent?: BoardPanel
): CSSProperties {
	const left = panel.frame.left - (parent?.frame.left ?? 0);
	const top = panel.frame.top - (parent?.frame.top ?? 0);
	return {
		height: units(panel.frame.tall),
		left: units(left),
		top: units(top),
		width: units(panel.frame.wide),
	};
}
