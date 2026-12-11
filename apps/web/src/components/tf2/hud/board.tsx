// The board: one game frame with the HUD drawn on it, in TF2's own look.
// Every element of the screen sits where the layout (or TF2) puts it for the
// preview ratio, with its parts. What the moment of the match shows is
// drawn; the rest is a box you can still pick, and draws once picked. With
// gesture handlers the board picks, drags and resizes; without, it is a
// still picture (the presets' previews).

import type { ScreenDef } from "@hype/tf-hud";
import { cn } from "@hype/ui/lib/utils";
import type { CSSProperties, PointerEvent, RefObject } from "react";
import type { BoardElement, BoardPanel } from "@/lib/tf2/hud/frames";
import {
	drawOrder,
	findPanel,
	isContainer,
	partOrder,
} from "@/lib/tf2/hud/frames";
import type { Extent } from "@/lib/tf2/hud/geometry";
import { screenExtent } from "@/lib/tf2/hud/geometry";
import type { Target } from "@/lib/tf2/hud/layout";
import { sameTarget } from "@/lib/tf2/hud/layout";
import { inMoment } from "@/lib/tf2/hud/moment";
import { HANDLES } from "@/lib/tf2/hud/placing";

import type { DrawContext } from "./draw/context";
import { boxStyle, PanelBody } from "./draw/panel-body";
import { MapBackdrop } from "./draw/pictures";

type Look = "drawn" | "outline" | "hidden";

/** How the board shows a panel: drawn, as a box only, or not at all. */
function lookOf(
	panel: BoardPanel,
	ctx: DrawContext,
	picked: boolean,
	parentDrawn = true
): Look {
	if (!panel.shown) {
		return "hidden";
	}
	const moment = inMoment(
		ctx.screen,
		panel.target,
		panel.defaults?.visible,
		ctx.state
	);
	const wanted = moment || picked || panel.style?.visible === true;
	return wanted && parentDrawn ? "drawn" : "outline";
}

function ElementBox({
	ctx,
	element,
	extent,
	selected,
	still,
}: {
	ctx: DrawContext;
	element: BoardElement;
	extent: Extent;
	selected: Target | undefined;
	still: boolean;
}) {
	const open = selected?.element === element.def.id;
	const look = lookOf(element, ctx, open);
	if (still && look !== "drawn") {
		return null;
	}
	return (
		<div
			className={cn(
				"hb-el",
				`hb-el--${element.def.kind}`,
				`is-${look}`,
				isContainer(element.frame, extent) && "is-container",
				open && "is-open"
			)}
			data-element={element.def.id}
			data-screen={ctx.screen}
			style={boxStyle(element)}
		>
			{look === "drawn" ? (
				<PanelBody ctx={ctx} element={element} panel={element} />
			) : null}
			{partOrder(element.parts).map((part) => {
				const partLook = lookOf(
					part,
					ctx,
					sameTarget(part.target, selected),
					look === "drawn"
				);
				const visible = partLook === "drawn" || (open && !still);
				return visible ? (
					<div
						className={`hb-part is-${partLook}`}
						data-part={part.def.id}
						key={part.def.id}
						style={boxStyle(part, element)}
					>
						{partLook === "drawn" ? (
							<PanelBody ctx={ctx} element={element} panel={part} />
						) : null}
					</div>
				) : null;
			})}
		</div>
	);
}

/**
 * The picked panel's outline, drawn just outside its box so it never covers
 * what it picks, and its resize handles. Its name and place are under the
 * board.
 */
function Picked({ panel }: { panel: BoardPanel }) {
	return (
		<div className="hb-pick" style={boxStyle(panel)}>
			{HANDLES.map((edges) => (
				<i
					className={`hb-pick__handle is-${edges.replace(" ", "-")}`}
					data-edges={edges}
					key={edges}
				/>
			))}
		</div>
	);
}

/** Your weapon in first person, under the HUD; see-through with the switch. */
function Viewmodel({ clear }: { clear: boolean }) {
	return (
		<svg
			aria-hidden="true"
			className={cn("hb-viewmodel", clear && "is-clear")}
			preserveAspectRatio="none"
			viewBox="0 0 200 140"
		>
			<path d="M18 60 150 6l14 34L42 112Z" fill="#4b4642" />
			<path d="M18 60l24 52-10 6-22-50Z" fill="#2a2725" />
			<path d="M96 70h44l40 70H100Z" fill="#c4956a" />
			<path d="M120 80l16-6 10 22-16 6Z" fill="#33302c" />
		</svg>
	);
}

export interface BoardHandlers {
	onPointerCancel: (event: PointerEvent<HTMLElement>) => void;
	onPointerDown: (event: PointerEvent<HTMLElement>) => void;
	onPointerMove: (event: PointerEvent<HTMLElement>) => void;
	onPointerUp: (event: PointerEvent<HTMLElement>) => void;
}

export function HudBoard({
	boardRef,
	className,
	ctx,
	elements,
	grid = false,
	handlers,
	label,
	ratio,
	screen,
	selected,
}: {
	boardRef?: RefObject<HTMLDivElement | null>;
	className?: string;
	ctx: DrawContext;
	elements: readonly BoardElement[];
	grid?: boolean;
	/** Pointer handlers; a board without them is a still picture. */
	handlers?: BoardHandlers;
	/** What the board shows, for screen readers. */
	label: string;
	ratio: number;
	screen: ScreenDef;
	selected?: Target;
}) {
	const extent = screenExtent(ratio);
	const still = !handlers;
	const picked = still ? undefined : findPanel(elements, selected);
	const style = {
		"--hud-units": extent.wide,
		aspectRatio: String(ratio),
	} as CSSProperties;
	return (
		<div
			aria-label={label}
			className={cn(
				"hb-board",
				grid && "has-grid",
				still && "is-still",
				className
			)}
			data-board={screen.id}
			ref={boardRef}
			role="img"
			style={style}
			{...handlers}
		>
			<MapBackdrop className="hb-board__set" eager={!still} set={screen.set} />
			<div className="hb">
				{screen.id === "game" ? (
					<Viewmodel clear={ctx.layout.toggles.transparent} />
				) : null}
				{drawOrder(elements).map((element) => (
					<ElementBox
						ctx={ctx}
						element={element}
						extent={extent}
						key={element.def.id}
						selected={still ? undefined : selected}
						still={still}
					/>
				))}
				{picked ? <Picked panel={picked} /> : null}
			</div>
			{grid ? <span aria-hidden="true" className="hb-board__guide" /> : null}
		</div>
	);
}
